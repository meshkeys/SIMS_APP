import { type PackSection, REALIGNMENT_DECISION_LABELS } from '@sims/contracts';
import { longDate } from './formatting.js';

type ReviewSection = Extract<PackSection, { key: 'quarterly_review' }>;
type Review = ReviewSection['reviews'][number];
type Change = ReviewSection['changes'][number];

export const NO_REVIEW = 'No quarterly review was closed in this period.';
export const NO_CHANGES = 'Every initiative continues at the same priority.';

/** "Q4 2026 review, closed 20 Dec 2026 by Amara Bello: 20 continue, 2 speed up, 1 pause, 1 stop." */
export function reviewLine(review: Review): string {
  const { counts } = review;
  return `${review.title}, closed ${longDate(`${review.closedOn}T00:00:00Z`)}${
    review.closedBy ? ` by ${review.closedBy}` : ''
  }: ${counts.continue} continue, ${counts.speedUp} speed up, ${counts.pause} pause, ${counts.stop} stop.`;
}

/** "2 decisions on sensitive initiatives are not named for this audience." */
export function sensitiveLine(count: number): string | null {
  if (count === 0) return null;
  return `${count} ${count === 1 ? 'decision' : 'decisions'} on sensitive initiatives ${
    count === 1 ? 'is' : 'are'
  } not named for this audience.`;
}

/** The review column only when more than one review closed. */
export function changeHeadings(section: ReviewSection): string[] {
  return [
    ...(section.reviews.length > 1 ? ['Review'] : []),
    'Initiative',
    'Decision',
    'Priority',
    'Reason',
  ];
}

/** "2 → 1", or "1" when it did not move. */
export const priorityText = (change: Change) =>
  change.priorityBefore !== null && change.priorityBefore !== change.priority
    ? `${change.priorityBefore} → ${change.priority}`
    : String(change.priority);

export function changeRows(
  section: ReviewSection,
  rows: readonly Change[],
): string[][] {
  return rows.map((c) => [
    ...(section.reviews.length > 1 ? [c.review] : []),
    `${c.code} ${c.title}`,
    REALIGNMENT_DECISION_LABELS[c.decision],
    priorityText(c),
    c.reason ?? '—',
  ]);
}
