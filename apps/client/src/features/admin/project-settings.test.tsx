import { type ProjectSettings, projectSettingsSchema } from '@sims/contracts';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json } from '@/test/fake-api';

const SETTINGS: ProjectSettings = {
  creatorRoles: ['STRATEGY_OFFICE', 'SYSTEM_ADMIN'],
  alwaysAllowed: ['STRATEGY_OFFICE', 'SYSTEM_ADMIN'],
};

function renderSettings() {
  setSession(null);
  window.history.replaceState(null, '', '/admin?section=projects');
  const sent: unknown[] = [];
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/project-settings': () => json(200, SETTINGS),
      'PUT /api/v1/project-settings': (init) => {
        const body = JSON.parse(String(init.body));
        sent.push(body);
        return json(200, {
          ...SETTINGS,
          creatorRoles: body.creatorRoles,
        });
      },
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

describe('Who can create projects (Administration)', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(projectSettingsSchema.safeParse(SETTINGS).success).toBe(true);
  });

  it('keeps the Strategy Office ticked and saves the roles chosen', async () => {
    const { user, sent, container } = renderSettings();
    expect(
      await screen.findByRole('heading', { name: 'Who can create projects' }),
    ).toBeVisible();
    const office = screen.getByRole('checkbox', { name: /Strategy Office/ });
    expect(office).toBeChecked();
    expect(office).toBeDisabled();
    expect(await axeViolations(container)).toEqual([]);

    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    await user.click(
      screen.getByRole('checkbox', {
        name: /Head of unit \(executive sponsor\)/,
      }),
    );
    await user.click(save);
    await waitFor(() =>
      expect(sent).toEqual([
        {
          creatorRoles: [
            'STRATEGY_OFFICE',
            'SYSTEM_ADMIN',
            'EXECUTIVE_SPONSOR',
          ],
        },
      ]),
    );
    expect(await screen.findByText(/Saved\./)).toBeVisible();
  });
});
