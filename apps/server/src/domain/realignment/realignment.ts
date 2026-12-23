import type {
  RealignmentDecisionKind,
  RealignmentSignals,
} from '@sims/contracts';
import type { InitiativeStatus } from '../../generated/prisma/enums.js';

/**
 * Quarterly realignment review (slice 51f, ADR-061). Pure rules: which
 * initiatives a review covers, the order they are looked at in, and what each
 * decision does to an initiative when the review closes.
 */

/** Initiatives a review covers: those in delivery, running or paused. */
export const IN_REVIEW: readonly InitiativeStatus[] = ['ACTIVE', 'ON_HOLD'];

/** "Q1 2027 review", from the organisation's local date (calendar quarters). */
export function suggestedTitle(localDate: string): string {
  const [year, month] = localDate.split('-').map(Number) as [number, number];
  return `Q${Math.ceil(month / 3)} ${year} review`;
}

/**
 * How urgently an initiative needs looking at, lowest first: Red, then a
 * broken assumption or heading for Red, then other early warnings, then
 * Amber, then the rest; paused work after running work at the same level.
 */
export function attentionRank(
  status: InitiativeStatus,
  signals: RealignmentSignals,
): number {
  const kinds = signals.earlyWarnings.map((w) => w.kind);
  const level =
    signals.health === 'RED'
      ? 0
      : signals.brokenAssumptions.length > 0 || kinds.includes('HEADING_FOR_RED')
        ? 1
        : kinds.length > 0
          ? 2
          : signals.health === 'AMBER'
            ? 3
            : signals.health === 'UNKNOWN'
              ? 4
              : 5;
  return level * 2 + (status === 'ON_HOLD' ? 1 : 0);
}

/**
 * The status a decision moves an initiative to when the review closes, or
 * null when it stays as it is. Pause puts running work on hold; stop cancels;
 * continue or speed up resumes paused work.
 */
export function statusAfter(
  status: InitiativeStatus,
  decision: RealignmentDecisionKind,
): InitiativeStatus | null {
  if (decision === 'STOP') return 'CANCELLED';
  if (decision === 'PAUSE') return status === 'ACTIVE' ? 'ON_HOLD' : null;
  return status === 'ON_HOLD' ? 'ACTIVE' : null;
}

const DECISION_WORDS: Record<RealignmentDecisionKind, string> = {
  CONTINUE: 'to continue',
  SPEED_UP: 'to speed it up',
  PAUSE: 'to pause it',
  STOP: 'to stop it',
};

/**
 * The alert its owner and sponsor get, e.g. "Q1 2027 review decided to pause
 * it (funding moved to DIG-004); priority 2 → 3".
 */
export function decisionWords(input: {
  title: string;
  decision: RealignmentDecisionKind;
  reason: string | null;
  priorityBefore: number;
  priority: number;
}): string {
  const reason = input.reason ? ` (${input.reason})` : '';
  const priority =
    input.priority !== input.priorityBefore
      ? `; priority ${input.priorityBefore} → ${input.priority}`
      : '';
  return `${input.title} decided ${DECISION_WORDS[input.decision]}${reason}${priority}`;
}
