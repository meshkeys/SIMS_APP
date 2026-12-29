import {
  type ProjectBudget,
  projectBudgetSchema,
  type ProjectDetail,
  projectDetailSchema,
  type ProjectList,
  projectListSchema,
} from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json } from '@/test/fake-api';

const id = (n: number) =>
  `0192a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, '0')}`;
const person = (n: number, name: string) => ({
  membershipId: id(n),
  name,
  jobTitle: null,
});
const counts = { total: 2, done: 1, overdue: 1, blocked: 0 };

const DETAIL: ProjectDetail = {
  id: id(1),
  code: 'PRJ-001',
  name: 'Lagos microfinance launch',
  status: 'ACTIVE',
  health: 'RED',
  progress: 50,
  owner: person(2, 'Hassan Musa'),
  ownerInvitee: null,
  sponsor: null,
  approver: person(4, 'Tunde Bakare'),
  startDate: '2027-01-01',
  endDate: '2027-12-31',
  tasks: counts,
  nextMilestone: { title: 'Open the bank accounts', dueDate: '2027-03-01' },
  finance: {
    budgeted: 50_000_000,
    spent: 10_000_000,
    committed: 14_000_000,
    overBudget: false,
  },
  resourcesWaiting: 1,
  description: 'Stand up the new microfinance business.',
  createdBy: person(5, 'Amara Bello'),
  createdAt: '2027-01-02T09:00:00.000Z',
  workstreams: [
    {
      id: id(10),
      name: 'Finance',
      department: { id: id(11), name: 'Finance' },
      lead: person(3, 'Funmi Adeyemi'),
      progress: 50,
      counts,
      can: { edit: true, manageTasks: true },
      tasks: [
        {
          id: id(20),
          title: 'Open the bank accounts',
          notes: null,
          assignee: person(4, 'Kemi Ade'),
          invitee: null,
          startDate: null,
          dueDate: '2027-03-01',
          firstDueDate: null,
          dueDateMoves: 0,
          isMilestone: true,
          status: 'TODO',
          completedAt: null,
          overdue: true,
          response: null,
          can: { edit: true, status: true },
        },
        {
          id: id(21),
          title: 'Set up payroll',
          notes: null,
          assignee: null,
          invitee: {
            invitationId: id(30),
            name: 'Ngozi Eze',
            email: 'ngozi@example.com',
            expired: false,
          },
          startDate: null,
          dueDate: null,
          firstDueDate: null,
          dueDateMoves: 0,
          isMilestone: false,
          status: 'DONE',
          completedAt: '2027-02-01T09:00:00.000Z',
          overdue: false,
          response: null,
          can: { edit: true, status: true },
        },
      ],
    },
  ],
  can: { edit: true, assign: true, plan: true, remove: true },
};

const {
  workstreams: _w,
  description: _d,
  createdAt: _c,
  createdBy: _by,
  can: _can,
  ...summary
} = DETAIL;
const LIST: ProjectList = {
  items: [{ ...summary, workstreams: 1 }],
  can: { create: true },
};

const BUDGET: ProjectBudget = {
  project: { id: id(1), code: 'PRJ-001', name: DETAIL.name, status: 'ACTIVE' },
  currency: 'NGN',
  totals: {
    budgeted: 50_000_000,
    spent: 10_000_000,
    committed: 14_000_000,
    remaining: 26_000_000,
    awaitingDecision: 8_000_000,
    overBudget: false,
  },
  lines: [
    {
      id: id(40),
      category: 'Technology',
      description: 'Core banking and laptops',
      budgeted: 50_000_000,
      spent: 10_000_000,
      committed: 14_000_000,
      remaining: 26_000_000,
      overBudget: false,
      resources: 2,
    },
  ],
  resources: [
    {
      id: id(50),
      name: 'Laptops',
      type: 'EQUIPMENT',
      quantity: 10,
      estimatedCost: 8_000_000,
      neededBy: '2027-03-01',
      justification: 'For the tellers.',
      status: 'REQUESTED',
      workstream: { id: id(10), name: 'Finance' },
      budgetLine: { id: id(40), category: 'Technology' },
      requestedBy: person(3, 'Funmi Adeyemi'),
      requestedAt: '2027-02-01T09:00:00.000Z',
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      securedAt: null,
      late: true,
      decider: {
        level: 'APPROVER',
        label: 'Tunde Bakare (ED, Business)',
        reason:
          'It costs ₦8m (8% of the project’s budget), within the approver’s limit of 10%',
      },
      can: { edit: true, remove: true, decide: true, secure: false },
    },
  ],
  workstreams: [{ id: id(10), name: 'Finance' }],
  can: { editBudget: true, request: true, decide: true },
};

