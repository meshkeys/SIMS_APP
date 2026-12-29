/**
 * Who decides a resource request (slice 51i, ADR-079). The project's
 * approver, picked by department in its settings, decides while the cost
 * stays within the rules' limit; above it, the MD/CEO. Nobody decides their
 * own request: an approver who asked passes it to the MD/CEO, and an MD/CEO
 * who asked, with no other MD/CEO, passes it to the approver, or else the
 * Strategy Office.
 */
import { routeResource } from '@sims/contracts';
import { toNumber } from '../../common/data/numbers.js';
import {
  TenantContext,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import { alertResource } from '../alerts/raise-alerts.js';
import { loadActiveRules } from '../delivery/element-rollups.js';
import { money } from '../reports/render/formatting.js';

export type DeciderLevel = 'APPROVER' | 'CEO' | 'STRATEGY_OFFICE';

export interface ResourceRoute {
  deciderLevel: DeciderLevel;
  deciderId: string | null;
  deciderReason: string;
}

export async function routeResourceRequest(
  tx: TenantTransactionClient,
  input: {
    approverId: string | null;
    requestedById: string;
    cost: number | null;
    /** The project's total budget. */
    budget: number;
  },
): Promise<ResourceRoute> {
  const { config } = await loadActiveRules(tx);
  const { organisationId } = TenantContext.require();
  const { currency } = await tx.organisation.findUniqueOrThrow({
    where: { id: organisationId },
    select: { currency: true },
  });
  const rule = routeResource(
    config.projectRights,
    { cost: input.cost, budget: input.budget },
    (v) => money(v, currency),
  );

  const approver = input.approverId
    ? await tx.membership.findFirst({
        where: { id: input.approverId, status: 'ACTIVE' },
        select: { id: true },
      })
    : null;
  const approverFree = approver !== null && approver.id !== input.requestedById;
  const toApprover = (reason: string): ResourceRoute => ({
    deciderLevel: 'APPROVER',
    deciderId: approver!.id,
    deciderReason: reason,
  });

  if (rule.level === 'APPROVER' && approverFree) return toApprover(rule.reason);

  const why =
    rule.level === 'CEO'
      ? rule.reason
      : `${rule.reason}. ${
          !input.approverId
            ? 'The project has no approver, so the MD/CEO decides'
            : approver === null
              ? 'The project’s approver has left, so the MD/CEO decides'
              : 'The project’s approver asked for it, so the MD/CEO decides'
        }`;
  const otherCeos = await tx.membership.count({
    where: {
      status: 'ACTIVE',
      roles: { has: 'CEO' },
      id: { not: input.requestedById },
    },
  });
  if (otherCeos > 0)
    return { deciderLevel: 'CEO', deciderId: null, deciderReason: why };
  if (approverFree)
    return toApprover(
      `${why.replace(/, so the MD\/CEO decides$/, '')}. The MD/CEO asked for it, so the project’s approver decides`,
    );
  return {
    deciderLevel: 'STRATEGY_OFFICE',
    deciderId: null,
    deciderReason: `${why.replace(/, so the MD\/CEO decides$/, '')}. No MD/CEO other than whoever asked can decide it, so the Strategy Office does`,
  };
}

/**
 * Sends a project's waiting requests to whoever decides them now: after its
 * approver changes, or someone leaves. Returns the requests that moved.
 */
export async function rerouteWaiting(
  tx: TenantTransactionClient,
  projectId: string,
): Promise<{ id: string; route: ResourceRoute; newDecider: boolean }[]> {
  const project = await tx.project.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      approverId: true,
      budgetLines: { select: { budgeted: true } },
      resources: {
        where: { status: 'REQUESTED' },
        select: {
          id: true,
          requestedById: true,
          estimatedCost: true,
          deciderLevel: true,
          deciderId: true,
          deciderReason: true,
        },
      },
    },
  });
  const budget = project.budgetLines.reduce(
    (sum, l) => sum + toNumber(l.budgeted),
    0,
  );
  const moved: { id: string; route: ResourceRoute; newDecider: boolean }[] = [];
  for (const r of project.resources) {
    // Requests sent before approvers existed stay with the Strategy Office.
    if (
      r.deciderLevel === 'STRATEGY_OFFICE' &&
      r.deciderReason?.startsWith('Sent before')
    )
      continue;
    const route = await routeResourceRequest(tx, {
      approverId: project.approverId,
      requestedById: r.requestedById,
      cost: r.estimatedCost === null ? null : toNumber(r.estimatedCost),
      budget,
    });
    if (
      route.deciderLevel === r.deciderLevel &&
      route.deciderId === r.deciderId &&
      route.deciderReason === r.deciderReason
    )
      continue;
    await tx.projectResource.update({ where: { id: r.id }, data: route });
    moved.push({
      id: r.id,
      route,
      newDecider:
        route.deciderLevel !== r.deciderLevel ||
        route.deciderId !== r.deciderId,
    });
  }
  return moved;
}

/** Everyone who may decide a request at its level, but whoever asked. */
async function decidersOf(
  tx: TenantTransactionClient,
  route: Pick<ResourceRoute, 'deciderLevel' | 'deciderId'>,
): Promise<string[]> {
  if (route.deciderLevel === 'APPROVER' && route.deciderId)
    return [route.deciderId];
  const people = await tx.membership.findMany({
    where: {
      status: 'ACTIVE',
      roles: {
        hasSome:
          route.deciderLevel === 'STRATEGY_OFFICE'
            ? ['STRATEGY_OFFICE']
            : ['CEO'],
      },
    },
    select: { id: true },
  });
  return people.map((p) => p.id);
}

export async function alertDeciders(
  tx: TenantTransactionClient,
  resourceId: string,
  route: ResourceRoute,
  change: string,
  requesterId: string,
) {
  const people = (await decidersOf(tx, route)).filter(
    (id) => id !== requesterId,
  );
  await alertResource(
    tx,
    resourceId,
    `${change}; it is yours to decide`,
    people,
  );
}

/** Moves waiting requests and tells whoever decides them now. */
export async function rerouteAndAlert(
  tx: TenantTransactionClient,
  projectId: string,
): Promise<void> {
  const moved = await rerouteWaiting(tx, projectId);
  for (const { id, route, newDecider } of moved) {
    if (!newDecider) continue;
    const r = await tx.projectResource.findUniqueOrThrow({
      where: { id },
      select: { requestedById: true },
    });
    await recordAudit(tx, {
      action: 'RESOURCE_REROUTED',
      entityType: 'ProjectResource',
      entityId: id,
      after: route,
    });
    await alertDeciders(tx, id, route, 'sent it on', r.requestedById);
  }
}
