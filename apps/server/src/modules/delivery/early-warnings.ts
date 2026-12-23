import type { EarlyWarning } from '@sims/contracts';
import { toIsoDate, toNumber } from '../../common/data/numbers.js';
import {
  earlyWarnings,
  LOOKBACK_DAYS,
  TASK_MOVES,
} from '../../domain/delivery/early-warning.js';
import { effectiveHealth } from '../../domain/delivery/health.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { loadActiveRules } from './element-rollups.js';

const DAY_MS = 86_400_000;

/**
 * Early warnings (slice 51e, ADR-060) for the given initiatives, by id; only
 * those with any are in the map. Reads the progress snapshots of the last
 * LOOKBACK_DAYS, today's figures, milestones and plan tasks, in three
 * queries whatever the number of initiatives.
 */
export async function loadEarlyWarnings(
  tx: Prisma.TransactionClient,
  initiativeIds: string[],
  now: Date,
): Promise<Map<string, EarlyWarning[]>> {
  const out = new Map<string, EarlyWarning[]>();
  if (initiativeIds.length === 0) return out;
  const today = toIsoDate(now)!;
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - LOOKBACK_DAYS * DAY_MS);

  const [rules, initiatives, snapshots] = await Promise.all([
    loadActiveRules(tx),
    tx.initiative.findMany({
      where: { id: { in: initiativeIds }, status: 'ACTIVE' },
      select: {
        id: true,
        status: true,
        calculatedHealth: true,
        healthOverride: true,
        overrideExpiresAt: true,
        plannedProgress: true,
        verifiedProgress: true,
        baselineEnd: true,
        milestones: {
          where: { status: { not: 'CANCELLED' } },
          select: {
            title: true,
            isCritical: true,
            baselineDate: true,
            forecastDate: true,
            verifiedCompletion: true,
            status: true,
            tasks: {
              where: { status: { not: 'DONE' }, dueDateMoves: { gte: TASK_MOVES } },
              select: { id: true },
            },
          },
        },
      },
    }),
    tx.progressSnapshot.findMany({
      where: { initiativeId: { in: initiativeIds }, asOf: { gte: since } },
      select: {
        initiativeId: true,
        asOf: true,
        plannedProgress: true,
        verifiedProgress: true,
      },
    }),
  ]);

  for (const i of initiatives) {
    const history = snapshots
      .filter((s) => s.initiativeId === i.id && toIsoDate(s.asOf)! < today)
      .map((s) => ({
        asOf: toIsoDate(s.asOf)!,
        planned: toNumber(s.plannedProgress),
        verified: toNumber(s.verifiedProgress),
      }));
    // Today's figures are the newest point.
    history.push({
      asOf: today,
      planned: toNumber(i.plannedProgress),
      verified: toNumber(i.verifiedProgress),
    });
    const warnings = earlyWarnings({
      today,
      status: i.status,
      health: effectiveHealth(i, now).health,
      amberMaxPpBehind: rules.config.rag.amberMaxPpBehind,
      history,
      baselineEnd: toIsoDate(i.baselineEnd),
      milestones: i.milestones.map((m) => ({
        title: m.title,
        isCritical: m.isCritical,
        baselineDate: toIsoDate(m.baselineDate)!,
        forecastDate: toIsoDate(m.forecastDate),
        verified: toNumber(m.verifiedCompletion),
        complete: m.status === 'COMPLETE',
      })),
      tasksMovedOften: i.milestones.reduce((n, m) => n + m.tasks.length, 0),
    });
    if (warnings.length > 0) out.set(i.id, warnings);
  }
  return out;
}
