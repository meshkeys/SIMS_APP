import {
  type InitiativeStatus,
  REALIGNMENT_DECISION_LABELS,
  type RealignmentDecisionKind,
  type RealignmentReview,
} from '@sims/contracts';
import { plural } from '@/lib/format';
import type { Tone } from '@/lib/health';

export const DECISION_TONES: Record<RealignmentDecisionKind, Tone> = {
  CONTINUE: 'success',
  SPEED_UP: 'info',
  PAUSE: 'warning',
  STOP: 'danger',
};

/** What each choice does when the review closes, for an initiative in this status. */
export function decisionEffect(
  decision: RealignmentDecisionKind,
  status: InitiativeStatus,
): string {
  const paused = status === 'ON_HOLD';
  switch (decision) {
    case 'CONTINUE':
      return paused ? 'Resumes delivery as planned.' : 'Carries on as planned.';
    case 'SPEED_UP':
      return paused
        ? 'Resumes delivery, with the owner asked to go faster.'
        : 'Carries on, with the owner asked to go faster.';
    case 'PAUSE':
      return paused ? 'Stays on hold.' : 'Goes on hold: delivery and reporting pause.';
    case 'STOP':
      return 'Is cancelled. Its history is kept.';
  }
}

/** "3 paused, 1 stopped, 2 resumed, 4 new priorities" for the closing dialog. */
export function closingSummary(review: RealignmentReview): string {
  let paused = 0;
  let stopped = 0;
  let resumed = 0;
  let priorities = 0;
  for (const row of review.rows) {
    const d = row.decision;
    if (!d) continue;
    const onHold = row.initiative.status === 'ON_HOLD';
    if (d.decision === 'STOP') stopped++;
    else if (d.decision === 'PAUSE' && !onHold) paused++;
    else if (d.decision !== 'PAUSE' && onHold) resumed++;
    if (d.priority !== row.initiative.priority) priorities++;
  }
  const parts = [
    paused && `${paused} paused`,
    stopped && `${stopped} stopped`,
    resumed && `${resumed} resumed`,
    priorities && plural(priorities, 'new priority', 'new priorities'),
  ].filter(Boolean);
  return parts.length
    ? `${parts.join(', ')}.`
    : 'No initiative changes: all continue at their current priority.';
}

/** "12 of 27 decided · 2 pause · 1 stop". */
export function countsLine(counts: RealignmentReview['counts']): string {
  const kinds = (['SPEED_UP', 'PAUSE', 'STOP'] as const)
    .filter((k) => counts[k] > 0)
    .map((k) => `${counts[k]} ${REALIGNMENT_DECISION_LABELS[k].toLowerCase()}`);
  return [`${counts.decided} of ${counts.initiatives} decided`, ...kinds].join(
    ' · ',
  );
}
