import type { OnboardingState, SessionResponse } from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { type FakeRoute, fakeApi, json, SESSION } from '@/test/fake-api';
import { page } from '../initiatives/register.fixture';
import { IDS, MAP } from '../strategy/strategy.fixture';
import { AFTER_SIGNUP, SETUP_SESSION, WITH_PLAN } from './setup.fixture';

const body = (init: RequestInit) => JSON.parse(String(init.body)) as unknown;

const ORDER = ['organisation', 'vision', 'pillars', 'team'];

function renderSetup(
  path: string,
  options: {
    state?: OnboardingState;
    session?: SessionResponse;
    routes?: Record<string, FakeRoute>;
  } = {},
) {
  setSession(null);
  window.history.replaceState(null, '', path);
  const sent: { route: string; body: unknown }[] = [];
  const record =
    (route: string, response: unknown, status = 200): FakeRoute =>
    (init) => {
      sent.push({ route, body: init.body ? body(init) : null });
      return json(status, response);
    };
  const current = options.state ?? AFTER_SIGNUP;
  const api = fakeApi({
    signedIn: true,
    session: options.session ?? SETUP_SESSION,
    routes: {
      'GET /api/v1/onboarding': () => json(200, current),
      [`GET /api/v1/plans/${IDS.plan}/map`]: () => json(200, MAP),
      'GET /api/v1/plans/current/map': () => json(200, MAP),
      'GET /api/v1/invitations': () => json(200, []),
      'GET /api/v1/initiatives': () => json(200, page([])),
      'PUT /api/v1/onboarding/organisation': record('organisation', {
        ...AFTER_SIGNUP,
        step: 1,
      }),
      'PUT /api/v1/onboarding/vision': record('vision', {
        ...WITH_PLAN,
        step: 2,
      }),
      'PUT /api/v1/onboarding/framework': record('framework', WITH_PLAN),
      'PUT /api/v1/onboarding/progress': (init) => {
        const { step } = body(init) as { step: string };
        sent.push({ route: 'progress', body: { step } });
        return json(200, {
          ...current,
          step: Math.max(current.step, ORDER.indexOf(step) + 1),
        });
      },
      [`POST /api/v1/plans/${IDS.plan}/elements`]: record('element', {}, 201),
      [`PATCH /api/v1/elements/${IDS.revenue}`]: record('rename', {}),
      ...options.routes,
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

/** The empty boxes of a list, in order, by the name its boxes share. */
const emptyBoxes = (name: RegExp) =>
  screen
    .getAllByRole('textbox', { name })
    .filter((box) => (box as HTMLInputElement).value === '');

beforeEach(() => setSession(null));

describe('Workspace set-up', () => {
  it('opens for a new workspace on the vision, after the organisation', async () => {
    const { container } = renderSetup('/');

    expect(
      await screen.findByRole('heading', {
        name: 'Where is your organisation going?',
      }),
    ).toBeVisible();
    expect(window.location.pathname).toBe('/setup');
    expect(screen.getByText('Step 2 of 4')).toBeVisible();
    const steps = within(
      screen.getByRole('navigation', { name: 'Set-up steps' }),
    );
    expect(steps.getByRole('link', { name: /Organisation/ })).toHaveTextContent(
      '(saved)',
    );
    expect(
      steps.getByText('Vision').closest('span[aria-current]'),
    ).toHaveAttribute('aria-current', 'step');
    // Later steps open once the ones before are saved.
    expect(steps.queryByRole('link', { name: /Strategic pillars/ })).toBeNull();
    // The vision comes first on the page; the plan period is filled in.
    expect(screen.getAllByRole('textbox')[0]).toHaveAccessibleName(/Vision/);
    expect(
      (screen.getByRole('textbox', { name: /Plan name/ }) as HTMLInputElement)
        .value,
    ).toMatch(/^Strategic plan \d{4}–\d{4}$/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lets other roles use the workspace while it is set up', async () => {
    renderSetup('/', {
      session: {
        ...SETUP_SESSION,
        session: {
          ...SETUP_SESSION.session,
          membership: {
            ...SETUP_SESSION.session.membership,
            roles: ['INITIATIVE_OWNER'],
          },
        },
      },
    });

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(
      screen.queryByRole('heading', {
        name: 'Where is your organisation going?',
      }),
    ).toBeNull();
  });

  it('saves the vision, which creates the plan, then asks for the pillars', async () => {
    const { user, sent } = renderSetup('/setup');

    await user.type(
      await screen.findByRole('textbox', { name: /Vision/ }),
      'The most trusted financial partner',
    );
    await user.type(
      screen.getByRole('textbox', { name: /Values/ }),
      'Integrity{Enter}Service',
    );
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(
      await screen.findByRole('heading', { name: 'Your pillars' }),
    ).toBeVisible();
    expect(sent[0]).toMatchObject({
      route: 'vision',
      body: {
        vision: 'The most trusted financial partner',
        mission: null,
        values: ['Integrity', 'Service'],
        aspiration: null,
      },
    });
  });

  it('fills the pillars one box each, saving each box as it is left', async () => {
    const { user, sent, container } = renderSetup('/setup?step=3', {
      state: {
        ...WITH_PLAN,
        plan: { ...WITH_PLAN.plan!, vision: 'The most trusted partner' },
      },
    });

    // Existing pillars fill the first boxes; there are six boxes at least.
    expect(
      await screen.findByRole('textbox', { name: 'Pillar 1' }),
    ).toHaveValue('Revenue Diversification');
    expect(
      screen.getAllByRole('textbox', { name: /^Pillar \d$/ }),
    ).toHaveLength(6);
    expect(screen.getByText('The most trusted partner')).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    // Typing in an empty box and leaving it adds a pillar.
    await user.type(emptyBoxes(/^Pillar \d$/)[0]!, 'Sustainability');
    await user.tab();
    // Changing a pillar's name renames it.
    const first = screen.getByRole('textbox', { name: 'Pillar 1' });
    await user.clear(first);
    await user.type(first, 'Revenue growth{Enter}');
    // An example adds itself.
    await user.click(
      screen.getByRole('button', { name: 'Operational excellence' }),
    );

    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent).toEqual([
      { route: 'element', body: { title: 'Sustainability' } },
      { route: 'rename', body: { title: 'Revenue growth' } },
      { route: 'element', body: { title: 'Operational excellence' } },
    ]);

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() =>
      expect(sent.at(-1)).toEqual({
        route: 'progress',
        body: { step: 'pillars' },
      }),
    );
  });

  it('lets the organisation use its own words for the levels', async () => {
    const { user, sent } = renderSetup('/setup?step=3', { state: WITH_PLAN });

    await user.click(await screen.findByText('Use different words?'));
    const top = screen.getByRole('textbox', {
      name: 'Instead of “Strategic pillar”',
    });
    await user.clear(top);
    await user.type(top, 'Theme');
    await user.click(screen.getByRole('button', { name: 'Save the words' }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      route: 'framework',
      body: {
        template: 'STRATEGIC_PILLARS',
        levels: [
          { id: IDS.pillarLevel, label: 'Theme', pluralLabel: 'Themes' },
          { id: IDS.objectiveLevel, label: 'Objective' },
        ],
      },
    });
  });

  it('refuses to name the pillars after one of them, or with a number', async () => {
    const { user, sent } = renderSetup('/setup?step=3', { state: WITH_PLAN });

    await user.click(await screen.findByText('Use different words?'));
    const top = screen.getByRole('textbox', {
      name: 'Instead of “Strategic pillar”',
    });
    const save = screen.getByRole('button', { name: 'Save the words' });

    await user.clear(top);
    await user.type(top, 'revenue diversification');
    expect(
      screen.getByText(/“revenue diversification” is one of your pillars/),
    ).toBeVisible();
    expect(save).toBeDisabled();

    await user.clear(top);
    await user.type(top, 'Strategic pillar 1');
    expect(screen.getByText(/Leave the number out/)).toBeVisible();
    expect(save).toBeDisabled();
    expect(sent).toEqual([]);
  });

  it('invites the heads of unit, then finishes set-up and opens the plan', async () => {
    let finished = false;
    const { user, sent, container } = renderSetup('/setup?step=4', {
      state: { ...WITH_PLAN, step: 3 },
      routes: {
        'POST /api/v1/invitations': (init) => {
          sent.push({ route: 'invite', body: body(init) });
          return json(201, {
            id: IDS.o11,
            email: 'tunde@meridian.example',
            roles: ['EXECUTIVE_SPONSOR'],
            jobTitle: null,
            departmentId: null,
            status: 'PENDING',
            invitedBy: { id: IDS.o12, name: 'Amara Bello' },
            createdAt: '2026-10-20T09:00:00.000Z',
            expiresAt: '2026-10-27T09:00:00.000Z',
            acceptedAt: null,
            revokedAt: null,
            emailDelivered: true,
          });
        },
        'POST /api/v1/onboarding/complete': () => {
          finished = true;
          return json(200, {
            ...WITH_PLAN,
            status: 'ACTIVE',
            step: 4,
            canComplete: false,
          });
        },
        // Once finished, the refreshed session says so.
        'POST /api/v1/auth/refresh': () =>
          json(200, finished ? SESSION : SETUP_SESSION),
      },
    });

    expect(
      await screen.findByRole('heading', { name: 'Invite your heads of unit' }),
    ).toBeVisible();
    expect(screen.getByText('Step 4 of 4')).toBeVisible();
    // Heads of unit is the role suggested.
    expect(
      screen.getByRole('checkbox', { name: /Head of unit/ }),
    ).toBeChecked();
    expect(await axeViolations(container)).toEqual([]);

    await user.type(
      screen.getByRole('textbox', { name: /Work email/ }),
      'tunde@meridian.example',
    );
    await user.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(
      await screen.findByText('Invitation sent to tunde@meridian.example.'),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Finish set-up' }));
    await waitFor(() => expect(window.location.pathname).toBe('/plan'));
    expect(finished).toBe(true);
    expect(sent.map((s) => s.route)).toEqual(['invite', 'progress']);
    expect(sent[0]!.body).toEqual({
      email: 'tunde@meridian.example',
      roles: ['EXECUTIVE_SPONSOR'],
    });
  });

  it('saves and signs out with "Save and finish later"', async () => {
    const { user, sent, calls } = renderSetup('/setup?step=1');

    await user.click(
      await screen.findByRole('button', { name: 'Save and finish later' }),
    );

    await waitFor(() => expect(window.location.pathname).toBe('/login'));
    expect(sent.map((s) => s.route)).toEqual(['organisation']);
    expect(calls).toContain('POST /api/v1/auth/logout');
  });

  it('reopens the strategy steps after go-live, from Administration', async () => {
    const live: OnboardingState = {
      ...WITH_PLAN,
      status: 'ACTIVE',
      step: 4,
      canComplete: false,
    };
    // Only the vision and pillars reopen: asking for the team shows the vision.
    const { user, sent, container } = renderSetup('/setup?step=4', {
      session: SESSION,
      state: live,
      routes: {
        'PUT /api/v1/onboarding/vision': (init) => {
          sent.push({ route: 'vision', body: body(init) });
          return json(200, live);
        },
      },
    });

    expect(
      await screen.findByRole('heading', {
        name: 'Where is your organisation going?',
      }),
    ).toBeVisible();
    expect(screen.getByText('· Update your strategy')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to the app' })).toBeVisible();
    expect(screen.queryByText(/Step \d of 4/)).toBeNull();
    const steps = within(
      screen.getByRole('navigation', { name: 'Set-up steps' }),
    );
    expect(steps.getAllByRole('listitem')).toHaveLength(2);
    expect(steps.queryByText('Your team')).toBeNull();
    expect(
      steps.getByRole('link', { name: /Strategic pillars/ }),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(window.location.pathname).toBe('/strategy'));
    expect(sent.map((s) => s.route)).toEqual(['vision']);
  });
});
