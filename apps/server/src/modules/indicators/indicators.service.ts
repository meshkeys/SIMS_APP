import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type CreateIndicatorInput,
  INDICATOR_FEED_DETAILS,
  type IndicatorDetail,
  type IndicatorFeed,
  type IndicatorFrequency,
  type IndicatorList,
  type IndicatorQuery,
  type IndicatorStarterResult,
  type IndicatorSummary,
  type RecordIndicatorValueInput,
  STRATEGY_EDITOR_ROLES,
  type UpdateIndicatorInput,
} from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { isUniqueViolation } from '../../common/data/prisma-errors.js';
import { toIsoDate, toNumber } from '../../common/data/numbers.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import {
  isStale,
  roundValue,
  STARTER_INDICATORS,
} from '../../domain/indicators/indicators.js';
import { localClock } from '../../domain/reminders/schedule.js';
import type { IndicatorCategory } from '@sims/contracts';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import { invalidField } from '../delivery/write-access.js';
import { personSelect, toPersonRef } from '../people/person.js';
import { AssumptionsService } from './assumptions.service.js';
import { kpiBenchmark, loadBenchmarks } from './market-figures.js';

const notFound = () =>
  new NotFoundException({
    code: 'INDICATOR_NOT_FOUND',
    message: 'Indicator not found.',
  });
const nameTaken = () =>
  new ConflictException({
    code: 'INDICATOR_NAME_TAKEN',
    message: 'Some fields are missing or invalid.',
    errors: [
      {
        path: 'name',
        message: 'Another indicator already has this name',
        code: 'custom',
      },
    ],
  });

type Row = {
  id: string;
  name: string;
  category: string;
  unit: string;
  frequency: string;
  source: string | null;
  sourceUrl: string | null;
  description: string | null;
  archivedAt: Date | null;
  usedForInflation: boolean;
  feed: string | null;
  feedCheckedAt: Date | null;
  feedProblem: string | null;
};

/**
 * An automatic feed gives values in one unit; the indicator must use it
 * (slice 51d). `changed` names the field the person changed.
 */
function assertFeedUnit(
  feed: IndicatorFeed | null,
  unit: string,
  changed: 'feed' | 'unit',
) {
  if (!feed) return;
  const wanted = INDICATOR_FEED_DETAILS[feed].unit;
  if (unit.trim() === wanted) return;
  throw invalidField(
    changed,
    changed === 'feed'
      ? `This source gives values in ${wanted}. Change the unit to ${wanted} first`
      : `The automatic source gives values in ${wanted}. Keep that unit, or stop fetching automatically first`,
  );
}

export const canManageIndicators = (caller: AuthContext) =>
  caller.roles.some((role) =>
    (STRATEGY_EDITOR_ROLES as readonly string[]).includes(role),
  );

/**
 * Market indicators (slice 51a, ADR-056): what the organisation watches
 * outside, and their values by date. Everyone reads them; the Strategy Office
 * and administrators keep them.
 */
