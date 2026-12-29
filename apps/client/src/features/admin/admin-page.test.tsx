import type { RulesetsOverview } from '@sims/contracts';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json, SESSION } from '@/test/fake-api';
import { IMPACT, OVERVIEW, PENDING } from './admin.fixture';

type Role = (typeof SESSION.session.membership.roles)[number];

function renderAdmin(
  options: { path?: string; roles?: Role[]; overview?: RulesetsOverview } = {},
) {
  window.history.replaceState(null, '', options.path ?? '/admin');
  const sent: { route: string; body: unknown }[] = [];
  const api = fakeApi({
    signedIn: true,
    session: options.roles
      ? {
          ...SESSION,
          session: {
            ...SESSION.session,
            membership: { ...SESSION.session.membership, roles: options.roles },
          },
        }
      : undefined,
    routes: {
      'GET /api/v1/rulesets': () => json(200, options.overview ?? OVERVIEW),
      'POST /api/v1/rulesets/preview': (init) => {
        sent.push({ route: 'preview', body: JSON.parse(String(init.body)) });
        return json(200, IMPACT);
      },
      'POST /api/v1/rulesets': (init) => {
        sent.push({ route: 'propose', body: JSON.parse(String(init.body)) });
        return json(201, { ...PENDING, changes: IMPACT.changes });
      },
      [`POST /api/v1/rulesets/${PENDING.id}/withdraw`]: () => {
        sent.push({ route: 'withdraw', body: null });
        return json(200, {
          ...PENDING,
          status: 'REJECTED',
          can: { withdraw: false },
        });
      },
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

const slider = (name: string) =>
  screen.getByRole('slider', { name: new RegExp(`^${name}`) });

beforeEach(() => setSession(null));

describe('Administration: rules', () => {
  it('shows the live RAG and health rules', async () => {
    const { container } = renderAdmin();

    expect(
      await screen.findByText('Ruleset v4 · approved 12 Jan 2026'),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Administration' }),
    ).toBeVisible();
    expect(slider('Green up to')).toHaveValue('5');
    expect(slider('Amber up to')).toHaveValue('15');
    expect(
      screen.getByRole('checkbox', {
        name: /An overdue critical milestone forces Red/,
      }),
    ).toBeChecked();
    expect(
      screen.getByRole('spinbutton', { name: 'Manual overrides expire after' }),
    ).toHaveValue(30);
    expect(
      screen.getByRole('combobox', { name: 'Who can override' }),
    ).toHaveDisplayValue('Head of unit (executive sponsor) or above');
    // Nothing changed yet, so nothing to propose.
    expect(
      screen.queryByRole('region', { name: 'Proposed changes' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /RAG & health rules/ }),
    ).toHaveAttribute('aria-current', 'page');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('previews a change on today’s portfolio and proposes it for approval', async () => {
    const { user, sent } = renderAdmin();
    await screen.findByText('Ruleset v4 · approved 12 Jan 2026');

    fireEvent.change(slider('Green up to'), { target: { value: '10' } });

    const panel = await screen.findByRole('region', {
      name: 'Proposed changes',
    });
    expect(within(panel).getByText('Green up to: 5 pp → 10 pp')).toBeVisible();
    const impact = await within(panel).findByRole('region', {
      name: /Impact on today/,
    });
    expect(
      within(impact).getByRole('row', { name: /Live rules 21 7 4 0/ }),
    ).toBeVisible();
    expect(
      within(impact).getByRole('row', { name: /Proposed 23 5 4 0/ }),
    ).toBeVisible();
    expect(within(impact).getByText(/Payment Switch Upgrade/)).toBeVisible();
    expect(sent.find((s) => s.route === 'preview')).toMatchObject({
      body: { config: { rag: { greenMaxPpBehind: 10, amberMaxPpBehind: 15 } } },
    });

    const propose = within(panel).getByRole('button', {
      name: 'Propose for approval',
    });
    expect(propose).toBeDisabled();
    await user.type(
      within(panel).getByRole('textbox', { name: /Why change the rules/ }),
      'Align Green with the FY2027 tolerance.',
    );
    await user.click(propose);

    expect(
      await screen.findByText(
        'Version 5 was sent to the MD/CEO for approval. It takes effect once approved.',
      ),
    ).toBeVisible();
    expect(sent.find((s) => s.route === 'propose')).toMatchObject({
      body: {
        config: { rag: { greenMaxPpBehind: 10 } },
        changeSummary: 'Align Green with the FY2027 tolerance.',
      },
    });
  });

  it('checks the rules with the same schema as the server', async () => {
    const { sent } = renderAdmin();
    await screen.findByText('Ruleset v4 · approved 12 Jan 2026');

    fireEvent.change(slider('Amber up to'), { target: { value: '3' } });

    expect(
      await screen.findByText(
        'The Amber limit must be greater than the Green limit',
      ),
    ).toBeVisible();
    const panel = screen.getByRole('region', { name: 'Proposed changes' });
    expect(
      within(panel).getByText(
        'Fix the highlighted settings to see their impact.',
      ),
    ).toBeVisible();
    expect(
      within(panel).getByRole('button', { name: 'Propose for approval' }),
    ).toBeDisabled();
    expect(sent.filter((s) => s.route === 'preview')).toEqual([]);
  });

  it('discards edits back to the live rules', async () => {
    const { user } = renderAdmin();
    await screen.findByText('Ruleset v4 · approved 12 Jan 2026');
    await user.click(
      screen.getByRole('checkbox', { name: /A missed update makes health/ }),
    );
    const panel = await screen.findByRole('region', {
      name: 'Proposed changes',
    });
    expect(
      within(panel).getByText('Missed update makes health Unknown: on → off'),
    ).toBeVisible();

    await user.click(
      within(panel).getByRole('button', { name: 'Discard changes' }),
    );
    expect(
      screen.queryByRole('region', { name: 'Proposed changes' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: /A missed update makes health/ }),
    ).toBeChecked();
  });
});

describe('Administration: ladder, cycle and versions', () => {
  it('edits the escalation ladder', async () => {
    const { user } = renderAdmin({ path: '/admin?section=escalation' });
    const days = await screen.findByRole('spinbutton', {
      name: 'Level 2 arrives after days',
    });
    await user.clear(days);
    await user.type(days, '10');
    await user.click(screen.getByRole('button', { name: 'Add a level' }));
    expect(screen.getByRole('textbox', { name: 'Level 5 name' })).toHaveValue(
      'New level',
    );

    const panel = screen.getByRole('region', { name: 'Proposed changes' });
    expect(
      within(panel).getByText(
        /^Escalation ladder: .*after 10 days.*L5 New level/,
      ),
    ).toBeVisible();
  });

  it('sets who approves changes, by size (decision rights)', async () => {
    const { user, container } = renderAdmin({
      path: '/admin?section=rights',
    });
    expect(
      await screen.findByText(
        'Sponsor up to 10%; MD/CEO up to 25%, Board above.',
      ),
    ).toBeVisible();
    const amount = screen.getByRole('spinbutton', {
      name: 'Sponsor: and up to (NGN)',
    });
    expect(amount).toHaveValue(null);
    await user.type(amount, '50000000');
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Approved by' }),
      'MD/CEO',
    );
    const panel = screen.getByRole('region', { name: 'Proposed changes' });
    expect(
      within(panel).getByText(
        'Budget changes: Sponsor up to 10%; MD/CEO up to 25%, Board above → Sponsor up to 10% and 50,000,000; MD/CEO up to 25%, Board above',
      ),
    ).toBeVisible();
    expect(
      within(panel).getByText('Scope changes: Executive sponsor → MD/CEO'),
    ).toBeVisible();

    // The MD/CEO cannot have less than the sponsor.
    const ceoDays = screen.getByRole('spinbutton', {
      name: 'MD/CEO: up to (days later)',
    });
    await user.clear(ceoDays);
    await user.type(ceoDays, '10');
    expect(
      await screen.findByText(
        "The MD/CEO's limit must be at least the sponsor's",
      ),
    ).toBeVisible();
    // Empty means no limit: nothing goes to the Board.
    await user.clear(ceoDays);
    expect(
      await screen.findByText(
        'Sponsor up to 30 days later; MD/CEO above that.',
      ),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('sets how much a project approver decides before the MD/CEO', async () => {
    const { user } = renderAdmin({ path: '/admin?section=rights' });
    expect(
      await screen.findByText(
        /^Project approver up to 10% of the project’s budget; MD\/CEO above\./,
      ),
    ).toBeVisible();
    const pct = screen.getByRole('spinbutton', {
      name: 'Approver: up to (% of the project’s budget)',
    });
    await user.clear(pct);
    await user.type(pct, '15');
    const panel = screen.getByRole('region', { name: 'Proposed changes' });
    expect(
      within(panel).getByText(
        'Project resource requests: Project approver up to 10% of the project’s budget; MD/CEO above → Project approver up to 15% of the project’s budget; MD/CEO above',
      ),
    ).toBeVisible();
  });

  it('sets how the Board reviews and how fast management answers it', async () => {
    const { user, container } = renderAdmin({
      path: '/admin?section=oversight',
    });
    const rhythm = await screen.findByRole('combobox', {
      name: 'The Board reviews',
    });
    expect(rhythm).toHaveValue('QUARTERLY');
    await user.selectOptions(rhythm, 'Every six months');
    const questions = screen.getByRole('spinbutton', {
      name: /Answer a question within/,
    });
    expect(questions).toHaveValue(14);
    await user.clear(questions);
    await user.type(questions, '10');
    await user.click(
      screen.getByRole('checkbox', {
        name: 'Group executives looking in from the parent company',
      }),
    );
    expect(
      screen.getByRole('checkbox', { name: /The Board, this company/ }),
    ).toBeDisabled();

    const panel = screen.getByRole('region', { name: 'Proposed changes' });
    expect(
      within(panel).getByText(
        'Board reviews: every quarter → every six months',
      ),
    ).toBeVisible();
    expect(
      within(panel).getByText(
        'Answer a board question within: 14 days → 10 days',
      ),
    ).toBeVisible();
    expect(
      within(panel).getByText('Group executives may intervene: yes → no'),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lets owners report every two weeks, with stages sharing days (slice 56g)', async () => {
    const { user } = renderAdmin({ path: '/admin?section=cycle' });
    const cadence = await screen.findByRole('combobox', {
      name: 'Owners report',
    });
    await user.selectOptions(cadence, 'Every two weeks');
    // Strategy Office review starting on submission's last day is allowed.
    const reviewFrom = screen.getAllByRole('spinbutton', {
      name: 'From day',
    })[1]!;
    await user.clear(reviewFrom);
    await user.type(reviewFrom, '3');
    const panel = screen.getByRole('region', { name: 'Proposed changes' });
    expect(
      within(panel).getByText(
        /^Reporting cycle: every month; .* → every two weeks; /,
      ),
    ).toBeVisible();
    expect(screen.queryByText(/without overlapping/)).not.toBeInTheDocument();
  });

  it('sets who checks an update, in order (slice 56e2)', async () => {
    const { user, container } = renderAdmin({ path: '/admin?section=cycle' });
    const card = await screen.findByRole('region', {
      name: 'Who checks an update',
    });
    const lineManager = within(card).getByRole('checkbox', {
      name: 'Line managers check their people’s updates first',
    });
    const sponsor = within(card).getByRole('checkbox', {
      name: 'Sponsors confirm verified updates',
    });
    expect(lineManager).not.toBeChecked();
    expect(sponsor).toBeChecked();
    expect(
      within(card).getByText('The Strategy Office verifies (always)'),
    ).toBeVisible();
    await user.click(lineManager);
    await user.click(sponsor);

    const panel = screen.getByRole('region', { name: 'Proposed changes' });
    expect(
      within(panel).getByText('Line manager checks an update first: no → yes'),
    ).toBeVisible();
    expect(
      within(panel).getByText('Sponsor confirms an update: yes → no'),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('keeps stages in order', async () => {
    const { user } = renderAdmin({ path: '/admin?section=cycle' });
    // Strategy Office review (from day 4) cannot start before owners do.
    const submitFrom = (
      await screen.findAllByRole('spinbutton', { name: 'From day' })
    )[0]!;
    await user.clear(submitFrom);
    await user.type(submitFrom, '5');
    expect(
      await screen.findByText('A stage cannot start before the one before it'),
    ).toBeVisible();
  });

  it('lists every version with who proposed and approved it', async () => {
    renderAdmin({ path: '/admin?section=versions' });
    const versions = await screen.findByRole('region', {
      name: 'Rule versions',
    });
    expect(within(versions).getByText('Version 4')).toBeVisible();
    expect(within(versions).getByText('Active')).toBeVisible();
    expect(
      within(versions).getByText(
        'Proposed by Amara Bello · approved by Adaeze Okafor · in force from 12 Jan 2026',
      ),
    ).toBeVisible();
    expect(within(versions).getByText('Superseded')).toBeVisible();
  });
});

describe('Administration: who can do what', () => {
  it('locks editing while a proposal waits, and lets the Strategy Office withdraw it', async () => {
    const { user, sent } = renderAdmin({
      overview: { ...OVERVIEW, pending: PENDING },
    });
    expect(
      await screen.findByText('Version 5 is waiting for MD/CEO approval'),
    ).toBeVisible();
    expect(
      screen.getByText('Overrides expire after: 30 days → 45 days'),
    ).toBeVisible();
    expect(slider('Green up to')).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Withdraw proposal' }));
    await waitFor(() => expect(sent.map((s) => s.route)).toContain('withdraw'));
  });

  it('links back to the strategy set-up, for those who set up the workspace', async () => {
    renderAdmin();
    const menu = await screen.findByRole('navigation', {
      name: 'Administration sections',
    });
    expect(
      within(menu).getByRole('link', { name: /Strategy set-up/ }),
    ).toHaveAttribute('href', '/setup?step=2');
  });

  it('shows the MD/CEO the rules read-only', async () => {
    renderAdmin({
      roles: ['CEO'],
      overview: { ...OVERVIEW, can: { propose: false } },
    });
    expect(
      await screen.findByText(/The Strategy Office proposes rule changes/),
    ).toBeVisible();
    expect(slider('Green up to')).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Administration' })).toBeVisible();
    expect(
      screen.queryByRole('link', { name: /Strategy set-up/ }),
    ).not.toBeInTheDocument();
  });

  it('keeps Administration out of the menu for everyone else', async () => {
    window.history.replaceState(null, '', '/');
    fakeApi({
      signedIn: true,
      session: {
        ...SESSION,
        session: {
          ...SESSION.session,
          membership: {
            ...SESSION.session.membership,
            roles: ['INITIATIVE_OWNER'],
          },
        },
      },
    });
    render(<App />);
    expect(
      await screen.findByRole('link', { name: 'Command Centre' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('link', { name: 'Administration' }),
    ).not.toBeInTheDocument();
  });
});
