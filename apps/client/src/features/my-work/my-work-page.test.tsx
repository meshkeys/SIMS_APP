import { type MyWork, myWorkSchema } from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json } from '@/test/fake-api';

const id = (n: number) =>
  `0192a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, '0')}`;

const WORK: MyWork = {
  tasks: [
    {
      id: id(1),
      title: 'Map the onboarding journey',
      status: 'TODO',
      dueDate: '2027-01-29',
      milestone: 'Delivery',
      initiative: { id: id(10), code: 'DIG-002', title: 'Mobile Banking 2.0' },
      response: null,
    },
  ],
  initiatives: [
    {
      id: id(20),
      code: 'DIG-020',
      title: 'Self-service account opening',
      status: 'DRAFT',
      dueDate: '2027-09-30',
    },
  ],
  projectTasks: [
    {
      id: id(30),
      title: 'Open the business bank accounts',
      status: 'TODO',
      dueDate: '2027-03-01',
      isMilestone: true,
      workstream: 'Finance',
      project: { id: id(40), code: 'PRJ-001', name: 'Lagos launch' },
      response: null,
    },
  ],
  projects: [
    {
      id: id(41),
      code: 'PRJ-002',
      name: 'Head office move',
      status: 'ACTIVE',
      dueDate: '2027-06-30',
    },
  ],
  meetings: [
    {
      id: id(50),
      title: 'Weekly launch review',
      meetingDate: '2027-03-20',
      startTime: '10:00',
      status: 'SCHEDULED',
      chair: true,
      project: { id: id(40), code: 'PRJ-001', name: 'Lagos launch' },
    },
    {
      id: id(51),
      title: 'Year-end party committee',
      meetingDate: '2027-03-22',
      startTime: null,
      status: 'SCHEDULED',
      chair: false,
      project: null,
    },
  ],
  meetingActions: [
    {
      id: id(60),
      title: 'Get three venue quotes',
      status: 'TODO',
      dueDate: '2027-03-29',
      meeting: {
        id: id(51),
        title: 'Year-end party committee',
        meetingDate: '2027-03-22',
      },
      response: {
        text: 'Two quotes in; the third is due Friday.',
        at: '2027-03-24T09:00:00.000Z',
        by: { membershipId: id(70), name: 'Nkechi Ibe', jobTitle: null },
      },
    },
  ],
  emailReminders: true,
};