function renderAt(
  path: string,
  detail: ProjectDetail = DETAIL,
  budget: ProjectBudget = BUDGET,
) {
  setSession(null);
  window.history.replaceState(null, '', path);
  const sent: { path: string; body: unknown }[] = [];
  const memberQueries: URLSearchParams[] = [];
  const record = (path: string) => (init: RequestInit) => {
    sent.push({ path, body: JSON.parse(String(init.body)) });
    if (path.startsWith('POST decision')) return json(200, budget);
    return json(path.startsWith('POST /projects') ? 201 : 200, detail);
  };
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/projects': () => json(200, LIST),
      [`GET /api/v1/projects/${id(1)}`]: () => json(200, detail),
      [`GET /api/v1/projects/${id(1)}/budget`]: () => json(200, budget),
      [`POST /api/v1/project-resources/${id(50)}/decision`]:
        record('POST decision'),
      'POST /api/v1/projects': record('POST /projects'),
      [`PATCH /api/v1/project-tasks/${id(20)}`]: record('PATCH task'),
      [`PATCH /api/v1/projects/${id(1)}`]: record('PATCH project'),
      'GET /api/v1/departments': () =>
        json(200, [
          {
            id: id(70),
            name: 'Finance',
            code: null,
            parentId: null,
            memberCount: 2,
          },
        ]),
      'GET /api/v1/members': (_init, url) => {
        memberQueries.push(url.searchParams);
        return json(200, {
          items: [
            {
              membershipId: id(4),
              name: 'Tunde Bakare',
              email: 'tunde@example.com',
              jobTitle: 'ED, Business',
              department: { id: id(70), name: 'Finance' },
              roles: ['EXECUTIVE_SPONSOR'],
            },
          ],
          total: 1,
          page: 1,
          pageSize: 8,
        });
      },
    },
  });
  return {
    ...api,
    sent,
    memberQueries,
    ...render(<App />),
    user: userEvent.setup(),
  };
}

