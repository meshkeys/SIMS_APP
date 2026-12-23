import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type CloseRealignmentReviewInput,
  type DecideRealignmentInput,
  type OpenRealignmentReviewInput,
  REALIGNMENT_DECIDER_ROLES,
  REALIGNMENT_DECISIONS,
  type RealignmentDecisionKind,
  type RealignmentReview,
  type RealignmentReviewList,
  type RealignmentRow,
  type RealignmentSignals,
} from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toNumber } from '../../common/data/numbers.js';
import { canSeeInitiative } from '../../domain/access/initiative-visibility.js';
import { effectiveHealth } from '../../domain/delivery/health.js';
import {
  assumptionWords,
  valueWords,
} from '../../domain/indicators/assumptions.js';
import type { AssumptionDirection } from '../../domain/indicators/assumptions.js';
import {
  attentionRank,
  decisionWords,
  IN_REVIEW,
  statusAfter,
  suggestedTitle,
} from '../../domain/realignment/realignment.js';
import { localClock } from '../../domain/reminders/schedule.js';
import type { InitiativeStatus } from '../../generated/prisma/enums.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  type TenantTransactionClient,
  TenantPrismaService,
} from '../../infrastructure/database/index.js';
import { alertInitiative } from '../alerts/raise-alerts.js';
import type { AuthContext } from '../auth/index.js';
import { HealthRecalculationService } from '../delivery/health-recalculation.service.js';
import { loadEarlyWarnings } from '../delivery/early-warnings.js';
import { personSelect, toPersonRef } from '../people/person.js';
import { PlansService } from '../strategy/plans.service.js';

type Counts = RealignmentReview['counts'];

const mayDecide = (caller: AuthContext) =>
  caller.roles.some((r) =>
    (REALIGNMENT_DECIDER_ROLES as readonly string[]).includes(r),
  );

const reviewNotFound = () =>
  new NotFoundException({
    code: 'REVIEW_NOT_FOUND',
    message: 'There is no such review.',
  });

const reviewClosed = () =>
  new ConflictException({
    code: 'REVIEW_CLOSED',
    message: 'This review is closed: its decisions have been carried out.',
  });

const initiativeSelect = {
  id: true,
  code: true,
  title: true,
  status: true,
  priority: true,
  planId: true,
  isSensitive: true,
  ownerId: true,
  sponsorId: true,
  benefitsOwnerId: true,
  calculatedHealth: true,
  healthOverride: true,
  overrideExpiresAt: true,
  verifiedProgress: true,
  plannedProgress: true,
  activatedAt: true,
  owner: personSelect,
  objectiveLinks: { select: { elementId: true, isPrimary: true } },
} as const;

/**
 * Quarterly realignment review (slice 51f, ADR-061): the initiatives in
 * delivery looked at together, each given a priority and a decision; closing
 * the review carries the decisions out through the usual lifecycle.
 */