@Injectable()
export class IndicatorsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly assumptions: AssumptionsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(caller: AuthContext, query: IndicatorQuery): Promise<IndicatorList> {
    return this.db.transaction(async (tx) => {
      const rows = await tx.indicator.findMany({
        where: { archivedAt: query.archived ? { not: null } : null },
        orderBy: [{ category: 'asc' }, { name: 'asc' }],
      });
      const today = await this.today(tx);
      const latest = await this.latestTwo(
        tx,
        rows.map((r) => r.id),
      );
      const counts = await tx.indicatorValue.groupBy({
        by: ['indicatorId'],
        where: { indicatorId: { in: rows.map((r) => r.id) } },
        _count: { _all: true },
      });
      return {
        items: rows.map((row) =>
          this.summary(
            row,
            latest.get(row.id) ?? [],
            counts.find((c) => c.indicatorId === row.id)?._count._all ?? 0,
            today,
          ),
        ),
        can: { manage: canManageIndicators(caller) },
      };
    });
  }

  async get(caller: AuthContext, id: string): Promise<IndicatorDetail> {
    return this.db.transaction((tx) => this.detail(tx, caller, id));
  }

  async create(
    caller: AuthContext,
    input: CreateIndicatorInput,
  ): Promise<IndicatorDetail> {
    return this.db.transaction(async (tx) => {
      await this.assertNameFree(tx, input.name);
      assertFeedUnit(input.feed, input.unit, 'feed');
      const id = uuidv7();
      try {
        await tx.indicator.create({
          data: {
            id,
            organisationId: TenantContext.require().organisationId,
            ...input,
            createdById: caller.membershipId,
          },
        });
      } catch (error) {
        if (isUniqueViolation(error, 'name')) throw nameTaken();
        throw error;
      }
      await recordAudit(tx, {
        action: 'INDICATOR_CREATED',
        entityType: 'Indicator',
        entityId: id,
        after: input,
      });
      return this.detail(tx, caller, id);
    });
  }

  /** Adds the usual indicators not already there by name; never values. */
  async addStarterSet(): Promise<IndicatorStarterResult> {
    return this.db.transaction(async (tx) => {
      const existing = await tx.indicator.findMany({ select: { name: true } });
      const taken = new Set(existing.map((e) => e.name.toLowerCase()));
      const organisationId = TenantContext.require().organisationId;
      const createdById = TenantContext.require().membershipId ?? null;
      const added: string[] = [];
      for (const starter of STARTER_INDICATORS) {
        if (taken.has(starter.name.toLowerCase())) continue;
        await tx.indicator.create({
          data: { id: uuidv7(), organisationId, ...starter, createdById },
        });
        added.push(starter.name);
      }
      if (added.length > 0) {
        await recordAudit(tx, {
          action: 'INDICATORS_STARTER_ADDED',
          entityType: 'Indicator',
          entityId: organisationId,
          after: { added },
        });
      }
      return { added: added.length };
    });
  }

  async update(
    caller: AuthContext,
    id: string,
    input: UpdateIndicatorInput,
  ): Promise<IndicatorDetail> {
    return this.db.transaction(async (tx) => {
      const before = await this.find(tx, id);
      if (input.name !== undefined) await this.assertNameFree(tx, input.name, id);
      const { archived, usedForInflation, ...fields } = input;
      assertFeedUnit(
        (fields.feed === undefined ? before.feed : fields.feed) as IndicatorFeed | null,
        fields.unit ?? before.unit,
        fields.feed === undefined ? 'unit' : 'feed',
      );
      if (usedForInflation) {
        const unit = fields.unit ?? before.unit;
        if (unit.trim() !== '%')
          throw invalidField(
            'usedForInflation',
            'Use an annual inflation rate, in %',
          );
        if (archived ?? before.archivedAt)
          throw invalidField(
            'usedForInflation',
            'Watch the indicator again before using it for inflation',
          );
        // One measure per organisation: the mark moves here.
        await tx.indicator.updateMany({
          where: { usedForInflation: true, id: { not: id } },
          data: { usedForInflation: false },
        });
      }
      try {
        await tx.indicator.update({
          where: { id },
          data: {
            ...fields,
            ...(archived === undefined
              ? {}
              : { archivedAt: archived ? (before.archivedAt ?? new Date()) : null }),
            ...(usedForInflation === undefined ? {} : { usedForInflation }),
            // A new source starts with a clean record of its last read.
            ...(fields.feed !== undefined && fields.feed !== before.feed
              ? { feedCheckedAt: null, feedProblem: null }
              : {}),
            // An archived indicator is no longer the inflation measure.
            ...(archived ? { usedForInflation: false } : {}),
          },
        });
      } catch (error) {
        if (isUniqueViolation(error, 'name')) throw nameTaken();
        throw error;
      }
      await recordAudit(tx, {
        action:
          archived === true && !before.archivedAt
            ? 'INDICATOR_ARCHIVED'
            : archived === false && before.archivedAt
              ? 'INDICATOR_RESTORED'
              : 'INDICATOR_UPDATED',
        entityType: 'Indicator',
        entityId: id,
        before: Object.fromEntries(
          Object.keys(fields).map((key) => [key, before[key as keyof Row]]),
        ),
        after: input,
      });
      return this.detail(tx, caller, id);
    });
  }

  async remove(id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const indicator = await this.find(tx, id);
      const values = await tx.indicatorValue.count({ where: { indicatorId: id } });
      if (values > 0) {
        throw new ConflictException({
          code: 'INDICATOR_HAS_VALUES',
          message: `${indicator.name} has ${values} ${values === 1 ? 'value' : 'values'} on record, so it cannot be deleted. Archive it instead.`,
        });
      }
      await tx.indicator.delete({ where: { id } });
      await recordAudit(tx, {
        action: 'INDICATOR_DELETED',
        entityType: 'Indicator',
        entityId: id,
        before: { name: indicator.name },
      });
    });
  }

  /** One value per date: recording a date again corrects it. */
  async recordValue(
    caller: AuthContext,
    id: string,
    input: RecordIndicatorValueInput,
  ): Promise<IndicatorDetail> {
    return this.db.transaction(async (tx) => {
      await this.find(tx, id);
      if (input.date > (await this.today(tx))) {
        throw invalidField('date', 'The date is in the future');
      }
      const date = new Date(`${input.date}T00:00:00Z`);
      const value = roundValue(input.value);
      const before = await tx.indicatorValue.findUnique({
        where: { indicatorId_date: { indicatorId: id, date } },
      });
      await tx.indicatorValue.upsert({
        where: { indicatorId_date: { indicatorId: id, date } },
        create: {
          id: uuidv7(),
          organisationId: TenantContext.require().organisationId,
          indicatorId: id,
          date,
          value,
          note: input.note,
          recordedById: caller.membershipId,
        },
        update: { value, note: input.note, recordedById: caller.membershipId },
      });
      await recordAudit(tx, {
        action: before ? 'INDICATOR_VALUE_CORRECTED' : 'INDICATOR_VALUE_RECORDED',
        entityType: 'Indicator',
        entityId: id,
        before: before
          ? { date: input.date, value: toNumber(before.value), note: before.note }
          : undefined,
        after: { date: input.date, value, note: input.note },
      });
      await this.assumptions.checkIndicator(
        tx,
        id,
        before ? 'corrected a value' : 'recorded a value',
      );
      return this.detail(tx, caller, id);
    });
  }

  async removeValue(valueId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const row = await tx.indicatorValue.findUnique({ where: { id: valueId } });
      if (!row) {
        throw new NotFoundException({
          code: 'INDICATOR_VALUE_NOT_FOUND',
          message: 'Value not found.',
        });
      }
      await tx.indicatorValue.delete({ where: { id: valueId } });
      await recordAudit(tx, {
        action: 'INDICATOR_VALUE_REMOVED',
        entityType: 'Indicator',
        entityId: row.indicatorId,
        before: {
          date: toIsoDate(row.date),
          value: toNumber(row.value),
          note: row.note,
        },
      });
      await this.assumptions.checkIndicator(
        tx,
        row.indicatorId,
        'removed a value',
      );
    });
  }

  // ---------------------------------------------------------------------------

  /** Today in the organisation's time zone, YYYY-MM-DD. */
  async today(tx: TenantTransactionClient): Promise<string> {
    const organisation = await tx.organisation.findUniqueOrThrow({
      where: { id: TenantContext.require().organisationId },
      select: { timezone: true },
    });
    return localClock(this.clock.now(), organisation.timezone).date;
  }

  private async detail(
    tx: TenantTransactionClient,
    caller: AuthContext,
    id: string,
  ): Promise<IndicatorDetail> {
    const row = await this.find(tx, id);
    const values = await tx.indicatorValue.findMany({
      where: { indicatorId: id },
      orderBy: { date: 'desc' },
      include: { recordedBy: personSelect },
    });
    const points = values.map((v) => ({
      date: toIsoDate(v.date),
      value: toNumber(v.value),
    }));
    const manage = canManageIndicators(caller);
    return {
      ...this.summary(row, points.slice(0, 2), values.length, await this.today(tx)),
      values: values.map((v, index) => ({
        id: v.id,
        date: points[index]!.date,
        value: points[index]!.value,
        note: v.note,
        recordedBy: toPersonRef(v.recordedBy),
        recordedAt: v.updatedAt.toISOString(),
      })),
      dependents: await this.assumptions.dependents(tx, caller, id),
      comparedKpis: await this.comparedKpis(tx, id),
      can: { manage, delete: manage && values.length === 0 },
    };
  }

  private summary(
    row: Row,
    latestTwo: { date: string; value: number }[],
    valueCount: number,
    today: string,
  ): IndicatorSummary {
    const [latest = null, previous = null] = latestTwo;
    const frequency = row.frequency as IndicatorFrequency;
    return {
      id: row.id,
      name: row.name,
      category: row.category as IndicatorCategory,
      unit: row.unit,
      frequency,
      source: row.source,
      sourceUrl: row.sourceUrl,
      description: row.description,
      archived: row.archivedAt !== null,
      latest,
      previous,
      change:
        latest && previous ? roundValue(latest.value - previous.value) : null,
      stale: row.archivedAt === null && isStale(frequency, latest?.date ?? null, today),
      valueCount,
      usedForInflation: row.usedForInflation,
      feed: (row.feed as IndicatorFeed | null) ?? null,
      feedCheckedAt: row.feedCheckedAt?.toISOString() ?? null,
      feedProblem: row.feedProblem,
    };
  }

  /** KPIs compared with this indicator, and where each stands (slice 51c). */
  private async comparedKpis(tx: TenantTransactionClient, id: string) {
    const kpis = await tx.kpi.findMany({
      where: { benchmarkIndicatorId: id },
      orderBy: { code: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        direction: true,
        latestValue: true,
        latestAt: true,
      },
    });
    if (kpis.length === 0) return [];
    const benchmark = (await loadBenchmarks(tx, [id])).get(id)!;
    return kpis.map((kpi) => {
      const latest =
        kpi.latestValue !== null && kpi.latestAt
          ? { date: toIsoDate(kpi.latestAt), value: toNumber(kpi.latestValue) }
          : null;
      const { gap, position } = kpiBenchmark(
        { direction: kpi.direction, latest },
        benchmark,
      );
      return { id: kpi.id, code: kpi.code, name: kpi.name, latest, gap, position };
    });
  }

  /** The two newest values of each indicator, newest first. */
  private async latestTwo(tx: TenantTransactionClient, ids: string[]) {
    const out = new Map<string, { date: string; value: number }[]>();
    if (ids.length === 0) return out;
    const rows = await tx.$queryRaw<
      { indicatorId: string; date: Date; value: string }[]
    >`
      SELECT "indicatorId", "date", "value"::text AS "value"
      FROM (
        SELECT "indicatorId", "date", "value",
               row_number() OVER (PARTITION BY "indicatorId" ORDER BY "date" DESC) AS n
        FROM "IndicatorValue"
        WHERE "indicatorId" = ANY(${ids}::uuid[])
      ) ranked
      WHERE n <= 2
      ORDER BY "indicatorId", "date" DESC`;
    for (const r of rows) {
      const list = out.get(r.indicatorId) ?? [];
      list.push({ date: toIsoDate(r.date), value: Number(r.value) });
      out.set(r.indicatorId, list);
    }
    return out;
  }

  private async find(tx: TenantTransactionClient, id: string): Promise<Row> {
    const row = await tx.indicator.findUnique({ where: { id } });
    if (!row) throw notFound();
    return row;
  }

  private async assertNameFree(
    tx: TenantTransactionClient,
    name: string,
    except?: string,
  ) {
    const other = await tx.indicator.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        ...(except ? { id: { not: except } } : {}),
      },
      select: { id: true },
    });
    if (other) throw nameTaken();
  }
}
