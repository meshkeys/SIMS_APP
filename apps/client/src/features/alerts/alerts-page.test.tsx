import { type AlertList, alertListSchema } from '@sims/contracts';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json } from '@/test/fake-api';

const id = (n: number) =>
  `0192a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, '0')}`;

const LIST: AlertList = {
  items: [
    {
      id: id(1),
      subject: 'PROJECT_TASK',
      title: 'Book the hall',
      context: 'PRJ-001 · Lagos launch · Finance',
      change: 'marked it Done',
      link: `/projects/${id(40)}`,
      actor: { membershipId: id(70), name: 'Nkechi Ibe', jobTitle: null },
      at: '2026-12-22T09:00:00.000Z',
      read: false,
    },
    {
      id: id(2),
      subject: 'TASK',
      title: 'Map the onboarding journey',
      context: 'DIG-002 · Mobile Banking 2.0',
      change: 'wrote a response: “Two of three done.”',
      link: `/initiatives/${id(10)}?tab=milestones`,
      actor: { membershipId: id(71), name: 'Hassan Danjuma', jobTitle: null },
      at: '2026-12-21T15:00:00.000Z',
      read: true,
    },
  ],
  unread: 1,
  alertEmails: 'IMMEDIATE',
};

function renderAlerts() {
  setSession(null);
  window.history.replaceState(null, '', '/alerts');
  const sent: unknown[] = [];
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/alerts': () => json(200, LIST),
      'GET /api/v1/alerts/count': () => json(200, { unread: 1 }),
      'POST /api/v1/alerts/read': (init) => {
        sent.push({ read: JSON.parse(String(init.body)) });
        return json(200, { unread: 0 });
      },
      'PUT /api/v1/me/alert-emails': (init) => {
        const body = JSON.parse(String(init.body));
        sent.push({ emails: body });
        return json(200, body);
      },
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

describe('Alerts', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(alertListSchema.safeParse(LIST).success).toBe(true);
  });

  it('lists who changed what, shows the unread count on the bell, and marks all read', async () => {
    const { user, sent, container } = renderAlerts();
    expect(
      await screen.findByRole('heading', { name: '1 unread' }),
    ).toBeVisible();
    expect(screen.getByText('Project task: Book the hall')).toBeVisible();
    expect(screen.getByText(/marked it Done/)).toBeVisible();
    expect(
      screen.getAllByRole('link', { name: 'Alerts: 1 unread' })[0],
    ).toHaveAttribute('href', '/alerts');
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(sent).toEqual([{ read: {} }]));
  });

  it('marks one read when opened, and saves the email choice', async () => {
    const { user, sent } = renderAlerts();
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Email me about changes' }),
      'Once a day, with the daily reminders',
    );
    await waitFor(() =>
      expect(sent).toContainEqual({ emails: { alertEmails: 'DAILY' } }),
    );
    await user.click(screen.getByText('Project task: Book the hall'));
    await waitFor(() =>
      expect(sent).toContainEqual({ read: { ids: [id(1)] } }),
    );
  });
});
