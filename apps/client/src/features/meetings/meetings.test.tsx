import {
  type MeetingDetail,
  meetingDetailSchema,
  type MeetingList,
  meetingListSchema,
  type MeetingRegister,
  meetingRegisterSchema,
  type MemberPage,
  type ProjectBudget,
  type ProjectDetail,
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

const PROJECT: ProjectDetail = {
  id: id(1),
  code: 'PRJ-001',
  name: 'Lagos microfinance launch',
  status: 'ACTIVE',
  health: 'GREEN',
  progress: null,
  owner: person(2, 'Hassan Musa'),
  ownerInvitee: null,
  sponsor: null,
  approver: null,
  startDate: null,
  endDate: null,
  tasks: { total: 0, done: 0, overdue: 0, blocked: 0 },
  nextMilestone: null,
  finance: null,
  resourcesWaiting: 0,
  description: null,
  createdBy: null,
  createdAt: '2027-01-02T09:00:00.000Z',
  workstreams: [],
  can: { edit: true, assign: true, plan: true, remove: true },
};

const {
  description: _d,
  createdBy: _cb,
  createdAt: _ca,
  can: _pc,
  ...projectSummary
} = PROJECT;
const PROJECTS: ProjectList = {
  items: [{ ...projectSummary, workstreams: 0 }],
  can: { create: true },
};

const BUDGET: ProjectBudget = {
  project: { id: id(1), code: 'PRJ-001', name: PROJECT.name, status: 'ACTIVE' },
  currency: 'NGN',
  totals: {
    budgeted: 0,
    spent: 0,
    committed: 0,
    remaining: 0,
    awaitingDecision: 0,
    overBudget: false,
  },
  lines: [],
  resources: [],
  workstreams: [],
  can: { editBudget: true, request: true, decide: false },
};

const MEETING: MeetingDetail = {
  id: id(50),
  title: 'Year-end party committee',
  meetingDate: '2027-03-20',
  startTime: '16:00',
  endTime: '17:00',
  location: 'Board room',
  status: 'HELD',
  chair: person(3, 'Funmi Adeyemi'),
  project: null,
  attendees: 2,
  actions: { total: 1, open: 1 },
  hasMinutes: false,
  chairedByMe: true,
  confidential: false,
  agenda: 'Venue, budget and guest list',
  minutes: null,
  createdBy: person(3, 'Funmi Adeyemi'),
  attendeeList: [
    { person: person(4, 'Kemi Ade'), attended: true },
    { person: person(2, 'Hassan Musa'), attended: null },
  ],
  actionItems: [
    {
      id: id(60),
      title: 'Get three venue quotes',
      notes: null,
      assignee: { ...person(4, 'Kemi Ade'), jobTitle: 'Head, HR' },
      invitee: null,
      dueDate: '2027-03-10',
      firstDueDate: null,
      dueDateMoves: 0,
      status: 'TODO',
      completedAt: null,
      overdue: true,
      response: null,
      can: { edit: true, status: true },
    },
  ],
  files: [],
  partOf: true,
  can: { edit: true, remove: true },
};

const {
  agenda: _a,
  minutes: _m,
  createdBy: _c,
  attendeeList: _al,
  actionItems: _ai,
  files: _f,
  partOf: _po,
  can: _can,
  ...summary
} = MEETING;
const UPCOMING = {
  ...summary,
  id: id(51),
  title: 'Branch launch review',
  meetingDate: '2099-01-05',
  status: 'SCHEDULED' as const,
  chairedByMe: false,
  project: { id: id(1), code: 'PRJ-001', name: PROJECT.name },
  hasMinutes: false,
  actions: { total: 0, open: 0 },
};
const LIST: MeetingList = { items: [UPCOMING, { ...summary, project: null }] };

const REGISTER: MeetingRegister = {
  items: [
    {
      ...summary,
      chairedByMe: false,
      createdBy: person(3, 'Funmi Adeyemi'),
      overdueActions: 1,
      canOpen: true,
    },
    {
      ...summary,
      id: id(52),
      title: 'Staff welfare panel',
      chairedByMe: false,
      confidential: true,
      createdBy: person(4, 'Kemi Ade'),
      chair: person(4, 'Kemi Ade'),
      overdueActions: 0,
      canOpen: false,
    },
  ],
};

const PEOPLE: MemberPage = {
  items: [
    {
      membershipId: id(4),
      name: 'Kemi Ade',
      email: 'kemi@meridian.example',
      jobTitle: 'Head, HR',
      department: null,
      roles: ['INITIATIVE_OWNER'],
    },
  ],
  page: 1,
  pageSize: 8,
  total: 1,
};

function renderAt(path: string, meeting: MeetingDetail = MEETING) {
  setSession(null);
  window.history.replaceState(null, '', path);
  const sent: { path: string; body: unknown }[] = [];
  const listQueries: string[] = [];
  const record =
    (path: string, status = 200) =>
    (init: RequestInit) => {
      sent.push({ path, body: JSON.parse(String(init.body)) });
      return json(status, meeting);
    };
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/projects': () => json(200, PROJECTS),
      [`GET /api/v1/projects/${id(1)}`]: () => json(200, PROJECT),
      [`GET /api/v1/projects/${id(1)}/budget`]: () => json(200, BUDGET),
      'GET /api/v1/meetings': (_init, url) => {
        listQueries.push(url.search);
        const projectId = url.searchParams.get('projectId');
        return json(200, {
          items: projectId ? [UPCOMING] : LIST.items,
        } satisfies MeetingList);
      },
      'POST /api/v1/meetings': record('create', 201),
      'GET /api/v1/meetings/register': () => json(200, REGISTER),
      'PUT /api/v1/me/designation': (init) => {
        const body = JSON.parse(String(init.body));
        sent.push({ path: 'designation', body });
        return json(200, body);
      },
      [`GET /api/v1/meetings/${id(50)}`]: () => json(200, meeting),
      [`PATCH /api/v1/meetings/${id(50)}`]: record('update'),
      [`POST /api/v1/meetings/${id(50)}/actions`]: record('action', 201),
      [`PATCH /api/v1/meeting-actions/${id(60)}`]: record('actionStatus'),
      'GET /api/v1/members': () => json(200, PEOPLE),
      'GET /api/v1/members/invited': () => json(200, []),
    },
  });
  return {
    ...api,
    sent,
    listQueries,
    ...render(<App />),
    user: userEvent.setup(),
  };
}

