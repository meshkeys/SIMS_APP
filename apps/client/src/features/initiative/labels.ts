import type { InitiativeStatus } from '@sims/contracts';

export const STATUS_LABELS: Record<InitiativeStatus, string> = {
  DRAFT: 'Draft',
  // From before initiatives needed no approval (ADR-038).
  PROPOSED: 'Proposed',
  APPROVED: 'Ready to start',
  ACTIVE: 'Active',
  ON_HOLD: 'On hold',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
};

/** How each lifecycle move reads as an action, from the current status. */
export function moveLabel(
  from: InitiativeStatus,
  to: InitiativeStatus,
): string {
  switch (to) {
    case 'PROPOSED':
      return 'Submit for approval';
    case 'DRAFT':
      return 'Return for rework';
    case 'APPROVED':
      return 'Approve';
    case 'ACTIVE':
      return from === 'ON_HOLD' ? 'Resume' : 'Start delivery';
    case 'ON_HOLD':
      return 'Put on hold';
    case 'CLOSED':
      return 'Close';
    case 'CANCELLED':
      return 'Cancel initiative';
  }
}

export const INITIATIVE_TABS = {
  overview: 'Overview',
  milestones: 'Milestones & tasks',
  benefits: 'Benefits',
  risks: 'Risks & issues',
  assumptions: 'Assumptions',
  dependencies: 'Dependencies',
  changes: 'Change requests',
  conversation: 'Conversation',
} as const;
export type InitiativeTab = keyof typeof INITIATIVE_TABS;
