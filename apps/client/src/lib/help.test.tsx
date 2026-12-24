import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { fakeApi, SESSION } from '@/test/fake-api';
import {
  ADMIN_SECTIONS,
  GUIDE_PATH,
  HELP_SECTIONS,
  helpHref,
  helpSection,
} from './help';

// The guide's chapters, read as text at test time.
const chapters = import.meta.glob<string>('../../../../docs/user-guide/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const anchors = new Set(
  Object.values(chapters).flatMap((text) =>
    [...text.matchAll(/^#{1,6} .*\{#([a-z0-9-]+)\}\s*$/gm)].map((m) => m[1]),
  ),
);

describe('help links to the User Guide (ADR-066)', () => {
  it('links only to anchors the guide has', () => {
    expect(Object.keys(chapters).length).toBeGreaterThan(10);
    const used = [
      ...HELP_SECTIONS.map(([, id]) => id),
      ...Object.values(ADMIN_SECTIONS),
    ];
    expect(used.filter((id) => !anchors.has(id))).toEqual([]);
  });

  it('finds the part about each page, the most specific first', () => {
    expect(helpSection('/')).toBe('command-centre');
    expect(helpSection('/initiatives')).toBe('initiative-register');
    expect(helpSection('/initiatives/new')).toBe('add-initiative');
    expect(helpSection('/initiatives/abc-123')).toBe('initiative-page');
    expect(helpSection('/projects/p1/budget-bulk')).toBe('project-page');
    expect(helpSection('/indicators/bulk')).toBe('market-indicators');
    expect(helpSection('/plan/')).toBe('plan');
    expect(helpSection('/login')).toBe('signing-in');
    expect(helpSection('/admin', 'people')).toBe('users-and-roles');
    expect(helpSection('/admin', 'audit')).toBe('administration');
    expect(helpSection('/nowhere')).toBeUndefined();
    expect(helpHref('/risks')).toBe(`${GUIDE_PATH}#risks`);
    expect(helpHref('/nowhere')).toBe(GUIDE_PATH);
  });

  it('offers the guide for the page you are on, in a new tab', async () => {
    setSession(null);
    window.history.replaceState(null, '', '/risks');
    fakeApi({ signedIn: true, session: SESSION });
    render(<App />);
    const help = (
      await screen.findAllByRole('link', { name: /Help with this page/ })
    )[0];
    expect(help).toHaveAttribute('href', '/guide/index.html#risks');
    expect(help).toHaveAttribute('target', '_blank');

    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: /Account: Amara Bello/ }),
    );
    expect(
      await screen.findByRole('menuitem', { name: 'User guide' }),
    ).toHaveAttribute('href', '/guide/index.html#risks');
  });

  it('is on the sign-in page too', async () => {
    setSession(null);
    window.history.replaceState(null, '', '/login');
    fakeApi({ signedIn: false });
    render(<App />);
    await waitFor(() =>
      expect(
        screen.getByRole('link', { name: /Help with this page/ }),
      ).toHaveAttribute('href', '/guide/index.html#signing-in'),
    );
  });
});
