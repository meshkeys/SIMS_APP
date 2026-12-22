import { type ReminderSettings, reminderSettingsSchema } from '@sims/contracts';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json } from '@/test/fake-api';

const SETTINGS: ReminderSettings = {
  enabled: true,
  day: 1,
  hour: 8,
  dueSoonDays: 3,
  overdueLeadDays: 3,
  overdueOfficeDays: 10,
  timezone: 'Africa/Lagos',
  lastDailyOn: '2026-12-21',
  lastWeeklyOn: null,
};

function renderReminders() {
  setSession(null);
  window.history.replaceState(null, '', '/admin?section=reminders');
  const sent: { route: string; body: unknown }[] = [];
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/reminders/settings': () => json(200, SETTINGS),
      'PATCH /api/v1/reminders/settings': (init) => {
        const body = JSON.parse(String(init.body));
        sent.push({ route: 'update', body });
        return json(200, { ...SETTINGS, ...body });
      },
      'POST /api/v1/reminders/run': (init) => {
        const body = JSON.parse(String(init.body));
        sent.push({ route: 'run', body });
        return json(200, { sent: 12, skipped: 4 });
      },
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

describe('Reminder emails (Administration)', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(reminderSettingsSchema.safeParse(SETTINGS).success).toBe(true);
  });

  it('saves only what changed, and sends this week’s emails on request', async () => {
    const { user, sent, container } = renderReminders();
    expect(
      await screen.findByRole('heading', { name: 'Reminder emails' }),
    ).toBeVisible();
    expect(
      screen.getByText(
        /Daily reminders last went out 21 Dec 2026; weekly emails not yet\./,
      ),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    await user.selectOptions(
      screen.getByLabelText('Weekly email on'),
      'Friday',
    );
    await user.selectOptions(screen.getByLabelText('At'), '07:00');
    await user.selectOptions(
      screen.getByLabelText(/^Tell the Strategy Office/),
      'After 14 days overdue',
    );
    await user.click(
      screen.getByRole('button', { name: 'Save reminder settings' }),
    );
    expect(await screen.findByText('Reminder settings saved.')).toBeVisible();

    await user.click(
      screen.getByRole('button', { name: 'Send this week’s emails now' }),
    );
    expect(await screen.findByText('Sent 12 emails.')).toBeVisible();
    await waitFor(() =>
      expect(sent).toEqual([
        {
          route: 'update',
          body: { day: 5, hour: 7, overdueOfficeDays: 14 },
        },
        { route: 'run', body: { run: 'WEEKLY' } },
      ]),
    );
  });
});
