/**
 * A project's money and the resources it needs (ADR-048). Pure.
 */
import type {
  BudgetTotals,
  ProjectStatus,
  ResourceDeciderLevel,
  ResourceStatus,
} from '@sims/contracts';
import {
  isClosed,
  isProjectOffice,
  type ProjectViewer,
  projectPermissions,
} from './project-access.js';

export interface MoneyLine {
  id: string;
  budgeted: number;
  spent: number;
}
export interface MoneyResource {
  budgetLineId: string | null;
  status: ResourceStatus;
  estimatedCost: number | null;
}

const round = (n: number) => Math.round(n * 100) / 100;
const costOf = (resources: MoneyResource[], status: ResourceStatus) =>
  round(
    resources
      .filter((r) => r.status === status)
      .reduce((sum, r) => sum + (r.estimatedCost ?? 0), 0),
  );

/** Committed: approved, not secured yet. Once secured, its spend is recorded on a line. */
export function budgetTotals(
  lines: MoneyLine[],
  resources: MoneyResource[],
): BudgetTotals {
  const budgeted = budgetedTotal(lines);
  const spent = round(lines.reduce((sum, l) => sum + l.spent, 0));
  const committed = costOf(resources, 'APPROVED');
  const remaining = round(budgeted - spent - committed);
  return {
    budgeted,
    spent,
    committed,
    remaining,
    awaitingDecision: costOf(resources, 'REQUESTED'),
    overBudget: remaining < 0,
  };
}

export function lineTotals(line: MoneyLine, resources: MoneyResource[]) {
  const mine = resources.filter((r) => r.budgetLineId === line.id);
  const committed = costOf(mine, 'APPROVED');
  const remaining = round(line.budgeted - line.spent - committed);
  return {
    committed,
    remaining,
    overBudget: remaining < 0,
    resources: mine.length,
  };
}

interface ProjectRef {
  status: ProjectStatus;
  ownerId: string | null;
}

/** Budget lines and spend: the project's planners. */
export const canEditBudget = (viewer: ProjectViewer, project: ProjectRef) =>
  projectPermissions(viewer, project).plan;

/**
 * Who requests resources: the planners for anything, a workstream lead for
 * their own workstream.
 */
export function canRequestFor(
  viewer: ProjectViewer,
  project: ProjectRef,
  workstream: { leadId: string | null } | null,
): boolean {
  if (isClosed(project.status)) return false;
  if (projectPermissions(viewer, project).plan) return true;
  return workstream !== null && workstream.leadId === viewer.membershipId;
}

/** Where a request waits for a decision (ADR-079). */
export interface ResourceDecider {
  /** APPROVER: deciderId; CEO: any MD/CEO but whoever asked; STRATEGY_OFFICE: the last resort, and requests sent before approvers. */
  deciderLevel: ResourceDeciderLevel;
  deciderId: string | null;
}

/**
 * Who a request waits on: the named approver, or everyone with a role. An
 * approver's request whose approver was removed falls to the MD/CEO.
 */
export function waitsOn(
  resource: ResourceDecider,
): { person: string } | { role: Exclude<ResourceDeciderLevel, 'APPROVER'> } {
  if (resource.deciderLevel === 'APPROVER')
    return resource.deciderId !== null
      ? { person: resource.deciderId }
      : { role: 'CEO' };
  return { role: resource.deciderLevel };
}

/** Whether the viewer decides a waiting request. Nobody decides their own. */
export function decidesResource(
  viewer: ProjectViewer,
  resource: ResourceDecider & { requestedById: string },
): boolean {
  if (resource.requestedById === viewer.membershipId) return false;
  const on = waitsOn(resource);
  if ('person' in on) return on.person === viewer.membershipId;
  return on.role === 'STRATEGY_OFFICE'
    ? isProjectOffice(viewer)
    : viewer.roles.includes('CEO');
}

/** A project's total budget, as the decision rights measure it. */
export const budgetedTotal = (lines: readonly { budgeted: number }[]) =>
  round(lines.reduce((sum, l) => sum + l.budgeted, 0));

export function resourcePermissions(
  viewer: ProjectViewer,
  project: ProjectRef,
  resource: ResourceDecider & {
    status: ResourceStatus;
    requestedById: string;
  },
) {
  const open = !isClosed(project.status);
  const mine =
    projectPermissions(viewer, project).plan ||
    resource.requestedById === viewer.membershipId;
  return {
    edit: open && mine && resource.status === 'REQUESTED',
    remove:
      open &&
      mine &&
      (resource.status === 'REQUESTED' || resource.status === 'DECLINED'),
    decide:
      open &&
      resource.status === 'REQUESTED' &&
      decidesResource(viewer, resource),
    secure: open && mine && resource.status === 'APPROVED',
  };
}
