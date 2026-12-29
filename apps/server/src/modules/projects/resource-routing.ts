/**
 * Who decides a resource request (slice 51i, ADR-079). The project's
 * approver, picked by department in its settings, decides while the cost
 * stays within the rules' limit; above it, the MD/CEO. Nobody decides their
 * own request: an approver who asked passes it to the MD/CEO, and an MD/CEO
 * who asked, with no other MD/CEO, passes it to the approver, or else the
 * Strategy Office.
 */
import {
  type ProjectRights,
  type ResourceDeciderLevel,
  routeResource,
} from '@sims/contracts';
import { toNumber } from '../../common/data/numbers.js';
import {
  budgetedTotal,
  type ResourceDecider,
  waitsOn,
} from '../../domain/projects/project-budget.js';
import {
  TenantContext,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import { alertResource, type ResourceAbout } from '../alerts/raise-alerts.js';
import { loadActiveRules } from '../delivery/element-rollups.js';
import { money } from '../reports/render/formatting.js';

export interface ResourceRoute {
  deciderLevel: ResourceDeciderLevel;
  deciderId: string | null;
  deciderReason: string;
}

/** What routing needs about a project, loaded once for all its requests. */
export interface RoutingContext {
  rights: ProjectRights;
  money: (value: number) => string;
  approverId: string | null;
  /** The approver is still an active member. */
  approverActive: boolean;
  /** Every active MD/CEO. */
  ceoIds: string[];
}

export async function loadRouting(
  tx: TenantTransactionClient,
  approverId: string | null,
): Promise<RoutingContext> {
  const { config } = await loadActiveRules(tx);
  const { organisationId } = TenantContext.require();
  const { currency } = await tx.organisation.findUniqueOrThrow({
    where: { id: organisationId },
    select: { currency: true },
  });
  const active = await tx.membership.findMany({
    where: {
      status: 'ACTIVE',
      OR: [
        { roles: { has: 'CEO' } },
        ...(approverId ? [{ id: approverId }] : []),
      ],
    },
    select: { id: true, roles: true },
  });
  return {
    rights: config.projectRights,
    money: (v) => money(v, currency),
    approverId,
    approverActive: active.some((m) => m.id === approverId),
    ceoIds: active.filter((m) => m.roles.includes('CEO')).map((m) => m.id),
  };
}

/** Where one request goes. Pure: everything it needs is in the context. */
export function routeRequest(
  ctx: RoutingContext,
  input: { requestedById: string; cost: number | null; budget: number },
): ResourceRoute {
  const rule = routeResource(
    ctx.rights,
    { cost: input.cost, budget: input.budget },
    ctx.money,
  );
  const approverFree =
    ctx.approverActive && ctx.approverId !== input.requestedById;
  const toApprover = (reason: string): ResourceRoute => ({
    deciderLevel: 'APPROVER',
    deciderId: ctx.approverId,
    deciderReason: reason,
  });
  if (rule.level === 'APPROVER' && approverFree) return toApprover(rule.reason);

  // Within the limit, but the approver cannot take it: say why.
  const cause =
    rule.level === 'CEO'
      ? null
      : !ctx.approverId
        ? 'The project has no approver'
        : !ctx.approverActive
          ? 'The project’s approver has left'
          : 'The project’s approver asked for it';
  const why = cause ? `${rule.reason}. ${cause}` : rule.reason;
  if (ctx.ceoIds.some((id) => id !== input.requestedById))
    return {
      deciderLevel: 'CEO',
      deciderId: null,
      deciderReason: cause ? `${why}, so the MD/CEO decides` : why,
    };
  if (approverFree)
    return toApprover(
      `${why}. The MD/CEO asked for it, so the project’s approver decides`,
    );
  return {
    deciderLevel: 'STRATEGY_OFFICE',
    deciderId: null,
    deciderReason: `${why}. No MD/CEO other than whoever asked can decide it, so the Strategy Office does`,
  };
}

/** Everyone who may decide a request where it waits. */
async function decidersOf(
  tx: TenantTransactionClient,
  route: ResourceDecider,
  ctx: RoutingContext,
): Promise<string[]> {
  const on = waitsOn(route);
  if ('person' in on) return [on.person];
  if (on.role === 'CEO') return ctx.ceoIds;
  const office = await tx.membership.findMany({
    where: { status: 'ACTIVE', roles: { has: 'STRATEGY_OFFICE' } },
    select: { id: true },
  });
  return office.map((p) => p.id);
}

/** Tells whoever decides a request, but whoever asked, that it is theirs. */
export async function alertDeciders(
  tx: TenantTransactionClient,
  about: ResourceAbout,
  route: ResourceRoute,
  ctx: RoutingContext,
  change: string,
  requesterId: string,
) {
  const people = (await decidersOf(tx, route, ctx)).filter(
    (id) => id !== requesterId,
  );
  await alertResource(tx, about, `${change}; it is yours to decide`, people);
}

/**
 * Sends a project's waiting requests to whoever decides them now, after its
 * budget, a cost or its approver changes, or someone leaves, and tells the
 * new decider. Requests sent before approvers stay with the Strategy Office.
 * `only` limits it to some requests, when nothing else about the project
 * changed.
 */
export async function rerouteAndAlert(
  tx: TenantTransactionClient,
  projectId: string,
  only?: readonly string[],
): Promise<void> {
  const project = await tx.project.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      id: true,
      code: true,
      name: true,
      approverId: true,
      budgetLines: { select: { budgeted: true } },
      resources: {
        where: {
          status: 'REQUESTED',
          sentBeforeApprovers: false,
          ...(only ? { id: { in: [...only] } } : {}),
        },
        select: {
          id: true,
          name: true,
          requestedById: true,
          estimatedCost: true,
          deciderLevel: true,
          deciderId: true,
          deciderReason: true,
        },
      },
    },
  });
  if (project.resources.length === 0) return;
  const ctx = await loadRouting(tx, project.approverId);
  const budget = budgetedTotal(
    project.budgetLines.map((l) => ({ budgeted: toNumber(l.budgeted) })),
  );
  for (const r of project.resources) {
    const route = routeRequest(ctx, {
      requestedById: r.requestedById,
      cost: r.estimatedCost === null ? null : toNumber(r.estimatedCost),
      budget,
    });
    const newDecider =
      route.deciderLevel !== r.deciderLevel || route.deciderId !== r.deciderId;
    if (!newDecider && route.deciderReason === r.deciderReason) continue;
    await tx.projectResource.update({ where: { id: r.id }, data: route });
    if (!newDecider) continue;
    await recordAudit(tx, {
      action: 'RESOURCE_REROUTED',
      entityType: 'ProjectResource',
      entityId: r.id,
      after: route,
    });
    await alertDeciders(
      tx,
      { id: r.id, name: r.name, project },
      route,
      ctx,
      'sent it on',
      r.requestedById,
    );
  }
}