@Injectable()
export class RealignmentService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly plans: PlansService,
    private readonly recalculation: HealthRecalculationService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(caller: AuthContext): Promise<RealignmentReviewList> {
    return this.db.transaction(async (tx) => {
      const reviews = await tx.realignmentReview.findMany({
        orderBy: { openedAt: 'desc' },
        select: {
          id: true,
          title: true,
          status: true,
          openedAt: true,
          closedAt: true,
          planId: true,
          decisions: { select: { decision: true } },
        },
      });
      const open = reviews.find((r) => r.status === 'OPEN');
      // An open review counts what is in delivery now; a closed one what it decided.
      const inDelivery = open
        ? await tx.initiative.count({
            where: { planId: open.planId, status: { in: [...IN_REVIEW] } },
          })
        : 0;
      return {
        reviews: reviews.map((r) => ({
          id: r.id,
          title: r.title,
          status: r.status as 'OPEN' | 'CLOSED',
          openedAt: r.openedAt.toISOString(),
          closedAt: r.closedAt?.toISOString() ?? null,
          counts: countsOf(
            r.status === 'OPEN' ? inDelivery : r.decisions.length,
            r.decisions.map((d) => d.decision as RealignmentDecisionKind),
          ),
        })),
        suggestedTitle: suggestedTitle(await this.localToday(tx)),
        can: { open: mayDecide(caller) && !open },
      };
    });
  }

  async open(
    caller: AuthContext,
    input: OpenRealignmentReviewInput,
  ): Promise<RealignmentReview> {
    const planId = await this.plans.currentPlanId();
    const id = await this.db.transaction(async (tx) => {
      const already = await tx.realignmentReview.findFirst({
        where: { status: 'OPEN' },
        select: { title: true },
      });
      if (already)
        throw new ConflictException({
          code: 'REVIEW_ALREADY_OPEN',
          message: `“${already.title}” is still open. Close or discard it first.`,
        });
      const title = input.title ?? suggestedTitle(await this.localToday(tx));
      const review = await tx.realignmentReview.create({
        data: {
          organisationId: caller.organisationId,
          planId,
          title,
          openedById: caller.membershipId,
          openedAt: this.clock.now(),
        },
        select: { id: true },
      });
      await recordAudit(tx, {
        action: 'REALIGNMENT_REVIEW_OPENED',
        entityType: 'RealignmentReview',
        entityId: review.id,
        after: { title },
      });
      return review.id;
    });
    return this.get(caller, id);
  }

  async get(caller: AuthContext, id: string): Promise<RealignmentReview> {
    return this.db.transaction((tx) => this.view(tx, caller, id));
  }

  async decide(
    caller: AuthContext,
    id: string,
    initiativeId: string,
    input: DecideRealignmentInput,
  ): Promise<RealignmentReview> {
    return this.db.transaction(async (tx) => {
      const review = await this.openReview(tx, id);
      const initiative = await tx.initiative.findFirst({
        where: {
          id: initiativeId,
          planId: review.planId,
          status: { in: [...IN_REVIEW] },
        },
        select: { id: true, code: true },
      });
      if (!initiative)
        throw new NotFoundException({
          code: 'INITIATIVE_NOT_IN_REVIEW',
          message:
            'That initiative is not in delivery in this plan, so this review does not cover it.',
        });
      const data = {
        priority: input.priority,
        decision: input.decision,
        reason: input.reason || null,
        decidedById: caller.membershipId,
        decidedAt: this.clock.now(),
      };
      await tx.realignmentDecision.upsert({
        where: { reviewId_initiativeId: { reviewId: id, initiativeId } },
        create: {
          ...data,
          organisationId: caller.organisationId,
          reviewId: id,
          initiativeId,
        },
        update: data,
      });
      await recordAudit(tx, {
        action: 'REALIGNMENT_DECIDED',
        entityType: 'RealignmentReview',
        entityId: id,
        after: { initiative: initiative.code, ...data, decidedAt: undefined },
      });
      return this.view(tx, caller, id);
    });
  }

  /**
   * Continue, at the current priority, for every initiative still undecided:
   * most of a portfolio usually carries on, so only the changes need a dialog.
   */
  async continueRest(
    caller: AuthContext,
    id: string,
  ): Promise<RealignmentReview> {
    return this.db.transaction(async (tx) => {
      const review = await this.openReview(tx, id);
      const undecided = await tx.initiative.findMany({
        where: {
          planId: review.planId,
          status: { in: [...IN_REVIEW] },
          realignments: { none: { reviewId: id } },
        },
        select: { id: true, code: true, priority: true },
      });
      const now = this.clock.now();
      await tx.realignmentDecision.createMany({
        data: undecided.map((i) => ({
          organisationId: caller.organisationId,
          reviewId: id,
          initiativeId: i.id,
          priority: i.priority,
          decision: 'CONTINUE',
          decidedById: caller.membershipId,
          decidedAt: now,
        })),
      });
      if (undecided.length)
        await recordAudit(tx, {
          action: 'REALIGNMENT_DECIDED',
          entityType: 'RealignmentReview',
          entityId: id,
          after: {
            decision: 'CONTINUE',
            initiatives: undecided.map((i) => i.code),
          },
        });
      return this.view(tx, caller, id);
    });
  }

  /**
   * Closes the review: every initiative in delivery must have a decision.
   * Priorities are set, pause and stop go through the lifecycle, paused work
   * told to continue resumes, and owners and sponsors are told.
   */
  async close(
    caller: AuthContext,
    id: string,
    input: CloseRealignmentReviewInput,
  ): Promise<RealignmentReview> {
    return this.db.transaction(
      async (tx) => {
        const review = await this.openReview(tx, id);
        const now = this.clock.now();
        const initiatives = await tx.initiative.findMany({
          where: { planId: review.planId, status: { in: [...IN_REVIEW] } },
          select: initiativeSelect,
          orderBy: { code: 'asc' },
        });
        const decisions = await tx.realignmentDecision.findMany({
          where: { reviewId: id },
        });
        const byInitiative = new Map(decisions.map((d) => [d.initiativeId, d]));
        const missing = initiatives.filter((i) => !byInitiative.has(i.id));
        if (missing.length)
          throw new ConflictException({
            code: 'DECISIONS_MISSING',
            message: `${missing.length === 1 ? '1 initiative still needs' : `${missing.length} initiatives still need`} a decision: ${missing
              .slice(0, 5)
              .map((i) => i.code)
              .join(', ')}${missing.length > 5 ? '…' : ''}.`,
          });
        // Decided, then left delivery some other way: nothing to carry out.
        await tx.realignmentDecision.deleteMany({
          where: {
            reviewId: id,
            initiativeId: { notIn: initiatives.map((i) => i.id) },
          },
        });

        const signals = await this.signalsFor(tx, initiatives, now);
        const resumed: string[] = [];
        let statusChanged = false;
        for (const initiative of initiatives) {
          const d = byInitiative.get(initiative.id)!;
          const decision = d.decision as RealignmentDecisionKind;
          const after = statusAfter(initiative.status, decision);
          await tx.initiative.update({
            where: { id: initiative.id },
            data: {
              priority: d.priority,
              ...(after ? { status: after } : {}),
              ...(after === 'ACTIVE'
                ? { activatedAt: initiative.activatedAt ?? now }
                : {}),
            },
          });
          await tx.realignmentDecision.update({
            where: { id: d.id },
            data: {
              priorityBefore: initiative.priority,
              statusBefore: initiative.status,
              statusAfter: after,
              signals: signals.get(initiative.id)!,
            },
          });
          await recordAudit(tx, {
            action: 'REALIGNMENT_APPLIED',
            entityType: 'Initiative',
            entityId: initiative.id,
            before: { status: initiative.status, priority: initiative.priority },
            after: {
              review: review.title,
              decision,
              reason: d.reason,
              status: after ?? initiative.status,
              priority: d.priority,
            },
          });
          if (after) {
            statusChanged = true;
            if (after === 'ACTIVE') resumed.push(initiative.id);
          }
          // Telling everyone "continue" adds nothing; any change is told.
          if (decision !== 'CONTINUE' || after || d.priority !== initiative.priority)
            await alertInitiative(
              tx,
              initiative.id,
              decisionWords({
                title: review.title,
                decision,
                reason: d.reason,
                priorityBefore: initiative.priority,
                priority: d.priority,
              }),
            );
        }
        if (resumed.length) await this.recalculation.recalculateIn(tx, resumed);
        if (statusChanged)
          await this.recalculation.recalculateRollups(tx, [review.planId]);

        await tx.realignmentReview.update({
          where: { id },
          data: {
            status: 'CLOSED',
            closedAt: now,
            closedById: caller.membershipId,
            summary: input.summary || null,
          },
        });
        await recordAudit(tx, {
          action: 'REALIGNMENT_REVIEW_CLOSED',
          entityType: 'RealignmentReview',
          entityId: id,
          after: {
            title: review.title,
            ...countsOf(
              initiatives.length,
              initiatives.map(
                (i) => byInitiative.get(i.id)!.decision as RealignmentDecisionKind,
              ),
            ),
          },
        });
        return this.view(tx, caller, id);
      },
      { timeout: 60_000 },
    );
  }

  async remove(caller: AuthContext, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const review = await this.openReview(tx, id);
      await tx.realignmentReview.delete({ where: { id } });
      await recordAudit(tx, {
        action: 'REALIGNMENT_REVIEW_DISCARDED',
        entityType: 'RealignmentReview',
        entityId: id,
        before: { title: review.title },
      });
    });
  }

  // ---------------------------------------------------------------------------

  private async openReview(tx: TenantTransactionClient, id: string) {
    const review = await tx.realignmentReview.findUnique({
      where: { id },
      select: { id: true, title: true, status: true, planId: true },
    });
    if (!review) throw reviewNotFound();
    if (review.status !== 'OPEN') throw reviewClosed();
    return review;
  }

  private async localToday(tx: TenantTransactionClient): Promise<string> {
    const organisation = await tx.organisation.findFirstOrThrow({
      select: { timezone: true },
    });
    return localClock(this.clock.now(), organisation.timezone).date;
  }

  /** Health, progress, early warnings and broken assumptions, as they are now. */
  private async signalsFor(
    tx: TenantTransactionClient,
    initiatives: {
      id: string;
      status: InitiativeStatus;
      calculatedHealth: Parameters<typeof effectiveHealth>[0]['calculatedHealth'];
      healthOverride: Parameters<typeof effectiveHealth>[0]['healthOverride'];
      overrideExpiresAt: Date | null;
      verifiedProgress: unknown;
      plannedProgress: unknown;
    }[],
    now: Date,
  ): Promise<Map<string, RealignmentSignals>> {
    const ids = initiatives.map((i) => i.id);
    const [warnings, broken] = await Promise.all([
      loadEarlyWarnings(
        tx,
        initiatives.filter((i) => i.status === 'ACTIVE').map((i) => i.id),
        now,
      ),
      tx.initiativeAssumption.findMany({
        where: { initiativeId: { in: ids }, state: 'BROKEN' },
        select: {
          initiativeId: true,
          direction: true,
          threshold: true,
          brokenValue: true,
          indicator: { select: { name: true, unit: true } },
        },
        orderBy: { brokenOn: 'asc' },
      }),
    ]);
    const brokenBy = new Map<string, string[]>();
    for (const a of broken) {
      const words = assumptionWords({
        indicator: a.indicator,
        direction: a.direction as AssumptionDirection,
        threshold: toNumber(a.threshold),
      });
      const value =
        a.brokenValue === null
          ? ''
          : `: now ${valueWords(toNumber(a.brokenValue), a.indicator.unit)}`;
      brokenBy.set(a.initiativeId, [
        ...(brokenBy.get(a.initiativeId) ?? []),
        `Assumed ${words.charAt(0).toLowerCase()}${words.slice(1)}${value}`,
      ]);
    }
    return new Map(
      initiatives.map((i) => [
        i.id,
        {
          health: effectiveHealth(i, now).health,
          verifiedProgress: toNumber(i.verifiedProgress as never),
          plannedProgress: toNumber(i.plannedProgress as never),
          earlyWarnings: warnings.get(i.id) ?? [],
          brokenAssumptions: brokenBy.get(i.id) ?? [],
        },
      ]),
    );
  }

  private async view(
    tx: TenantTransactionClient,
    caller: AuthContext,
    id: string,
  ): Promise<RealignmentReview> {
    const review = await tx.realignmentReview.findUnique({
      where: { id },
      include: {
        plan: { select: { id: true, name: true } },
        openedBy: personSelect,
        closedBy: personSelect,
        decisions: { include: { decidedBy: personSelect } },
      },
    });
    if (!review) throw reviewNotFound();
    const open = review.status === 'OPEN';
    const now = this.clock.now();

    const elements = await tx.strategyElement.findMany({
      where: { planId: review.planId },
      select: {
        id: true,
        code: true,
        title: true,
        parentId: true,
        level: { select: { depth: true } },
      },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });
    const byId = new Map(elements.map((e) => [e.id, e]));
    const pillarOf = (elementId: string | null | undefined) => {
      let node = elementId ? byId.get(elementId) : undefined;
      while (node?.parentId) node = byId.get(node.parentId);
      return node && node.level.depth === 1
        ? { id: node.id, code: node.code, title: node.title }
        : null;
    };
    const primary = (links: { elementId: string; isPrimary: boolean }[]) =>
      (links.find((l) => l.isPrimary) ?? links[0])?.elementId;

    const decisions = new Map(review.decisions.map((d) => [d.initiativeId, d]));
    const initiatives = await tx.initiative.findMany({
      where: open
        ? { planId: review.planId, status: { in: [...IN_REVIEW] } }
        : { id: { in: review.decisions.map((d) => d.initiativeId) } },
      select: initiativeSelect,
      orderBy: { code: 'asc' },
    });
    const visible = initiatives.filter((i) => canSeeInitiative(caller, i));
    const live = open ? await this.signalsFor(tx, visible, now) : null;

    const rows: (RealignmentRow & { rank: number })[] = visible.map((i) => {
      const d = decisions.get(i.id);
      const signals = (live?.get(i.id) ??
        d?.signals) as RealignmentSignals;
      const status = open ? i.status : (d?.statusBefore ?? i.status);
      return {
        initiative: {
          id: i.id,
          code: i.code,
          title: i.title,
          status,
          priority: open ? i.priority : (d?.priorityBefore ?? i.priority),
          pillar: pillarOf(primary(i.objectiveLinks)),
          owner: toPersonRef(i.owner),
        },
        signals,
        statusAfter: open ? null : (d?.statusAfter ?? null),
        decision: d
          ? {
              priority: d.priority,
              decision: d.decision as RealignmentDecisionKind,
              reason: d.reason,
              decidedBy: toPersonRef(d.decidedBy),
              decidedAt: d.decidedAt.toISOString(),
            }
          : null,
        rank: attentionRank(status, signals),
      };
    });
    rows.sort(
      (a, b) =>
        a.rank - b.rank ||
        a.initiative.priority - b.initiative.priority ||
        a.initiative.code.localeCompare(b.initiative.code),
    );

    // Objectives with nothing in delivery, linked to them or below.
    const gaps: RealignmentReview['gaps'] = [];
    if (open) {
      const delivered = new Set<string>();
      for (const i of initiatives)
        for (const link of i.objectiveLinks) {
          let node = byId.get(link.elementId);
          while (node) {
            delivered.add(node.id);
            node = node.parentId ? byId.get(node.parentId) : undefined;
          }
        }
      for (const e of elements)
        if (e.level.depth === 2 && !delivered.has(e.id))
          gaps.push({
            id: e.id,
            code: e.code,
            title: e.title,
            pillar: pillarOf(e.id),
          });
    }

    const decider = mayDecide(caller);
    return {
      id: review.id,
      title: review.title,
      status: review.status as 'OPEN' | 'CLOSED',
      plan: review.plan,
      openedBy: toPersonRef(review.openedBy),
      openedAt: review.openedAt.toISOString(),
      closedBy: toPersonRef(review.closedBy),
      closedAt: review.closedAt?.toISOString() ?? null,
      summary: review.summary,
      counts: countsOf(
        rows.length,
        rows.flatMap((r) => (r.decision ? [r.decision.decision] : [])),
      ),
      rows: rows.map(({ rank: _rank, ...row }) => row),
      gaps,
      can: { decide: open && decider, close: open && decider, remove: open && decider },
    };
  }
}

function countsOf(
  initiatives: number,
  decided: readonly RealignmentDecisionKind[],
): Counts {
  const counts = Object.fromEntries(
    REALIGNMENT_DECISIONS.map((k) => [k, decided.filter((d) => d === k).length]),
  ) as Record<RealignmentDecisionKind, number>;
  return { initiatives, decided: decided.length, ...counts };
}
