import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Oversight, OversightQuery } from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate } from '../../common/data/numbers.js';
import { canSeeInitiative } from '../../domain/access/initiative-visibility.js';
import { effectiveHealth } from '../../domain/delivery/health.js';
import {
  oversee,
  type OversightSnapshot,
  type SnapshotPerson,
} from '../../domain/oversight/oversight.js';
import { TenantPrismaService } from '../../infrastructure/database/index.js';
import { alertEarlyWarning } from '../alerts/raise-alerts.js';
import { loadEarlyWarnings } from '../delivery/early-warnings.js';
import type { AuthContext } from '../auth/index.js';
import { PlansService } from '../strategy/plans.service.js';

const memberSelect = { id: true, user: { select: { name: true } } } as const;
const member = (
  m: { id: string; user: { name: string } } | null,
): SnapshotPerson | null =>
  m ? { id: m.id, name: m.user.name, invited: false } : null;

/**
 * Oversight for the Strategy Office, MD/CEO and Board (ADR-042): loads the
 * current plan in a handful of queries and runs the checks over it.
 */
@Injectable()
export class OversightService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly plans: PlansService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(viewer: AuthContext, query: OversightQuery): Promise<Oversight> {
    const now = this.clock.now();
    const { plan, pillars, snapshot } = await this.snapshot(now, viewer);
    const scope = query.pillarId
      ? pillars.find((p) => p.id === query.pillarId)
      : null;
    if (query.pillarId && !scope) {
      throw new NotFoundException({
        code: 'ELEMENT_NOT_FOUND',
        message: 'There is no such pillar in the current plan.',
      });
    }
    return {
      plan,
      asAt: now.toISOString(),
      pillars,
      scope: scope ?? null,
      ...oversee(snapshot, scope?.id),
    };
  }

  /**
   * Early warning alerts (slice 51e), once a day: the owner and sponsor of
   * each active initiative in the current plan hear of a warning the first
   * time it appears. One that clears and comes back is told again. Returns
   * how many initiatives had news.
   */
  async alertEarlyWarnings(): Promise<number> {
    const now = this.clock.now();
    const planId = await this.plans.currentPlanId();
    return this.db.transaction(async (tx) => {
      const rows = await tx.initiative.findMany({
        where: { planId, status: 'ACTIVE' },
        select: { id: true, earlyWarningsAlerted: true },
      });
      const warnings = await loadEarlyWarnings(
        tx,
        rows.map((r) => r.id),
        now,
      );
      let told = 0;
      for (const row of rows) {
        const current = warnings.get(row.id) ?? [];
        const fresh = current.filter(
          (w) => !row.earlyWarningsAlerted.includes(w.kind),
        );
        if (fresh.length > 0) {
          const more =
            fresh.length > 1
              ? ` · ${fresh.length - 1} more ${fresh.length === 2 ? 'sign' : 'signs'}`
              : '';
          await alertEarlyWarning(
            tx,
            row.id,
            `Early warning: ${fresh[0]!.detail}${more}`,
          );
          told++;
        }
        const kinds = current.map((w) => w.kind);
        if (
          kinds.length !== row.earlyWarningsAlerted.length ||
          kinds.some((k) => !row.earlyWarningsAlerted.includes(k))
        )
          await tx.initiative.update({
            where: { id: row.id },
            data: { earlyWarningsAlerted: kinds },
          });
      }
      return told;
    });
  }

  /**
   * The current plan as the checks read it. With a viewer, sensitive work
   * they may not see is marked invisible; without one (reminders), all of it
   * is visible and `access` lets the caller decide per recipient.
   */
  async snapshot(now: Date, viewer: AuthContext | null) {
    const planId = await this.plans.currentPlanId();
    const { plan, elements, initiatives, warnings } = await this.db.transaction(
      async (tx) => ({
        plan: await tx.strategicPlan.findUniqueOrThrow({
          where: { id: planId },
          select: { id: true, name: true },
        }),
        elements: await tx.strategyElement.findMany({
          where: { planId },
          select: {
            id: true,
            code: true,
            title: true,
            parentId: true,
            health: true,
            level: { select: { depth: true } },
            owner: { select: memberSelect },
          },
          orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
        }),
        initiatives: await tx.initiative.findMany({
          where: { planId },
          select: {
            id: true,
            code: true,
            title: true,
            status: true,
            isSensitive: true,
            ownerId: true,
            sponsorId: true,
            benefitsOwnerId: true,
            reviewedAt: true,
            calculatedHealth: true,
            healthOverride: true,
            overrideExpiresAt: true,
            baselineEnd: true,
            forecastEnd: true,
            owner: { select: memberSelect },
            ownerInvitation: {
              select: { id: true, name: true, email: true, expiresAt: true },
            },
            sponsor: { select: memberSelect },
            objectiveLinks: { select: { elementId: true, isPrimary: true } },
            milestones: {
              select: {
                id: true,
                title: true,
                status: true,
                baselineDate: true,
                forecastDate: true,
                tasks: {
                  select: {
                    id: true,
                    title: true,
                    status: true,
                    dueDate: true,
                    assignee: { select: memberSelect },
                    assigneeInvitation: {
                      select: {
                        id: true,
                        name: true,
                        email: true,
                        expiresAt: true,
                      },
                    },
                  },
                  orderBy: { createdAt: 'asc' },
                },
              },
              orderBy: [{ sortOrder: 'asc' }, { baselineDate: 'asc' }],
            },
          },
          orderBy: { code: 'asc' },
        }),
        warnings: await loadEarlyWarnings(
          tx,
          (
            await tx.initiative.findMany({
              where: { planId, status: 'ACTIVE' },
              select: { id: true },
            })
          ).map((i) => i.id),
          now,
        ),
      }),
    );

    const pillars = elements
      .filter((e) => e.level.depth === 1)
      .map(({ id, code, title }) => ({ id, code, title }));

    const invitee = (
      i: {
        id: string;
        name: string | null;
        email: string;
        expiresAt: Date;
      } | null,
    ): SnapshotPerson | null =>
      i
        ? {
            id: i.id,
            name: i.name ?? i.email,
            invited: true,
            expired: i.expiresAt.getTime() <= now.getTime(),
          }
        : null;

    const snapshot: OversightSnapshot = {
      today: toIsoDate(now),
      elements: elements.map((e) => ({
        id: e.id,
        code: e.code,
        title: e.title,
        parentId: e.parentId,
        depth: e.level.depth,
        owner: member(e.owner),
        health: e.health,
      })),
      initiatives: initiatives.map((i) => ({
        id: i.id,
        code: i.code,
        title: i.title,
        status: i.status,
        visible: viewer ? canSeeInitiative(viewer, i) : true,
        reviewed: i.reviewedAt !== null,
        health: effectiveHealth(i, now).health,
        primaryElementId:
          (i.objectiveLinks.find((l) => l.isPrimary) ?? i.objectiveLinks[0])
            ?.elementId ?? null,
        elementIds: i.objectiveLinks.map((l) => l.elementId),
        owner: member(i.owner) ?? invitee(i.ownerInvitation),
        sponsor: member(i.sponsor),
        end: toIsoDate(i.forecastEnd ?? i.baselineEnd),
        warnings: warnings.get(i.id) ?? [],
        milestones: i.milestones.map((m) => ({
          id: m.id,
          title: m.title,
          due: toIsoDate(m.forecastDate ?? m.baselineDate),
          open: m.status === 'NOT_STARTED' || m.status === 'IN_PROGRESS',
        })),
        tasks: i.milestones.flatMap((m) =>
          m.tasks.map((t) => ({
            id: t.id,
            title: t.title,
            done: t.status === 'DONE',
            dueDate: toIsoDate(t.dueDate),
            assignee: member(t.assignee) ?? invitee(t.assigneeInvitation),
          })),
        ),
      })),
    };

    const access = new Map(
      initiatives.map((i) => [
        i.id,
        {
          isSensitive: i.isSensitive,
          ownerId: i.ownerId,
          sponsorId: i.sponsorId,
          benefitsOwnerId: i.benefitsOwnerId,
        },
      ]),
    );
    return { plan, pillars, snapshot, access };
  }
}
