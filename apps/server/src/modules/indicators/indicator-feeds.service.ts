import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  INDICATOR_FEED_DETAILS,
  type IndicatorFeed,
  type IndicatorFetchAllResult,
  type IndicatorFetchResult,
  type IndicatorFrequency,
} from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate, toNumber } from '../../common/data/numbers.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import {
  FeedFormatError,
  FEEDS,
  type FeedPoint,
  historyFrom,
  planFetch,
} from '../../domain/indicators/feeds.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import { AssumptionsService } from './assumptions.service.js';
import { IndicatorsService } from './indicators.service.js';

/** Reads a feed's address and returns the answer's text; throws when it cannot. */
export type FeedDownload = (url: string) => Promise<string>;

/** Injection token, so tests answer for the publishers. */
export const FEED_DOWNLOAD = Symbol('FEED_DOWNLOAD');

const TIMEOUT_MS = 30_000;

/** Over the internet, with one retry: the publishers' sites are slow at times. */
export const httpDownload: FeedDownload = async (url) => {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'SIMS market indicators', Accept: '*/*' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
};

interface FeedIndicator {
  id: string;
  name: string;
  frequency: string;
  feed: string | null;
  archivedAt: Date | null;
}

/**
 * Values fetched from official feeds (slice 51d, ADR-059): on request for one
 * indicator or all, and each day with the reminders. New dates are recorded
 * with no person against them and the publisher in the note; a figure
 * already recorded is never overwritten. Assumptions are checked after.
 */
@Injectable()
export class IndicatorFeedsService {
  private readonly logger = new Logger(IndicatorFeedsService.name);

  constructor(
    private readonly db: TenantPrismaService,
    private readonly indicators: IndicatorsService,
    private readonly assumptions: AssumptionsService,
    @Inject(FEED_DOWNLOAD) private readonly download: FeedDownload,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async fetchOne(id: string): Promise<IndicatorFetchResult> {
    const row = await this.db.transaction((tx) =>
      tx.indicator.findUnique({ where: { id } }),
    );
    if (!row)
      throw new NotFoundException({
        code: 'INDICATOR_NOT_FOUND',
        message: 'Indicator not found.',
      });
    if (!row.feed || row.archivedAt)
      throw new ConflictException({
        code: 'INDICATOR_HAS_NO_FEED',
        message: row.archivedAt
          ? 'Watch the indicator again before fetching its values.'
          : 'This indicator has no automatic source. Choose one under Change details, or record values by hand.',
      });
    return this.record(row, await this.read(row.feed as IndicatorFeed, new Map()));
  }

  /** Every watched indicator with a feed; one failing does not stop the rest. */
  async fetchAll(): Promise<IndicatorFetchAllResult> {
    const rows = await this.db.transaction((tx) =>
      tx.indicator.findMany({
        where: { archivedAt: null, feed: { not: null } },
        orderBy: { name: 'asc' },
      }),
    );
    // Every feed is downloaded at once, so a slow publisher holds up only
    // itself; two indicators can share an answer (headline and food
    // inflation). Values are then recorded one indicator at a time.
    const answers = new Map<string, Promise<string>>();
    const read = await Promise.all(
      rows.map((row) => this.read(row.feed as IndicatorFeed, answers)),
    );
    const items: IndicatorFetchAllResult['items'] = [];
    for (const [i, row] of rows.entries()) {
      items.push({ id: row.id, name: row.name, ...(await this.record(row, read[i]!)) });
    }
    return { items };
  }

  /** The feed's points from the first source that answers in its usual shape, or the problem in words. */
  private async read(
    feed: IndicatorFeed,
    answers: Map<string, Promise<string>>,
  ): Promise<{ points: FeedPoint[] } | { problem: string }> {
    const details = INDICATOR_FEED_DETAILS[feed];
    let unreadable = false;
    for (const source of FEEDS[feed].sources) {
      try {
        let answer = answers.get(source.url);
        if (!answer) {
          answer = this.download(source.url);
          answers.set(source.url, answer);
        }
        return { points: source.parse(await answer) };
      } catch (error) {
        if (error instanceof FeedFormatError) unreadable = true;
        this.logger.warn(
          `Feed ${feed} from ${new URL(source.url).host} for organisation ${TenantContext.require().organisationId}: ${(error as Error).message}`,
        );
      }
    }
    return {
      problem: unreadable
        ? `${details.publisher} sent figures SIMS could not read, so nothing was recorded. Record the latest value by hand from their page.`
        : `${details.publisher} did not answer, so nothing was recorded. Try again later, or record the latest value by hand.`,
    };
  }

  private async record(
    row: FeedIndicator,
    read: { points: FeedPoint[] } | { problem: string },
  ): Promise<IndicatorFetchResult> {
    const feed = row.feed as IndicatorFeed;
    const details = INDICATOR_FEED_DETAILS[feed];
    if ('problem' in read) {
      const { problem } = read;
      return this.db.transaction(async (tx) => {
        await tx.indicator.update({
          where: { id: row.id },
          data: { feedCheckedAt: this.clock.now(), feedProblem: problem },
        });
        return {
          added: 0,
          alreadyRecorded: 0,
          keptYours: 0,
          latest: await this.latest(tx, row.id),
          problem,
        };
      });
    }
    const { points } = read;
    const changesOnly = FEEDS[feed].changesOnly ?? false;

    return this.db.transaction(async (tx) => {
      const today = await this.indicators.today(tx);
      const recorded = await tx.indicatorValue.findMany({
        where: { indicatorId: row.id },
        select: { date: true, value: true },
      });
      const plan = planFetch({
        points,
        existing: new Map(
          recorded.map((v) => [toIsoDate(v.date), toNumber(v.value)]),
        ),
        from: historyFrom(row.frequency as IndicatorFrequency, today),
        today,
        changesOnly,
      });
      const fetched = `From ${details.publisher}, fetched automatically`;
      if (plan.add.length > 0) {
        await tx.indicatorValue.createMany({
          data: plan.add.map((point) => ({
            id: uuidv7(),
            organisationId: TenantContext.require().organisationId,
            indicatorId: row.id,
            date: new Date(`${point.date}T00:00:00Z`),
            value: point.value,
            note: point.note ? `${point.note}. ${fetched}` : fetched,
            recordedById: null,
          })),
        });
      }
      await tx.indicator.update({
        where: { id: row.id },
        data: { feedCheckedAt: this.clock.now(), feedProblem: null },
      });
      if (plan.add.length > 0) {
        await recordAudit(tx, {
          action: 'INDICATOR_VALUES_FETCHED',
          entityType: 'Indicator',
          entityId: row.id,
          after: {
            feed,
            added: plan.add.length,
            from: plan.add[0]!.date,
            to: plan.add.at(-1)!.date,
            keptYours: plan.keptYours,
          },
        });
        await this.assumptions.checkIndicator(
          tx,
          row.id,
          'New values were fetched automatically',
        );
      }
      return {
        added: plan.add.length,
        alreadyRecorded: plan.alreadyRecorded,
        keptYours: plan.keptYours,
        latest: await this.latest(tx, row.id),
        problem: null,
      };
    });
  }

  private async latest(tx: TenantTransactionClient, id: string) {
    const value = await tx.indicatorValue.findFirst({
      where: { indicatorId: id },
      orderBy: { date: 'desc' },
    });
    return value
      ? { date: toIsoDate(value.date), value: toNumber(value.value) }
      : null;
  }
}
