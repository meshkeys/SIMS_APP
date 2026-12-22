import {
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
  startDate: '2027-01-01',
  endDate: '2027-12-31',
  tasks: counts,
  nextMilestone: { title: 'Open the bank accounts', dueDate: '2027-03-01' },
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
          isMilestone: true,
          status: 'TODO',
          completedAt: null,
          overdue: true,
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
          isMilestone: false,
          status: 'DONE',
          completedAt: '2027-02-01T09:00:00.000Z',
          overdue: false,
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

function renderAt(path: string, detail: ProjectDetail = DETAIL) {
  setSession(null);
  window.history.replaceState(null, '', path);
  const sent: { path: string; body: unknown }[] = [];
  const record = (path: string) => (init: RequestInit) => {
    sent.push({ path, body: JSON.parse(String(init.body)) });
    return json(path.startsWith('POST /projects') ? 201 : 200, detail);
  };
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/projects': () => json(200, LIST),
      [`GET /api/v1/projects/${id(1)}`]: () => json(200, detail),
      'POST /api/v1/projects': record('POST /projects'),
      [`PATCH /api/v1/project-tasks/${id(20)}`]: record('PATCH task'),
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

describe('Projects', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(projectDetailSchema.safeParse(DETAIL).success).toBe(true);
    expect(projectListSchema.safeParse(LIST).success).toBe(true);
  });

  it('lists projects with health and progress, and creates one', async () => {
    const { user, sent, container } = renderAt('/projects');
    const card = await screen.findByRole('link', {
      name: /Lagos microfinance launch/,
    });
    expect(card).toHaveAttribute('href', `/projects/${id(1)}`);
    expect(within(card).getByText('Delayed')).toBeVisible();
    expect(within(card).getByText(/1 of 2 done/)).toBeVisible();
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
    renderAt(`/projects/${id(1)}`, readOnly);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: /Bulk upload/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add workstream' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add task' })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
