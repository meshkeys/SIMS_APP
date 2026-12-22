import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { type FakeRoute, fakeApi, json } from '@/test/fake-api';

function renderSignedIn(change: FakeRoute) {
  setSession(null);
  window.history.replaceState(null, '', '/alerts');
  const sent: unknown[] = [];
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/alerts': () =>
        json(200, { items: [], unread: 0, alertEmails: 'IMMEDIATE' }),
      'POST /api/v1/auth/change-password': (init, url) => {
        sent.push(JSON.parse(String(init.body)));
        return change(init, url);
      },
    },
  });
  return { ...api, ...render(<App />), user: userEvent.setup(), sent };
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole('button', { name: /Account: Amara Bello/ }),
  );
  await user.click(
    await screen.findByRole('menuitem', { name: 'Change password' }),
  );
  return screen.findByRole('dialog', { name: 'Change password' });
}

describe('changing your password', () => {
  it('changes it from the account menu and says the other devices were signed out', async () => {
    const { user, sent, container } = renderSignedIn(
      () => new Response(null, { status: 204 }),
    );
    const dialog = await openDialog(user);
    expect(await axeViolations(container)).toEqual([]);

    await user.type(
      within(dialog).getByLabelText(/Current password/),
      'Meridian-demo-2026',
    );
    await user.type(
      within(dialog).getByLabelText(/^New password/),
      'a fresh and long passphrase',
    );
    await user.type(
      within(dialog).getByLabelText(/Type it again/),
      'a fresh and long passphrase',
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Change password' }),
    );

    expect(
      await screen.findByRole('dialog', { name: 'Password changed' }),
    ).toHaveTextContent('Any other device was signed out');
    expect(sent).toEqual([
      {
        currentPassword: 'Meridian-demo-2026',
        newPassword: 'a fresh and long passphrase',
      },
    ]);
  });

  it('checks the new password before sending, and shows a wrong current password on its field', async () => {
    const { user, sent } = renderSignedIn(() =>
      json(400, {
        type: 'about:blank',
        title: 'Error',
        status: 400,
        code: 'VALIDATION_FAILED',
        detail: 'Some fields are missing or invalid.',
        instance: '/api/v1/auth/change-password',
        errors: [
          {
            path: 'currentPassword',
            message: 'This is not your current password',
            code: 'custom',
          },
        ],
      }),
    );
    const dialog = await openDialog(user);

    await user.type(within(dialog).getByLabelText(/Current password/), 'x');
    await user.type(within(dialog).getByLabelText(/^New password/), 'short');
    await user.click(
      within(dialog).getByRole('button', { name: 'Change password' }),
    );
    expect(
      await within(dialog).findByText('Use at least 12 characters'),
    ).toBeVisible();
    expect(sent).toEqual([]);

    await user.clear(within(dialog).getByLabelText(/^New password/));
    await user.type(
      within(dialog).getByLabelText(/^New password/),
      'a fresh and long passphrase',
    );
    await user.type(
      within(dialog).getByLabelText(/Type it again/),
      'a fresh and long passphrase',
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Change password' }),
    );
    expect(
      await within(dialog).findByText('This is not your current password'),
    ).toBeVisible();
  });
});
