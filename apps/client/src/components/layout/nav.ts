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
  /** Other pages that belong to this entry, shown as tabs (ADR-062). */
  also?: readonly string[];
  /** Only for those who oversee a group from its holding company (slice 56d). */
  groupOverview?: boolean;
}

/** Who reviews monthly updates, or reads and comments on them (the Board). */
export const UPDATE_REVIEWER_ROLES: readonly Role[] = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
  'EXECUTIVE_SPONSOR',
  'CEO',
  'BOARD',
];

/** One tab of a section. */
export interface SectionTab {
  to: string;
  label: string;
  roles?: readonly Role[];
}

/**
 * Pages that answer the same question share one sidebar entry and a row of
 * tabs (ADR-062). Each page keeps its own address, so links in emails and
 * alerts still open the right one.
 */
export const SECTIONS: { label: string; tabs: SectionTab[] }[] = [
  {
    label: 'Command Centre',
    tabs: [
      { to: '/', label: 'Overview' },
      { to: '/oversight', label: 'Oversight', roles: OVERSIGHT_ROLES },
      {
        to: '/realignment',
        label: 'Quarterly review',
        roles: REALIGNMENT_READER_ROLES,
      },
      { to: '/questions', label: 'Board questions' },
    ],
  },
  {
    label: 'Monthly updates',
    tabs: [
      { to: '/my-updates', label: 'My updates' },
      { to: '/reviews', label: 'To review', roles: UPDATE_REVIEWER_ROLES },
    ],
  },
];

/** Whether `pathname` is the page `to` or one of its sub-pages. */
export function onPage(pathname: string, to: string): boolean {
  if (to === '/') return pathname === '/';
  return pathname === to || pathname.startsWith(`${to}/`);
}

/** The section `pathname` belongs to, if any. */
export function sectionOf(pathname: string) {
  return SECTIONS.find((s) => s.tabs.some((t) => onPage(pathname, t.to)));
}

export const NAV: { heading: string; items: NavItem[] }[] = [
  {
    heading: 'Command',
    items: [
      {
        to: '/',
        label: 'Command Centre',
        also: ['/oversight', '/realignment', '/questions'],
      },
      { to: '/group', label: 'Group of companies', groupOverview: true },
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
      { to: '/my-updates', label: 'Monthly updates', also: ['/reviews'] },
      { to: '/meetings', label: 'Meeting Management Office' },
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