describe('Projects', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(projectDetailSchema.safeParse(DETAIL).success).toBe(true);
    expect(projectListSchema.safeParse(LIST).success).toBe(true);
    expect(projectBudgetSchema.safeParse(BUDGET).success).toBe(true);
  });

  it('lists projects with health and progress, and creates one', async () => {
    const { user, sent, container } = renderAt('/projects');
    const card = await screen.findByRole('link', {
      name: /Lagos microfinance launch/,
    });
    expect(card).toHaveAttribute('href', `/projects/${id(1)}`);
    expect(within(card).getByText('Delayed')).toBeVisible();
    expect(within(card).getByText(/1 of 2 done/)).toBeVisible();
    expect(within(card).getByText('48% used')).toBeVisible();
    expect(within(card).getByText('1 waiting for approval')).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'New project' }));
    const dialog = await screen.findByRole('dialog', { name: 'New project' });
    await user.type(within(dialog).getByLabelText(/Name/), 'Head office move');
    await user.click(
      within(dialog).getByRole('button', { name: 'Create project' }),
    );
    await waitFor(() =>
      expect(sent[0]).toEqual({
        path: 'POST /projects',
        body: expect.objectContaining({ name: 'Head office move' }),
      }),
    );
  });

  it('shows workstreams with leads and tasks, and lets status be changed', async () => {
    const { user, sent, container } = renderAt(`/projects/${id(1)}`);
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Lagos microfinance launch',
      }),
    ).toBeVisible();
    const finance = screen.getByRole('region', { name: 'Finance' });
    expect(within(finance).getByText(/Led by Funmi Adeyemi/)).toBeVisible();
    expect(within(finance).getByText(/due 1 Mar 2027 · overdue/)).toBeVisible();
    expect(within(finance).getByLabelText('Key milestone')).toBeVisible();
    expect(within(finance).getByText(/Ngozi Eze \(invited\)/)).toBeVisible();
    expect(screen.getByRole('link', { name: /Bulk upload/ })).toHaveAttribute(
      'href',
      `/projects/${id(1)}/bulk`,
    );
    expect(await axeViolations(container)).toEqual([]);

    await user.selectOptions(
      within(finance).getByRole('combobox', {
        name: 'Status of Open the bank accounts',
      }),
      'Done',
    );
    await waitFor(() =>
      expect(sent).toEqual([{ path: 'PATCH task', body: { status: 'DONE' } }]),
    );
  });

  it('hides planning for people who only hold a task', async () => {
    const readOnly: ProjectDetail = {
      ...DETAIL,
      can: { edit: false, assign: false, plan: false, remove: false },
      workstreams: DETAIL.workstreams.map((w) => ({
        ...w,
        can: { edit: false, manageTasks: false },
        tasks: w.tasks.map((t) => ({
          ...t,
          can: { edit: false, status: false },
        })),
      })),
    };
    renderAt(`/projects/${id(1)}`, readOnly, {
      ...BUDGET,
      resources: BUDGET.resources.map((r) => ({
        ...r,
        can: { edit: false, remove: false, decide: false, secure: false },
      })),
      workstreams: [],
      can: { editBudget: false, request: false, decide: false },
    });
    await screen.findByRole('heading', { level: 1 });
    await screen.findByText('Laptops');
    expect(screen.queryByRole('button', { name: /budget line/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Request/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Decide' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Bulk upload/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add workstream' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add task' })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('shows the budget and resources, who each request goes to, and lets its decider decide', async () => {
    const { user, sent, container } = renderAt(`/projects/${id(1)}`);
    const section = await screen.findByRole('region', {
      name: 'Budget & resources',
    });
    expect(await within(section).findByText('Technology')).toBeVisible();
    expect(within(section).getAllByText(/^₦26m$/i).length).toBeGreaterThan(0);
    expect(within(section).getByText('Laptops')).toBeVisible();
    expect(
      within(section).getByText(/Needed by 1 Mar 2027 · late/),
    ).toBeVisible();
    expect(
      within(section).getByText('Waiting for approval', { selector: 'span' }),
    ).toBeVisible();
    expect(
      within(section).getByText('Goes to Tunde Bakare (ED, Business)'),
    ).toBeVisible();
    expect(
      within(section).getByText(/within the approver’s limit of 10%/),
    ).toBeVisible();
    expect(
      within(section).getByRole('link', { name: /Upload budget sheet/ }),
    ).toHaveAttribute('href', `/projects/${id(1)}/budget-bulk`);
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(section).getByRole('button', { name: 'Decide' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Decide: Laptops',
    });
    await user.type(
      within(dialog).getByLabelText(/Note for the requester/),
      'Fine.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(sent).toEqual([
        {
          path: 'POST decision',
          body: { decision: 'APPROVED', note: 'Fine.' },
        },
      ]),
    );
  });

  it('lets the Strategy Office pick the approver by department', async () => {
    const { user, sent, memberQueries } = renderAt(`/projects/${id(1)}`);
    expect(await screen.findByText('Approver')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit PRJ-001' });
    await user.selectOptions(
      await within(dialog).findByRole('combobox', {
        name: 'Approver’s department',
      }),
      within(dialog).getByRole('option', { name: 'Finance' }),
    );
    const approver = within(dialog).getByRole('combobox', { name: 'Approver' });
    await user.clear(approver);
    await user.type(approver, 'tun');
    await user.click(
      await screen.findByRole('option', { name: /Tunde Bakare/ }),
    );
    expect(memberQueries.some((q) => q.get('departmentId') === id(70))).toBe(
      true,
    );
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sent).toEqual([
        {
          path: 'PATCH project',
          body: expect.objectContaining({ approverId: id(4) }),
        },
      ]),
    );
  });
});
