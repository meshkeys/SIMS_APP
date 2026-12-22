import { type MyWork, myWorkSchema } from '@sims/contracts';
import { render, screen, waitFor } from '@testing-library/react';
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
      [`PATCH /api/v1/tasks/${id(1)}`]: (init) => {
        sent.push(JSON.parse(String(init.body)));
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

  it('says when nothing has been given to them yet', async () => {
    renderMyWork({
      tasks: [],
      initiatives: [],
      projectTasks: [],
      projects: [],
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
