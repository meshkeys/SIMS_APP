import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate } from '../../common/data/numbers.js';
import { isUniqueViolation } from '../../common/data/prisma-errors.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { effectiveHealth } from '../../domain/delivery/health.js';
import {
  cycleDay,
  cycleDeadlines,
  zonedDate,
} from '../../domain/reporting/calendar.js';
import { suggestNextPeriod } from '../../domain/reporting/next-period.js';
import {
  owesUpdate,
  SUBMITTED_STATUSES,
} from '../../domain/reporting/obligations.js';
import type {
  PeriodStatus,
  UpdateStatus,
} from '../../generated/prisma/enums.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import { HealthRecalculationService } from '../delivery/health-recalculation.service.js';
import { captureReportSnapshot } from './report-snapshot.js';
import { PlansService } from '../strategy/plans.service.js';
import type {
  CycleCadence,
  LockPeriodInput,
  NextPeriod,
  OpenPeriodInput,
  PeriodSummary,
} from '@sims/contracts';

/** Stages in order; locking is a separate, checked step. */
const NEXT_STAGE: Partial<Record<PeriodStatus, PeriodStatus>> = {
  OPEN: 'OWNER_SUBMISSION',
  OWNER_SUBMISSION: 'STRATEGY_REVIEW',
  STRATEGY_REVIEW: 'SPONSOR_REVIEW',
};

export const periodNotFound = () =>
  new NotFoundException({
    code: 'PERIOD_NOT_FOUND',
    message: 'Reporting period not found.',
  });

