import {
  type GroupOverview,
  groupOverviewSchema,
  type SessionResponse,
} from '@sims/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json, SESSION } from '@/test/fake-api';

const id = (n: number) =>
  `0192a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, '0')}`;

const OVERVIEW: GroupOverview = {
  companies: [
    {
      id: SESSION.session.organisation.id,
      name: 'Meridian Financial Group',
      relation: 'PARENT',
      status: 'ACTIVE',
      currency: 'NGN',
      initiatives: {
        active: 3,
        onHold: 0,
        health: { GREEN: 2, AMBER: 1, RED: 0, UNKNOWN: 0 },
      },
      progress: { verified: 54.5, planned: 60 },
      risks: { open: 4, high: 1, issues: 2 },
      budget: { baseline: 250000000, spent: 90000000 },
      lastLockedPeriod: {
        name: 'November 2026',
        lockedAt: '2026-12-05T10:00:00.000Z',
      },
    },
    {
      id: id(500),
      name: 'Meridian Microfinance Bank',
      relation: 'SUBSIDIARY',
      status: 'ACTIVE',
      currency: 'GHS',
      initiatives: {
        active: 2,
        onHold: 1,
        health: { GREEN: 0, AMBER: 0, RED: 1, UNKNOWN: 1 },
      },
      progress: { verified: 20, planned: 45 },
      risks: { open: 0, high: 0, issues: 0 },
      budget: { baseline: 1200000, spent: 300000 },
      lastLockedPeriod: null,
    },
    {
      id: id(501),
      name: 'Meridian Insurance',
      relation: 'SUBSIDIARY',
      status: 'ONBOARDING',
      currency: 'NGN',
      initiatives: {
        active: 0,
        onHold: 0,
        health: { GREEN: 0, AMBER: 0, RED: 0, UNKNOWN: 0 },
      },
      progress: { verified: null, planned: null },
      risks: { open: 0, high: 0, issues: 0 },
      budget: { baseline: null, spent: null },
      lastLockedPeriod: null,
    },
  ],
};

const OVERSEER: SessionResponse = {
  ...SESSION,
  session: {
    ...SESSION.session,
    membership: { ...SESSION.session.membership, groupOverview: true },
    organisations: [
      {
        id: SESSION.session.organisation.id,
        name: 'Meridian Financial Group',
        slug: 'meridian',
        roles: SESSION.session.membership.roles,
        groupView: false,
      },
      {
        id: id(500),
        name: 'Meridian Microfinance Bank',
        slug: 'meridian-mfb',
        roles: [],
        groupView: true,
      },
    ],
  },
};

function renderPage(session = OVERSEER) {
  setSession(null);
  window.history.replaceState(null, '', '/group');
  const switched: unknown[] = [];
  const api = fakeApi({
    signedIn: true,
    session,
    routes: {
      'GET /api/v1/group/overview': () => json(200, OVERVIEW),
      'POST /api/v1/auth/switch-organisation': (init) => {
        switched.push(JSON.parse(String(init.body)));
        return json(200, session);
      },
    },
  });
  return { ...api, switched, ...render(<App />), user: userEvent.setup() };
}

describe('Group of companies', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(groupOverviewSchema.safeParse(OVERVIEW).success).toBe(true);
  });

  it('shows every company side by side and opens a subsidiary', async () => {
    const { user, container, switched } = renderPage();
    expect(
      await screen.findByRole('heading', { name: 'How the group is doing' }),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Group of companies' }),
    ).toHaveAttribute('aria-current', 'page');

    const table = await screen.findByRole('table');
    const parent = within(table)
      .getByRole('rowheader', { name: /Meridian Financial Group/ })
      .closest('tr')!;
    expect(within(parent).getByText('Holding company')).toBeVisible();
    expect(within(parent).getByText('3 initiatives')).toBeVisible();
    expect(within(parent).getByText('2 on track, 1 at risk')).toBeVisible();
    expect(within(parent).getByText('1 high or critical')).toBeVisible();
    expect(within(parent).getByText('November 2026')).toBeVisible();
    expect(
      within(parent).queryByRole('button', { name: /Open/ }),
    ).not.toBeInTheDocument();

    const mfb = within(table)
      .getByRole('rowheader', { name: /Meridian Microfinance Bank/ })
      .closest('tr')!;
    expect(within(mfb).getByText('GH₵1.2m')).toBeVisible();
    expect(within(mfb).getByText('1 on hold')).toBeVisible();
    expect(within(mfb).getByText('1 delayed, 1 unknown')).toBeVisible();

    const insurance = within(table)
      .getByRole('rowheader', { name: /Meridian Insurance/ })
      .closest('tr')!;
    expect(within(insurance).getByText('Being set up')).toBeVisible();
    expect(
      within(insurance).queryByRole('button', { name: /Open/ }),
    ).not.toBeInTheDocument();

    expect(await axeViolations(container)).toEqual([]);

    await user.click(
      screen.getByRole('button', { name: 'Open Meridian Microfinance Bank' }),
    );
    expect(switched).toEqual([{ organisationId: id(500) }]);
  });

  it('keeps the page out of the menu for people who do not oversee a group', async () => {
    setSession(null);
    window.history.replaceState(null, '', '/');
    fakeApi({ signedIn: true });
    render(<App />);
    expect(
      await screen.findByRole('link', { name: 'Strategy map' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('link', { name: 'Group of companies' }),
    ).not.toBeInTheDocument();
  });
});