function renderMyWork(work: MyWork = WORK) {
  setSession(null);
  window.history.replaceState(null, '', '/my-work');
  const sent: unknown[] = [];
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/me/work': () => json(200, work),
      [`PATCH /api/v1/project-tasks/${id(30)}`]: (init) => {
        sent.push({ project: JSON.parse(String(init.body)) });
        return json(200, {});
      },
      [`PATCH /api/v1/meeting-actions/${id(60)}`]: (init) => {
        sent.push({ action: JSON.parse(String(init.body)) });
        return json(200, {});
      },
      [`PATCH /api/v1/tasks/${id(1)}`]: (init) => {
        sent.push(JSON.parse(String(init.body)));
        return json(200, {});
      },
      [`PUT /api/v1/project-tasks/${id(30)}/response`]: (init) => {
        sent.push({ response: JSON.parse(String(init.body)) });
        return json(200, {});
      },
      'PUT /api/v1/me/email-preferences': (init) => {
        const body = JSON.parse(String(init.body));
        sent.push(body);
        return json(200, body);
      },
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

describe('My work', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(myWorkSchema.safeParse(WORK).success).toBe(true);
  });

  it('lists the initiatives they own and their tasks, whose status they set', async () => {
    const { user, sent, container } = renderMyWork();

    expect(
      await screen.findByRole('heading', { name: 'Initiatives you own' }),
    ).toBeVisible();
    expect(
      screen.getByRole('link', {
        name: /DIG-020\s*Self-service account opening/,
      }),
    ).toHaveAttribute('href', `/initiatives/${id(20)}`);
    expect(screen.getByText('Map the onboarding journey')).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'DIG-002 · Mobile Banking 2.0' }),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    await user.selectOptions(
      screen.getByRole('combobox', {
        name: 'Status of Map the onboarding journey',
      }),
      'In progress',
    );
    await waitFor(() => expect(sent).toEqual([{ status: 'IN_PROGRESS' }]));
  });

  it('lists the projects they own and their project tasks', async () => {
    const { user, sent } = renderMyWork();
    expect(
      await screen.findByRole('heading', { name: 'Projects you own' }),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: /PRJ-002\s*Head office move/ }),
    ).toHaveAttribute('href', `/projects/${id(41)}`);
    expect(
      screen.getByRole('link', { name: 'PRJ-001 · Lagos launch' }),
    ).toHaveAttribute('href', `/projects/${id(40)}`);
    expect(screen.getByText('Key milestone')).toBeVisible();
    await user.selectOptions(
      screen.getByRole('combobox', {
        name: 'Status of Open the business bank accounts',
      }),
      'Done',
    );
    await waitFor(() =>
      expect(sent).toEqual([{ project: { status: 'DONE' } }]),
    );
  });

  it('lets them write the latest response on what they hold, and shows the last one', async () => {
    const { user, sent } = renderMyWork();
    // The last response on the action item, with who wrote it.
    expect(
      await screen.findByText('Two quotes in; the third is due Friday.'),
    ).toBeVisible();
    expect(screen.getByText(/Nkechi Ibe/)).toBeVisible();

    const tasks = screen.getByRole('region', { name: 'Your project tasks' });
    await user.click(
      within(tasks).getByRole('button', { name: 'Add a response' }),
    );
    await user.type(
      within(tasks).getByRole('textbox', {
        name: 'Latest response on Open the business bank accounts',
      }),
      '  Waiting on the bank to confirm.  ',
    );
    await user.click(
      within(tasks).getByRole('button', { name: 'Save response' }),
    );
    await waitFor(() =>
      expect(sent).toEqual([
        { response: { response: 'Waiting on the bank to confirm.' } },
      ]),
    );
  });

  it('lists the meetings they chair or attend', async () => {
    renderMyWork();
    const card = await screen.findByRole('region', { name: 'Meetings' });
    expect(
      within(card).getByRole('link', { name: 'Weekly launch review' }),
    ).toHaveAttribute('href', `/meetings/${id(50)}`);
    expect(within(card).getByText(/you chair it/)).toBeVisible();
    expect(
      within(card).getByText(/20 Mar 2027 · 10:00 · Scheduled/),
    ).toBeVisible();
    // A meeting about no project, such as a committee.
    expect(
      within(card).getByRole('link', { name: 'Year-end party committee' }),
    ).toBeVisible();
    expect(
      within(card).getByRole('link', { name: 'All your meetings' }),
    ).toHaveAttribute('href', '/meetings');
  });

  it('lists their action items from meetings, whose status they set', async () => {
    const { user, sent } = renderMyWork();
    const card = await screen.findByRole('region', {
      name: 'Action items from meetings',
    });
    expect(
      within(card).getByRole('link', {
        name: 'Year-end party committee, 22 Mar 2027',
      }),
    ).toHaveAttribute('href', `/meetings/${id(51)}`);
    expect(within(card).getByText(/due 29 Mar 2027/)).toBeVisible();
    await user.selectOptions(
      within(card).getByRole('combobox', {
        name: 'Status of Get three venue quotes',
      }),
      'DONE',
    );
    await waitFor(() => expect(sent).toEqual([{ action: { status: 'DONE' } }]));
  });

  it('says when nothing has been given to them yet', async () => {
    renderMyWork({
      tasks: [],
      initiatives: [],
      projectTasks: [],
      projects: [],
      meetings: [],
      meetingActions: [],
      emailReminders: true,
    });
    expect(
      await screen.findByText('Nothing has been given to you yet'),
    ).toBeVisible();
  });

  it('lets them turn reminder emails off', async () => {
    const { user, sent } = renderMyWork();
    const box = await screen.findByRole('checkbox', {
      name: 'Email me reminders',
    });
    expect(box).toBeChecked();
    await user.click(box);
    await waitFor(() => expect(sent).toEqual([{ emailReminders: false }]));
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', { name: 'Email me reminders' }),
      ).not.toBeChecked(),
    );
  });
});
