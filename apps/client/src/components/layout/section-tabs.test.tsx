import type { Role } from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { fakeApi, json, SESSION } from '@/test/fake-api';

function signIn(path: string, roles?: Role[], ownUpdates = true) {
  setSession(null);
  window.history.replaceState(null, '', path);
  fakeApi({
    signedIn: true,
    session: roles
      ? {
          ...SESSION,
          session: {
            ...SESSION.session,
            membership: { ...SESSION.session.membership, roles },
          },
        }
      : SESSION,
    routes: ownUpdates
      ? {}
      : {
          'GET /api/v1/my-updates': () =>
            json(200, { period: null, items: [] }),
        },
  });
  render(<App />);
}

describe('sections (ADR-062)', () => {
  it('puts the dashboard, Oversight and the quarterly review under one Command Centre', async () => {
    signIn('/');
    const tabs = await screen.findByRole('navigation', {
      name: 'Command Centre',
    });
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Overview', 'Oversight', 'Quarterly review', 'Board questions']);
    expect(
      within(tabs).getByRole('link', { name: 'Overview' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      within(tabs).getByRole('link', { name: 'Oversight' }),
    ).toHaveAttribute('href', '/oversight');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    for (const gone of [
      'Dashboard',
      'Oversight',
      'Quarterly review',
      'Alerts',
      'Reviews',
    ]) {
      expect(
        within(nav).queryByRole('link', { name: gone }),
      ).not.toBeInTheDocument();
    }
  });

  it('keeps the sidebar entry lit on a tab other than the first', async () => {
    signIn('/oversight');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(
      within(nav).getByRole('link', { name: 'Command Centre' }),
    ).toHaveAttribute('aria-current', 'page');
    const tabs = screen.getByRole('navigation', { name: 'Command Centre' });
    expect(
      within(tabs).getByRole('link', { name: 'Oversight' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      within(tabs).getByRole('link', { name: 'Overview' }),
    ).not.toHaveAttribute('aria-current');
  });

  it('shows everyone the overview and Board questions, and the rest by role', async () => {
    signIn('/', ['INITIATIVE_OWNER']);
    const tabs = await screen.findByRole('navigation', {
      name: 'Command Centre',
    });
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Overview', 'Board questions']);
  });

  it('sends a reviewer with no updates of their own straight to the reviews', async () => {
    signIn('/', ['EXECUTIVE_SPONSOR'], false);
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    await waitFor(() =>
      expect(
        within(nav).getByRole('link', { name: 'Monthly updates' }),
      ).toHaveAttribute('href', '/reviews'),
    );
  });
});
