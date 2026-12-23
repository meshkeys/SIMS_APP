import {
  OVERSIGHT_ROLES,
  REALIGNMENT_READER_ROLES,
  REPORT_READER_ROLES,
  type Role,
} from '@sims/contracts';

/** The sidebar, grouped as in the wireframes. */
export interface NavItem {
  to: string;
  label: string;
  /** Shown only to people holding one of these roles. */
  roles?: readonly Role[];
}

export const NAV: { heading: string; items: NavItem[] }[] = [
  {
    heading: 'Command',
    items: [
      { to: '/', label: 'Dashboard' },
      { to: '/oversight', label: 'Oversight', roles: OVERSIGHT_ROLES },
      {
        to: '/realignment',
        label: 'Quarterly review',
        roles: REALIGNMENT_READER_ROLES,
      },
      { to: '/strategy', label: 'Strategy map' },
      { to: '/plan', label: 'Plan' },
      { to: '/initiatives', label: 'Initiatives' },
      { to: '/projects', label: 'Project Management Office' },
      { to: '/performance', label: 'Performance & benefits' },
      { to: '/indicators', label: 'Market indicators' },
      { to: '/risks', label: 'Risks & escalations' },
      { to: '/reports', label: 'Reports', roles: REPORT_READER_ROLES },
    ],
  },
  {
    heading: 'My work',
    items: [
      { to: '/my-work', label: 'My work' },
      { to: '/alerts', label: 'Alerts' },
      { to: '/my-updates', label: 'My updates' },
      { to: '/meetings', label: 'Meeting Management Office' },
      {
        to: '/reviews',
        label: 'Reviews',
        roles: ['STRATEGY_OFFICE', 'SYSTEM_ADMIN', 'EXECUTIVE_SPONSOR', 'CEO'],
      },
    ],
  },
  {
    heading: 'Settings',
    items: [
      {
        to: '/admin',
        label: 'Administration',
        // Internal audit sees the audit log only.
        roles: ['STRATEGY_OFFICE', 'SYSTEM_ADMIN', 'CEO', 'INTERNAL_AUDIT'],
      },
    ],
  },
];
