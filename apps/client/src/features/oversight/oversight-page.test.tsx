import {
  type DeliveryOversight,
  deliveryOversightSchema,
  OVERSIGHT_CHECKS,
  type Oversight,
  type OversightCheckKey,
  type OversightItem,
  oversightSchema,
} from '@sims/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json, SESSION } from '@/test/fake-api';

const id = (n: number) =>
  `0192a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, '0')}`;

const task = (n: number, days: number): OversightItem => ({
  kind: 'TASK',
  id: id(100 + n),
  elementId: null,
  initiativeId: id(10),
  code: 'DIG-002',
  title: `Task ${n}`,
  context: 'Mobile Banking 2.0',
  pillar: { code: 'P2', title: 'Digital Transformation' },
  responsible: { name: 'Hassan Danjuma', invited: false },
  detail: `${days} days overdue`,
  dueDate: '2026-10-01',
});

const found: Partial<Record<OversightCheckKey, OversightItem[]>> = {
  OBJECTIVE_NO_INITIATIVES: [
    {
      kind: 'OBJECTIVE',
      id: id(20),
      elementId: id(20),
      initiativeId: null,
      code: 'O1.2',
      title: 'Win SME customers',
      context: null,
      pillar: { code: 'P1', title: 'Revenue Diversification' },
      responsible: null,
      detail: null,
      dueDate: null,
    },
  ],
  WAITING_FOR_INVITEE: [
    {
      ...task(9, 0),
      title: 'Map the journey',
      responsible: { name: 'Ngozi Eze', invited: true },
      detail: 'Task · invitation expired',
      dueDate: null,
    },
  ],
  TASK_OVERDUE: [7, 6, 5, 4, 3, 2, 1].map((n) => task(n, n * 3)),
  INITIATIVE_SLIPPING: [
    {
      kind: 'INITIATIVE',
      id: id(11),
      elementId: null,
      initiativeId: id(11),
      code: 'DIG-003',
      title: 'Cloud Migration Wave 2',
      context: null,
      pillar: { code: 'P2', title: 'Digital Transformation' },
      responsible: { name: 'Kunle Adeyemi', invited: false },
      detail:
        'Falling further behind plan by about 10.1 pp a month: at this pace it turns Red around 21 Nov 2026 · 1 more sign',
      dueDate: '2026-11-21',
    },
  ],
};

const OVERSIGHT: Oversight = {
  plan: { id: id(1), name: 'FY2024–2026 Strategic Plan' },
  asAt: '2026-10-16T09:00:00.000Z',
  pillars: [
    { id: id(2), code: 'P1', title: 'Revenue Diversification' },
    { id: id(3), code: 'P2', title: 'Digital Transformation' },
  ],
  scope: null,
  counts: { MISSING: 2, OVERDUE: 7, OFF_TRACK: 1 },
  checks: (Object.keys(OVERSIGHT_CHECKS) as OversightCheckKey[]).map((key) => ({
    key,
    group: OVERSIGHT_CHECKS[key],
    total: found[key]?.length ?? 0,
    items: found[key] ?? [],
  })),
  people: [
    {
      name: 'Hassan Danjuma',
      invited: false,
      missing: 0,
      overdue: 7,
      offTrack: 0,
    },
    { name: 'Ngozi Eze', invited: true, missing: 1, overdue: 0, offTrack: 0 },
  ],
};

const DELIVERY: DeliveryOversight = {
  asAt: '2026-12-22T09:00:00.000Z',
  counts: { running: 2, offTrack: 1, overdueProjectWork: 1, overdueActions: 1 },
  projects: [
    {
      id: id(50),
      code: 'PRJ-001',
      name: 'Lagos microfinance launch',
      status: 'ACTIVE',
      health: 'RED',
      progress: 25,
      owner: {
        name: 'Hassan Danjuma',
        jobTitle: 'Head, Digital',
        invited: false,
      },
      endDate: '2026-12-01',
      pastEnd: true,
      openTasks: 3,
      overdueTasks: 0,
      overdueMilestones: 1,
      blockedTasks: 0,
      partsWithoutLead: 1,
    },
  ],
  departments: [
    {
      id: id(60),
      name: 'Finance',
      parts: 1,
      partsWithoutLead: 0,
      openTasks: 2,
      overdueTasks: 0,
      overdueMilestones: 1,
      openActions: 0,
      overdueActions: 0,
    },
    {
      id: null,
      name: 'No department',
      parts: 0,
      partsWithoutLead: 0,
      openTasks: 0,
      overdueTasks: 0,
      overdueMilestones: 0,
      openActions: 1,
      overdueActions: 1,
    },
  ],
  overdue: {
    total: 2,
    items: [
      {
        kind: 'PROJECT_MILESTONE',
        id: id(70),
        title: 'Open the bank accounts',
        from: {
          kind: 'PROJECT',
          id: id(50),
          label: 'PRJ-001 · Lagos microfinance launch',
        },
        holder: { name: 'Ada Obi', jobTitle: 'Head, Finance', invited: false },
        department: 'Finance',
        dueDate: '2026-12-12',
        detail: '10 days overdue',
        dueDateMoves: 2,
        escalated: 'OFFICE',
      },
      {
        kind: 'MEETING_ACTION',
        id: id(71),
        title: 'Get three venue quotes',
        from: {
          kind: 'MEETING',
          id: id(80),
          label: 'Year-end party committee',
        },
        holder: null,
        department: null,
        dueDate: '2026-12-18',
        detail: '4 days overdue',
        dueDateMoves: 0,
        escalated: 'NONE',
      },
    ],
  },
  people: [
    {
      name: 'Ada Obi',
      jobTitle: 'Head, Finance',
      invited: false,
      overdue: 1,
      open: 2,
    },
  ],
  meetings: { upcoming: 3, withoutMinutes: 2, confidentialOverdue: 1 },
};