describe('Meetings', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(meetingDetailSchema.safeParse(MEETING).success).toBe(true);
    expect(meetingListSchema.safeParse(LIST).success).toBe(true);
    expect(meetingRegisterSchema.safeParse(REGISTER).success).toBe(true);
    expect(projectListSchema.safeParse(PROJECTS).success).toBe(true);
  });

  it('lists your meetings and schedules one for anything, such as a committee', async () => {
    const { user, sent, container } = renderAt('/meetings');
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Meeting Management Office (MMO)',
      }),
    ).toBeVisible();
    const upcoming = await screen.findByRole('list', { name: 'Coming up' });
    expect(
      within(upcoming).getByRole('link', { name: /Branch launch review/ }),
    ).toHaveTextContent('PRJ-001');
    const past = screen.getByRole('list', { name: 'Held, past and cancelled' });
    const row = within(past).getByRole('link', {
      name: /Year-end party committee/,
    });
    expect(row).toHaveAttribute('href', `/meetings/${id(50)}`);
    expect(row).toHaveTextContent('you chair it');
    expect(within(row).getByText('1 of 1 action open')).toBeVisible();
    expect(
      screen.getByRole('link', { name: /Upload meetings sheet/ }),
    ).toHaveAttribute('href', '/meetings/bulk');
    expect(await axeViolations(container)).toEqual([]);

    await user.click(
      screen.getByRole('button', { name: 'Schedule a meeting' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Schedule a meeting',
    });
    await user.type(
      within(dialog).getByLabelText(/Meeting name/),
      'Sports day committee',
    );
    await user.type(within(dialog).getByLabelText(/^Date/), '2027-04-02');
    // A project is optional; the caller's projects are offered.
    const projectSelect = within(dialog).getByLabelText(/About a project/);
    expect(projectSelect).toHaveValue('');
    expect(
      await within(dialog).findByRole('option', {
        name: 'PRJ-001 · Lagos microfinance launch',
      }),
    ).toBeInTheDocument();
    await user.type(
      within(dialog).getByRole('combobox', { name: 'Attendees' }),
      'kem',
    );
    await user.click(await screen.findByRole('option', { name: /Kemi Ade/ }));
    expect(
      within(dialog).getByRole('list', { name: 'Chosen attendees' }),
    ).toHaveTextContent('Kemi Ade');
    await user.click(
      within(dialog).getByRole('checkbox', { name: /Confidential/ }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    await waitFor(() =>
      expect(sent[0]).toEqual({
        path: 'create',
        body: expect.objectContaining({
          title: 'Sports day committee',
          meetingDate: '2027-04-02',
          attendeeIds: [id(4)],
          projectId: null,
          confidential: true,
        }),
      }),
    );
  });

  it('shows the meetings about a project that you are part of on its page', async () => {
    const { user, sent, listQueries } = renderAt(`/projects/${id(1)}`);
    const section = await screen.findByRole('region', { name: 'Meetings' });
    expect(
      await within(section).findByRole('link', {
        name: /Branch launch review/,
      }),
    ).toHaveAttribute('href', `/meetings/${id(51)}`);
    expect(listQueries).toContain(`?projectId=${id(1)}`);

    await user.click(
      within(section).getByRole('button', { name: 'Schedule a meeting' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Schedule a meeting',
    });
    expect(within(dialog).getByLabelText(/About a project/)).toHaveValue(id(1));
    await user.type(within(dialog).getByLabelText(/Meeting name/), 'Review');
    await user.type(within(dialog).getByLabelText(/^Date/), '2027-04-09');
    await user.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    await waitFor(() =>
      expect(sent[0]?.body).toEqual(
        expect.objectContaining({ title: 'Review', projectId: id(1) }),
      ),
    );
  });

  it('runs a meeting: attendance, minutes and action items', async () => {
    const { user, sent, container } = renderAt(`/meetings/${id(50)}`);
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Year-end party committee',
      }),
    ).toBeVisible();
    const attendees = screen.getByRole('region', { name: 'Attendees' });
    expect(within(attendees).getByLabelText('Kemi Ade came')).toBeChecked();
    const actions = screen.getByRole('region', { name: 'Action items' });
    // Who holds it, with their designation.
    expect(within(actions).getByText(/^Kemi Ade, Head, HR/)).toHaveTextContent(
      'due 10 Mar 2027 · overdue',
    );
    expect(screen.queryByText(/not part of this meeting/)).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    await user.type(
      screen.getByRole('textbox', { name: 'Minutes' }),
      'Agreed the venue.',
    );
    await user.click(screen.getByRole('button', { name: 'Save minutes' }));
    await waitFor(() =>
      expect(sent).toEqual([
        { path: 'update', body: { minutes: 'Agreed the venue.' } },
      ]),
    );

    await user.selectOptions(
      within(actions).getByRole('combobox', {
        name: 'Status of Get three venue quotes',
      }),
      'DONE',
    );
    await waitFor(() =>
      expect(sent[1]).toEqual({
        path: 'actionStatus',
        body: { status: 'DONE' },
      }),
    );

    await user.click(
      within(actions).getByRole('button', { name: 'Add action item' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'New action item',
    });
    await user.type(within(dialog).getByLabelText(/^Action/), 'Book the DJ');
    await user.click(
      within(dialog).getByRole('button', { name: 'Add action item' }),
    );
    await waitFor(() =>
      expect(sent[2]).toEqual({
        path: 'action',
        body: expect.objectContaining({ title: 'Book the DJ' }),
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Delete meeting' }));
    expect(
      await screen.findByRole('dialog', {
        name: 'Delete Year-end party committee?',
      }),
    ).toHaveTextContent('1 action item go with it');
  });

  it('points at the field to fix before scheduling', async () => {
    const { user, sent } = renderAt('/meetings');
    await user.click(
      await screen.findByRole('button', { name: 'Schedule a meeting' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Schedule a meeting',
    });
    await user.type(
      within(dialog).getByLabelText(/^Meeting name/),
      'GMC meeting',
    );
    await user.type(within(dialog).getByLabelText(/^Date/), '2027-01-05');
    await user.type(within(dialog).getByLabelText(/^Starts/), '08:30');
    await user.type(within(dialog).getByLabelText(/^Ends/), '00:04');
    await user.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    expect(
      within(dialog).getByText('Please fix the field marked below.'),
    ).toBeVisible();
    const ends = within(dialog).getByLabelText(/^Ends/);
    expect(ends).toHaveAttribute('aria-invalid', 'true');
    expect(ends).toHaveAccessibleDescription(
      /^Choose a time after the start \(0?8:30/,
    );
    expect(sent).toEqual([]);

    // Fixing it clears the message.
    await user.clear(ends);
    await user.type(ends, '10:00');
    expect(ends).not.toHaveAttribute('aria-invalid');
  });

  it('moves an action item to a new date and shows where it started', async () => {
    const moved: MeetingDetail = {
      ...MEETING,
      actionItems: [
        {
          ...MEETING.actionItems[0]!,
          firstDueDate: '2027-02-20',
          dueDateMoves: 2,
        },
      ],
    };
    const { user, sent } = renderAt(`/meetings/${id(50)}`, moved);
    const actions = await screen.findByRole('region', { name: 'Action items' });
    expect(within(actions).getByText(/^Kemi Ade, Head, HR/)).toHaveTextContent(
      'moved from 20 Feb 2027, 2 moves',
    );
    await user.click(
      within(actions).getByRole('button', {
        name: 'Change the due date of Get three venue quotes',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Change the due date',
    });
    const date = within(dialog).getByLabelText(/^New due date/);
    expect(date).toHaveValue('2027-03-10');
    await user.clear(date);
    await user.type(date, '2027-03-24');
    await user.type(
      within(dialog).getByLabelText(/^Why it moved/),
      'Venues closed for the holidays',
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Save the new date' }),
    );
    await waitFor(() =>
      expect(sent).toEqual([
        {
          path: 'actionStatus',
          body: {
            dueDate: '2027-03-24',
            dueDateReason: 'Venues closed for the holidays',
          },
        },
      ]),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Change the due date' }),
      ).toBeNull(),
    );
  });

  it('gives the Strategy Office the register of every meeting', async () => {
    const { user, container } = renderAt('/meetings');
    await user.click(
      await screen.findByRole('button', { name: 'All meetings' }),
    );
    const list = await screen.findByRole('list', { name: 'All meetings' });
    const open = within(list).getByRole('link', {
      name: /Year-end party committee/,
    });
    expect(open).toHaveTextContent('1 overdue');
    expect(open).toHaveTextContent('No minutes');
    // A confidential meeting is listed, but does not open.
    expect(within(list).getByText('Staff welfare panel')).toBeVisible();
    expect(
      within(list).queryByRole('link', { name: /Staff welfare panel/ }),
    ).toBeNull();
    expect(screen.getByText(/1 overdue action item/)).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lets anyone set their designation from the account menu', async () => {
    const { user, sent } = renderAt('/meetings');
    await user.click(
      await screen.findByRole('button', { name: /Account: Amara Bello/ }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: 'Your designation' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Your designation',
    });
    const field = within(dialog).getByLabelText('Designation');
    await user.clear(field);
    await user.type(field, 'Chief Strategy Officer');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sent).toContainEqual({
        path: 'designation',
        body: { jobTitle: 'Chief Strategy Officer' },
      }),
    );
  });

  it('tells the Strategy Office it reads a meeting it is not part of', async () => {
    renderAt(`/meetings/${id(50)}`, {
      ...MEETING,
      partOf: false,
      chairedByMe: false,
      actionItems: MEETING.actionItems.map((a) => ({
        ...a,
        can: { edit: false, status: false },
      })),
      can: { edit: false, remove: false },
    });
    expect(await screen.findByText(/not part of this meeting/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('shows the people in a meeting who do not run it a read-only page', async () => {
    renderAt(`/meetings/${id(50)}`, {
      ...MEETING,
      minutes: 'Agreed the venue.',
      chairedByMe: false,
      project: {
        id: id(1),
        code: 'PRJ-001',
        name: PROJECT.name,
        canOpen: false,
      },
      actionItems: MEETING.actionItems.map((a) => ({
        ...a,
        can: { edit: false, status: false },
      })),
      can: { edit: false, remove: false },
    });
    await screen.findByRole('heading', {
      level: 1,
      name: 'Year-end party committee',
    });
    expect(screen.getByText('Agreed the venue.')).toBeVisible();
    // About a project they cannot open: named, not linked.
    expect(screen.queryByRole('link', { name: /PRJ-001/ })).toBeNull();
    expect(
      screen.getByText(/About PRJ-001 · Lagos microfinance launch/),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Add action item' }),
    ).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Minutes' })).toBeNull();
    expect(screen.getByText('To do')).toBeVisible();
  });
});
