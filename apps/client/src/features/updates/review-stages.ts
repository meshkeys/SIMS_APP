import type { UpdateListItem } from '@sims/contracts';

type Row = Pick<UpdateListItem, 'status' | 'awaitingLineManager'>;

/**
 * The review queue's tabs, in the order an update passes them, and which
 * updates each shows. "With line manager" appears only when the cycle has
 * that step (slice 56e2); "All" is every submitted update.
 */
export const REVIEW_STAGES = {
  'with-line-manager': {
    label: 'With line manager',
    shows: (u: Row) => u.status === 'SUBMITTED' && u.awaitingLineManager,
  },
  'to-verify': {
    label: 'To verify',
    shows: (u: Row) => u.status === 'SUBMITTED' && !u.awaitingLineManager,
  },
  'with-sponsor': {
    label: 'Waiting for sponsor',
    shows: (u: Row) => u.status === 'REVIEWED',
  },
  challenged: {
    label: 'Challenged',
    shows: (u: Row) => u.status === 'CHALLENGED',
  },
  approved: { label: 'Approved', shows: (u: Row) => u.status === 'APPROVED' },
  all: { label: 'All', shows: (u: Row) => u.status !== 'DRAFT' },
} as const;
export type ReviewStage = keyof typeof REVIEW_STAGES;
export const REVIEW_STAGE_KEYS = Object.keys(REVIEW_STAGES) as ReviewStage[];