@Injectable()
export class PeriodsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly plans: PlansService,
    private readonly recalculation: HealthRecalculationService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(planId?: string): Promise<PeriodSummary[]> {
    const plan = planId ?? (await this.plans.currentPlanId());
    const periods = await this.db.client.reportingPeriod.findMany({
      where: { planId: plan },
      orderBy: { startDate: 'desc' },
    });
    return this.db.transaction(async (tx) => {
      const summaries: PeriodSummary[] = [];
      // One at a time: a transaction is one connection.
      for (const period of periods)
        summaries.push(await this.summarise(tx, period));
      return summaries;
    });
  }

  /** The period in progress (not yet locked), or null between cycles. */
  async current(): Promise<PeriodSummary | null> {
    const planId = await this.plans.currentPlanId();
    const period = await this.db.client.reportingPeriod.findFirst({
      where: { planId, status: { not: 'LOCKED' } },
      orderBy: { startDate: 'desc' },
    });
    return period
      ? this.db.transaction((tx) => this.summarise(tx, period))
      : null;
  }

  async get(periodId: string): Promise<PeriodSummary> {
    const period = await this.db.client.reportingPeriod.findUnique({
      where: { id: periodId },
    });
    if (!period) throw periodNotFound();
    return this.db.transaction((tx) => this.summarise(tx, period));
  }

  /**
   * The next cycle to open, from the rules' cadence: the period after the
   * latest one, opening as many days into it as that one did (slice 56f).
   */
  async next(): Promise<NextPeriod> {
    const planId = await this.plans.currentPlanId();
    return this.db.transaction(async (tx) => {
      const rules = await this.recalculation.loadActiveRules(tx);
      const organisation = await tx.organisation.findFirstOrThrow({
        select: { timezone: true },
      });
      const last = await tx.reportingPeriod.findFirst({
        where: { planId },
        orderBy: { endDate: 'desc' },
        select: { startDate: true, endDate: true, submissionOpensAt: true },
      });
      return suggestNextPeriod(
        rules.config.reportingCycle.cadence,
        last
          ? {
              startDate: toIsoDate(last.startDate),
              endDate: toIsoDate(last.endDate),
              opensOn: last.submissionOpensAt
                ? zonedDate(last.submissionOpensAt, organisation.timezone)
                : null,
            }
          : null,
        zonedDate(this.clock.now(), organisation.timezone),
      );
    });
  }

  /**
   * Opens the next cycle. Deadlines come from the active ruleset in working
   * days from `opensOn`, closing at 17:00 in the organisation's time zone, and
   * are stored on the period so later rule changes never move a live cycle.
   */
  async open(input: OpenPeriodInput): Promise<PeriodSummary> {
    const planId = input.planId ?? (await this.plans.currentPlanId());
    const id = uuidv7();
    try {
      await this.db.transaction(async (tx) => {
        await this.plans.assertPlanExists(planId, tx);
        // Cycles may overlap (slice 56g): the Strategy Office opens the next
        // one when it chooses, even while another is still running.
        const rules = await this.recalculation.loadActiveRules(tx);
        const organisation = await tx.organisation.findFirstOrThrow({
          select: { timezone: true },
        });
        const deadlines = cycleDeadlines(
          input.opensOn,
          rules.config.reportingCycle,
          organisation.timezone,
        );
        await tx.reportingPeriod.create({
          data: {
            id,
            organisationId: TenantContext.require().organisationId,
            planId,
            name: input.name,
            startDate: new Date(`${input.startDate}T00:00:00Z`),
            endDate: new Date(`${input.endDate}T00:00:00Z`),
            status: 'OWNER_SUBMISSION',
            ...deadlines,
            cadence: rules.config.reportingCycle.cadence,
            // Who checks the cycle's updates, fixed for its life (slice 56e2).
            lineManagerFirst: rules.config.reviewLine.lineManagerFirst,
            sponsorConfirms: rules.config.reviewLine.sponsorConfirms,
          },
        });
        await recordAudit(tx, {
          action: 'PERIOD_OPENED',
          entityType: 'ReportingPeriod',
          entityId: id,
          after: {
            name: input.name,
            submissionDueAt: deadlines.submissionDueAt.toISOString(),
          },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error, 'name')) {
        throw new ConflictException({
          code: 'PERIOD_EXISTS',
          message: `A period named ${input.name} already exists.`,
        });
      }
      throw error;
    }
    return this.get(id);
  }

  /** Moves the cycle to its next stage (submission → Strategy Office review → sponsor review). */
  async advance(periodId: string): Promise<PeriodSummary> {
    await this.db.transaction(async (tx) => {
      const period = await tx.reportingPeriod.findUnique({
        where: { id: periodId },
      });
      if (!period) throw periodNotFound();
      const next = NEXT_STAGE[period.status];
      if (!next) {
        throw new ConflictException({
          code: period.status === 'LOCKED' ? 'PERIOD_LOCKED' : 'READY_TO_LOCK',
          message:
            period.status === 'LOCKED'
              ? 'This period is locked.'
              : 'Sponsor review is the last stage: lock the period to issue the report.',
        });
      }
      await tx.reportingPeriod.update({
        where: { id: periodId },
        data: { status: next },
      });
      await recordAudit(tx, {
        action: 'PERIOD_ADVANCED',
        entityType: 'ReportingPeriod',
        entityId: periodId,
        before: { status: period.status },
        after: { status: next },
      });
    });
    return this.get(periodId);
  }

  /**
   * Freezes the period: no more edits, progress snapshots for every active
   * initiative, health recalculated (unreported initiatives become Unknown),
   * and a report snapshot that Board packs are built from.
   */
  async lock(periodId: string, input: LockPeriodInput): Promise<PeriodSummary> {
    await this.db.transaction(
      async (tx) => {
        const period = await tx.reportingPeriod.findUnique({
          where: { id: periodId },
        });
        if (!period) throw periodNotFound();
        if (period.status === 'LOCKED') {
          throw new ConflictException({
            code: 'PERIOD_LOCKED',
            message: 'This period is already locked.',
          });
        }
        // The Strategy Office may lock at any stage (slice 56g).

        const pending = await tx.statusUpdate.findMany({
          where: {
            periodId,
            status: { in: ['SUBMITTED', 'CHALLENGED', 'REVIEWED'] },
          },
          select: {
            id: true,
            status: true,
            lineManagerId: true,
            endorsedAt: true,
            initiative: { select: { code: true } },
          },
        });
        const unresolved = pending.filter(
          (u) => u.status !== 'REVIEWED' || !input.approveAwaitingSponsor,
        );
        // Still submitted or challenged: kept as they are when locking anyway.
        const unfinished = unresolved.filter((u) => u.status !== 'REVIEWED');
        const blocking = input.lockUnfinished
          ? unresolved.filter((u) => u.status === 'REVIEWED')
          : unresolved;
        if (blocking.length) {
          throw new ConflictException({
            code: 'UPDATES_PENDING',
            message:
              'Some updates are not finished. Verify, resolve challenges, or approve awaiting sponsor confirmation.',
            errors: blocking.map((u) => ({
              path: u.initiative.code,
              message:
                u.status === 'SUBMITTED' && u.lineManagerId && !u.endorsedAt
                  ? 'Submitted, awaiting the owner’s line manager'
                  : STATUS_WORDS[u.status],
              code: u.status,
            })),
          });
        }

        const now = this.clock.now();
        for (const update of pending.filter((u) => u.status === 'REVIEWED')) {
          await tx.statusUpdate.update({
            where: { id: update.id },
            data: { status: 'APPROVED', approvedAt: now },
          });
          await recordAudit(tx, {
            action: 'UPDATE_APPROVED',
            entityType: 'StatusUpdate',
            entityId: update.id,
            after: { approvedAtLock: true },
          });
        }
        await tx.reportingPeriod.update({
          where: { id: periodId },
          data: { status: 'LOCKED', lockedAt: now },
        });
        // With the period locked, unreported initiatives now turn Unknown.
        await this.recalculation.recalculateIn(
          tx,
          (
            await tx.initiative.findMany({
              where: { planId: period.planId, status: 'ACTIVE' },
              select: { id: true },
            })
          ).map((i) => i.id),
        );
        await this.snapshot(tx, period, now);
        await recordAudit(tx, {
          action: 'PERIOD_LOCKED',
          entityType: 'ReportingPeriod',
          entityId: periodId,
          after: {
            autoApproved: pending.filter((u) => u.status === 'REVIEWED').length,
            ...(unfinished.length
              ? { unfinished: unfinished.map((u) => u.initiative.code) }
              : {}),
          },
        });
      },
      { timeout: 60_000 },
    );
    return this.get(periodId);
  }

  // ---------------------------------------------------------------------------

  private async snapshot(
    tx: TenantTransactionClient,
    period: {
      id: string;
      planId: string;
      name: string;
      startDate: Date;
      endDate: Date;
    },
    now: Date,
  ) {
    const { organisationId, membershipId } = TenantContext.require();
    const initiatives = await tx.initiative.findMany({
      where: { planId: period.planId, status: { in: ['ACTIVE', 'ON_HOLD'] } },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        isSensitive: true,
        calculatedHealth: true,
        healthOverride: true,
        overrideExpiresAt: true,
        verifiedProgress: true,
        plannedProgress: true,
        impactScore: true,
        impactSummary: true,
        objectiveLinks: {
          where: { isPrimary: true },
          select: { elementId: true },
        },
      },
    });
    const asOf = new Date(`${toIsoDate(now)}T00:00:00Z`);
    for (const i of initiatives) {
      const health = effectiveHealth(i, now).health;
      await tx.progressSnapshot.upsert({
        where: { initiativeId_asOf: { initiativeId: i.id, asOf } },
        create: {
          id: uuidv7(),
          organisationId,
          initiativeId: i.id,
          periodId: period.id,
          asOf,
          plannedProgress: i.plannedProgress,
          verifiedProgress: i.verifiedProgress,
          health,
          impactScore: i.impactScore,
        },
        update: {
          periodId: period.id,
          plannedProgress: i.plannedProgress,
          verifiedProgress: i.verifiedProgress,
          health,
          impactScore: i.impactScore,
        },
      });
    }
    // Everything reports need, frozen as approved (board packs read only this).
    await captureReportSnapshot(tx, {
      organisationId,
      period,
      rules: (await this.recalculation.loadActiveRules(tx)).config,
      now,
      createdById: membershipId ?? null,
    });
  }

  private async summarise(
    tx: TenantTransactionClient,
    period: {
      id: string;
      planId: string;
      name: string;
      status: PeriodStatus;
      cadence: string;
      startDate: Date;
      endDate: Date;
      submissionOpensAt: Date | null;
      submissionDueAt: Date | null;
      strategyReviewDueAt: Date | null;
      sponsorReviewDueAt: Date | null;
      reportIssueDueAt: Date | null;
      lineManagerFirst: boolean;
      sponsorConfirms: boolean;
      lockedAt: Date | null;
    },
  ): Promise<PeriodSummary> {
    const initiatives = await tx.initiative.findMany({
      where: {
        planId: period.planId,
        status: { in: ['ACTIVE', 'ON_HOLD', 'CLOSED'] },
      },
      select: {
        id: true,
        activatedAt: true,
        baselineStart: true,
        status: true,
        actualEnd: true,
      },
    });
    const updates = await tx.statusUpdate.groupBy({
      by: ['status'],
      where: { periodId: period.id },
      _count: { _all: true },
    });
    const awaitingLineManager = await tx.statusUpdate.count({
      where: {
        periodId: period.id,
        status: 'SUBMITTED',
        lineManagerId: { not: null },
        endorsedAt: null,
      },
    });
    const rules = await this.recalculation.loadActiveRules(tx);
    const organisation = await tx.organisation.findFirstOrThrow({
      select: { timezone: true },
    });
    // Closed initiatives owed the period only if they were still open at its end.
    const owed = initiatives.filter(
      (i) =>
        owesUpdate(i, period) &&
        (i.status !== 'CLOSED' ||
          (i.actualEnd !== null && i.actualEnd >= period.endDate)),
    ).length;
    const count = (status: UpdateStatus) =>
      updates.find((u) => u.status === status)?._count._all ?? 0;
    const submittedIn = SUBMITTED_STATUSES.reduce(
      (sum, status) => sum + count(status),
      0,
    );
    const totalDays = rules.config.reportingCycle.reportIssueDay;

    return {
      id: period.id,
      name: period.name,
      status: period.status,
      cadence: period.cadence as CycleCadence,
      startDate: toIsoDate(period.startDate),
      endDate: toIsoDate(period.endDate),
      deadlines: {
        submissionOpensAt: period.submissionOpensAt?.toISOString() ?? null,
        submissionDueAt: period.submissionDueAt?.toISOString() ?? null,
        strategyReviewDueAt: period.strategyReviewDueAt?.toISOString() ?? null,
        sponsorReviewDueAt: period.sponsorReviewDueAt?.toISOString() ?? null,
        reportIssueDueAt: period.reportIssueDueAt?.toISOString() ?? null,
      },
      lockedAt: period.lockedAt?.toISOString() ?? null,
      reviewLine: {
        lineManagerFirst: period.lineManagerFirst,
        sponsorConfirms: period.sponsorConfirms,
      },
      cycleDay:
        period.status !== 'LOCKED' && period.submissionOpensAt
          ? {
              day: cycleDay(
                this.clock.now(),
                period.submissionOpensAt,
                totalDays,
                organisation.timezone,
              ),
              of: totalDays,
            }
          : null,
      counts: {
        owed,
        in: submittedIn,
        outstanding: Math.max(0, owed - submittedIn),
        drafts: count('DRAFT'),
        awaitingLineManager,
        awaitingVerification: count('SUBMITTED') - awaitingLineManager,
        challenged: count('CHALLENGED'),
        awaitingSponsor: count('REVIEWED'),
        approved: count('APPROVED'),
      },
    };
  }
}

const STATUS_WORDS: Record<string, string> = {
  SUBMITTED: 'Submitted, awaiting Strategy Office verification',
  CHALLENGED: 'Challenged, awaiting the owner’s resubmission',
  REVIEWED: 'Verified, awaiting sponsor confirmation',
};