function renderOversight(
  roles = SESSION.session.membership.roles,
  path = '/oversight',
) {
  setSession(null);
  window.history.replaceState(null, '', path);
  const api = fakeApi({
    signedIn: true,
    session: {
      ...SESSION,
      session: {
        ...SESSION.session,
        membership: { ...SESSION.session.membership, roles },
      },
    },
    routes: {
      'GET /api/v1/oversight': () => json(200, OVERSIGHT),
      'GET /api/v1/oversight/delivery': () => json(200, DELIVERY),
    },
  });
  return { ...api, ...render(<App />), user: userEvent.setup() };
}

describe('Oversight', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(oversightSchema.safeParse(OVERSIGHT).success).toBe(true);
    expect(deliveryOversightSchema.safeParse(DELIVERY).success).toBe(true);
  });

  it('switches to projects and meetings, with the view by department', async () => {
    const { user, container } = renderOversight();
    const views = await screen.findByRole('navigation', {
      name: 'What to oversee',
    });
    await user.click(
      within(views).getByRole('link', { name: 'Projects and meetings' }),
    );
    const projects = await screen.findByRole('region', { name: 'Projects' });
    expect(
      within(projects).getByRole('link', {
        name: /PRJ-001\s*Lagos microfinance launch/,
      }),
    ).toHaveAttribute('href', `/projects/${id(50)}`);
    expect(within(projects).getByText('Past end')).toBeVisible();
    expect(within(projects).getByText(/1 part with no lead/)).toBeVisible();

    const departments = screen.getByRole('region', { name: 'By department' });
    expect(
      within(departments).getByRole('rowheader', { name: 'No department' }),
    ).toBeVisible();

    const overdue = screen.getByRole('region', { name: 'Overdue · 2' });
    expect(
      within(overdue).getByRole('link', { name: 'Get three venue quotes' }),
    ).toHaveAttribute('href', `/meetings/${id(80)}`);
    expect(within(overdue).getByText('Ada Obi, Head, Finance')).toBeVisible();
    expect(within(overdue).getByText('Nobody yet')).toBeVisible();
    expect(
      within(overdue).getByText('Passed to the Strategy Office'),
    ).toBeVisible();
    expect(within(overdue).getByText(/date moved 2 times/)).toBeVisible();

    const meetings = screen.getByRole('region', { name: 'Meetings' });
    expect(
      within(meetings).getByText(
        /1 action item overdue in confidential meetings/,
      ),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(views).getByRole('link', { name: 'The plan' }));
    expect(
      await screen.findByRole('region', { name: 'Who to follow up with' }),
    ).toBeVisible();
  });

  it('shows the totals, who to follow up with, and each check found', async () => {
    const { user, container, calls } = renderOversight();
    const totals = await screen.findByRole('region', { name: 'Totals' });
    expect(
      within(totals).getByRole('link', { name: /Overdue\s*7/ }),
    ).toBeVisible();

    const people = screen.getByRole('region', {
      name: 'Who to follow up with',
    });
    expect(
      within(people).getByRole('rowheader', { name: 'Ngozi Eze (invited)' }),
    ).toBeVisible();

    const overdue = screen.getByRole('region', { name: 'Tasks overdue · 7' });
    expect(within(overdue).getAllByRole('listitem')).toHaveLength(5);
    expect(
      within(overdue).getByRole('link', { name: /DIG-002\s*Task 7/ }),
    ).toHaveAttribute('href', `/initiatives/${id(10)}`);
    expect(
      within(overdue).getAllByText(
        'Task of Mobile Banking 2.0 — P2 · Digital Transformation',
      )[0],
    ).toBeVisible();
    await user.click(
      within(overdue).getByRole('button', { name: 'Show all 7' }),
    );
    expect(within(overdue).getAllByRole('listitem')).toHaveLength(7);

    const objective = screen.getByRole('region', {
      name: 'Objectives with no initiatives · 1',
    });
    expect(
      within(objective).getByRole('link', {
        name: /O1\.2\s*Win SME customers/,
      }),
    ).toHaveAttribute('href', `/strategy?element=${id(20)}`);
    expect(within(objective).getByText('Strategy Office')).toBeVisible();
    expect(screen.getByText('Task · invitation expired')).toBeVisible();
    expect(screen.getByText(/^Nothing else: initiatives delayed/)).toBeVisible();
    const slipping = screen.getByRole('region', {
      name: 'Initiatives slipping · 1',
    });
    expect(
      within(slipping).getByRole('link', { name: /DIG-003\s*Cloud Migration Wave 2/ }),
    ).toHaveAttribute('href', `/initiatives/${id(11)}`);
    expect(
      within(slipping).getByText(/turns Red around 21 Nov 2026 · 1 more sign/),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    await user.selectOptions(
      screen.getByLabelText('Show'),
      'P2 · Digital Transformation',
    );
    expect(calls).toContain(`GET /api/v1/oversight?pillarId=${id(3)}`);
  });

  it('is not for heads of unit', async () => {
    renderOversight(['EXECUTIVE_SPONSOR']);
    expect(
      await screen.findByText('For the Strategy Office, MD and Board'),
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Oversight' })).toBeNull();
  });
});
