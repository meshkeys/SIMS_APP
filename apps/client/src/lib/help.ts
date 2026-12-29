import { useRouterState } from '@tanstack/react-router';

/**
 * Which part of the User Guide explains each page. The guide is built from
 * docs/user-guide/ into /guide/index.html with the web app (see
 * scripts/build-user-guide.mjs --web); its fixed anchors are written
 * "## Heading {#id}" there. help.test.ts checks every id below exists.
 */
export const GUIDE_PATH = '/guide/index.html';

/** Longest prefix first: the first match wins. `$id` is any one segment. */
export const HELP_SECTIONS: readonly (readonly [
  pattern: string,
  id: string,
])[] = [
  ['/initiatives/new', 'add-initiative'],
  ['/initiatives/$id', 'initiative-page'],
  ['/initiatives', 'initiative-register'],
  ['/indicators/bulk', 'market-indicators'],
  ['/indicators/$id', 'indicator-page'],
  ['/indicators', 'market-indicators'],
  ['/projects/$id', 'project-page'],
  ['/projects', 'projects'],
  ['/meetings/bulk', 'meetings'],
  ['/meetings/$id', 'meeting-page'],
  ['/meetings', 'meetings'],
  ['/plan/bulk', 'plan-bulk'],
  ['/plan', 'plan'],
  ['/strategy', 'strategy-map'],
  ['/oversight', 'oversight'],
  ['/realignment', 'quarterly-review'],
  ['/questions', 'board-questions'],
  ['/group', 'group-overview'],
  ['/my-updates', 'my-update'],
  ['/reviews', 'review-updates'],
  ['/performance', 'performance'],
  ['/risks', 'risks'],
  ['/reports', 'reports'],
  ['/my-work', 'my-work'],
  ['/alerts', 'alerts'],
  ['/admin', 'administration'],
  ['/login', 'signing-in'],
  ['/forgot-password', 'signing-in'],
  ['/reset-password', 'signing-in'],
  ['/accept-invitation', 'getting-started'],
  ['/verify-email', 'getting-started'],
  ['/signup', 'getting-started'],
  ['/setup', 'getting-started'],
  ['/', 'command-centre'],
];

/** Administration sections with their own part of the guide. */
export const ADMIN_SECTIONS: Record<string, string> = {
  cycle: 'reporting-cycles',
  rights: 'decision-rights',
  oversight: 'board-oversight-rules',
  people: 'users-and-roles',
  reminders: 'reminder-emails',
  group: 'group-of-companies',
  licence: 'licence',
};

function matches(pattern: string, pathname: string): boolean {
  if (pattern === '/') return pathname === '/';
  const want = pattern.split('/');
  const have = pathname.replace(/\/+$/, '').split('/');
  // A prefix match: /projects/abc/bulk is still about the project.
  if (have.length < want.length) return false;
  return want.every((part, i) => part === '$id' || part === have[i]);
}

/** The guide section for a page, or undefined for the guide's start. */
export function helpSection(
  pathname: string,
  section?: string,
): string | undefined {
  if (pathname.startsWith('/admin') && section && ADMIN_SECTIONS[section]) {
    return ADMIN_SECTIONS[section];
  }
  return HELP_SECTIONS.find(([pattern]) => matches(pattern, pathname))?.[1];
}

/** The address of the guide, opened at the part about this page. */
export function helpHref(pathname: string, section?: string): string {
  const id = helpSection(pathname, section);
  return id ? `${GUIDE_PATH}#${id}` : GUIDE_PATH;
}

/** The guide's address for the page you are on (and its admin section). */
export function useHelpHref(): string {
  const location = useRouterState({ select: (s) => s.location });
  const search = location.search as Record<string, unknown> | undefined;
  const section =
    typeof search?.section === 'string' ? search.section : undefined;
  return helpHref(location.pathname, section);
}
