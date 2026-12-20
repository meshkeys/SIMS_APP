import type { InitiativeStatus } from '../../generated/prisma/enums.js';

/**
 * Initiative lifecycle (ADR-038: no approval step; reviewing is a marker,
 * not a gate):
 *
 *   DRAFT ──▶ ACTIVE ⇄ ON_HOLD
 *               │
 *               └──▶ CLOSED
 *   any open status ──▶ CANCELLED
 *
 * PROPOSED and APPROVED belong to the old approval step: nothing enters them
 * now, and initiatives still in them can start or be cancelled.
 * Closed and cancelled are final: history stays for benefits tracking and audit.
 */
const TRANSITIONS: Record<InitiativeStatus, readonly InitiativeStatus[]> = {
  DRAFT: ['ACTIVE', 'CANCELLED'],
  PROPOSED: ['ACTIVE', 'DRAFT', 'CANCELLED'],
  APPROVED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['ON_HOLD', 'CLOSED', 'CANCELLED'],
  ON_HOLD: ['ACTIVE', 'CANCELLED'],
  CLOSED: [],
  CANCELLED: [],
};

/** Moves that must say why (they stop or pause delivery). */
const NEEDS_REASON: readonly InitiativeStatus[] = [
  'ON_HOLD',
  'CANCELLED',
  'CLOSED',
];

export function allowedTransitions(
  from: InitiativeStatus,
): readonly InitiativeStatus[] {
  return TRANSITIONS[from];
}

export function canTransition(
  from: InitiativeStatus,
  to: InitiativeStatus,
): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Not delivering yet: its owner and sponsor may start it. */
const NOT_STARTED: readonly InitiativeStatus[] = [
  'DRAFT',
  'PROPOSED',
  'APPROVED',
];

/**
 * Who may make a move: the Strategy Office any; an initiative's owner and
 * sponsor may start delivery. Pausing, closing and cancelling stay with the
 * Strategy Office.
 */
export function mayMakeTransition(
  relation: 'OFFICE' | 'SPONSOR' | 'OWNER' | 'NONE',
  from: InitiativeStatus,
  to: InitiativeStatus,
): boolean {
  if (!canTransition(from, to)) return false;
  if (relation === 'OFFICE') return true;
  if (relation === 'NONE') return false;
  return to === 'ACTIVE' && NOT_STARTED.includes(from);
}

export function transitionNeedsReason(to: InitiativeStatus): boolean {
  return NEEDS_REASON.includes(to);
}

/** Statuses whose baseline (dates, budget, milestone plan) is locked. */
export function isBaselineLocked(status: InitiativeStatus): boolean {
  return (
    status === 'ACTIVE' ||
    status === 'ON_HOLD' ||
    status === 'CLOSED' ||
    status === 'CANCELLED'
  );
}

export interface ReadinessFacts {
  ownerId: string | null;
  sponsorId: string | null;
  baselineStart: Date | null;
  baselineEnd: Date | null;
  hasPrimaryObjective: boolean;
  /** Milestones with weight above zero. */
  weightedMilestones: number;
}

/**
 * What is missing before an initiative can start delivering — health cannot be
 * calculated, or accountability assigned, without these.
 */
export function activationGaps(facts: ReadinessFacts): string[] {
  const gaps: string[] = [];
  if (!facts.ownerId) gaps.push('Assign an initiative owner');
  if (!facts.sponsorId) gaps.push('Assign an executive sponsor');
  if (!facts.baselineStart || !facts.baselineEnd)
    gaps.push('Set baseline start and end dates');
  if (!facts.hasPrimaryObjective)
    gaps.push('Link it to the objective it primarily delivers');
  if (facts.weightedMilestones === 0)
    gaps.push('Add at least one milestone with a weight');
  return gaps;
}
