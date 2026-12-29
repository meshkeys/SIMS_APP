import type {
  InitiativeDetail,
  Role,
  SessionResponse,
  StrategyMap,
} from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { type FakeRoute, fakeApi, json, SESSION } from '@/test/fake-api';
import { DIG_004 } from '../initiative/initiative.fixture';
import { ITEMS, page } from '../initiatives/register.fixture';
import { IDS, MAP } from '../strategy/strategy.fixture';

const body = (init: RequestInit) => JSON.parse(String(init.body)) as unknown;

const ME = SESSION.session.membership.id;
const OTHER = {
  membershipId: '0192a1b2-c3d4-7e5f-8a9b-0c1d2e3f4b99',
  name: 'Kemi Adebayo',
  jobTitle: 'Chief People Officer',
};

/** A draft initiative under O1.1, with no work planned yet. */
const DRAFT: InitiativeDetail = {
  ...DIG_004,
  id: ITEMS[1]!.id,
  code: 'REV-011',
  title: 'Launch fee products',
  status: 'DRAFT',
  owner: { membershipId: ME, name: 'Amara Bello', jobTitle: null },
  sponsor: null,
  contributesTo: [
    {
      elementId: IDS.o11,
      code: 'O1.1',
      title: 'Grow non-interest income share',
      weight: 100,
      isPrimary: true,
    },
  ],
  milestones: [],
};

const MEMBER = {
  membershipId: ME,
  name: 'Amara Bello',
  email: 'amara@meridian.example',
  jobTitle: 'Head of Strategy',
  department: null,
  roles: ['STRATEGY_OFFICE' as const],
};

/** The same person, holding other roles. */
const as = (roles: Role[]): SessionResponse => ({
  ...SESSION,
  session: {
    ...SESSION.session,
    membership: { ...SESSION.session.membership, roles },
  },
});

/** O1.1 owned by me, O1.2 by someone else. */
const OWNED_MAP: StrategyMap = {
  ...MAP,
  elements: MAP.elements.map((e) =>
    e.id === IDS.o11
      ? {
          ...e,
          owner: { membershipId: ME, name: 'Amara Bello', jobTitle: null },
        }
      : e.id === IDS.o12
        ? { ...e, owner: OTHER }
        : e,
  ),
};

function renderPlan(
  path: string,
  options: {
    session?: SessionResponse;
    map?: StrategyMap;
    initiatives?: InitiativeDetail[];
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
  const map = options.map ?? MAP;
  const drafts = options.initiatives ?? [];
  const api = fakeApi({
    signedIn: true,
    session: options.session ?? SESSION,
    routes: {
      'GET /api/v1/plans/current/map': () => json(200, map),
      [`GET /api/v1/plans/${IDS.plan}/map`]: () => json(200, map),
      'GET /api/v1/members': () =>
        json(200, { items: [MEMBER], page: 1, pageSize: 50, total: 1 }),
      'GET /api/v1/onboarding': () => json(403, { code: 'FORBIDDEN' }),
      'GET /api/v1/initiatives': (_init, url) =>
        json(
          200,
          url.searchParams.get('tab') === 'pipeline' && drafts.length
            ? page(
                drafts.map((d) => ({ ...ITEMS[1]!, id: d.id, code: d.code })),
              )
            : page([]),
        ),
      ...Object.fromEntries(
        drafts.map((d) => [
          `GET /api/v1/initiatives/${d.id}`,
          () => json(200, d),
        ]),
      ),
      [`POST /api/v1/plans/${IDS.plan}/elements`]: record('element', {}, 201),
      'POST /api/v1/initiatives': record('initiative', {}, 201),
      ...options.routes,
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

const emptyBoxes = (name: RegExp) =>
  screen
    .getAllByRole('textbox', { name })
    .filter((box) => (box as HTMLInputElement).value === '');

beforeEach(() => setSession(null));

describe('Plan', () => {
  it('is in the sidebar, with the vision above the objectives under each pillar', async () => {
    const { container } = renderPlan('/plan');

    expect(
      await screen.findByRole('heading', { name: 'Revenue Diversification' }),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Plan' }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Plan' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      screen.getByText('To be the most trusted financial partner'),
    ).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Objectives' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lets the Strategy Office set how long the plan runs (slice 56g)', async () => {
    const { user, sent } = renderPlan('/plan', {
      routes: {
        [`PATCH /api/v1/plans/${IDS.plan}`]: (init) => {
          sent.push({ route: 'plan', body: body(init) });
          return json(200, {});
        },
      },
    });
    await screen.findByRole('heading', { name: 'Revenue Diversification' });
    expect(screen.getByText(/1 Jan 2024 – 31 Dec 2026/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Plan dates' }));
    const dialog = await screen.findByRole('dialog', { name: 'Plan dates' });
    const ends = within(dialog).getByLabelText(/^Ends/);
    await user.clear(ends);
    await user.type(ends, '2028-12-31');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save dates' }),
    );
    await waitFor(() =>
      expect(sent).toEqual([
        {
          route: 'plan',
          body: { startDate: '2024-01-01', endDate: '2028-12-31' },
        },
      ]),
    );
  });

  it('keeps the plan dates with the Strategy Office', async () => {
    renderPlan('/plan', { session: as(['EXECUTIVE_SPONSOR']), map: OWNED_MAP });
    await screen.findByRole('heading', { name: 'Revenue Diversification' });
    expect(
      screen.queryByRole('button', { name: 'Plan dates' }),
    ).not.toBeInTheDocument();
  });

  it('lets a head of unit add objectives under any pillar, and change only their own', async () => {
    const { user, sent } = renderPlan('/plan', {
      session: as(['EXECUTIVE_SPONSOR']),
      map: OWNED_MAP,
    });

    await screen.findByRole('heading', { name: 'Revenue Diversification' });
    const mine = screen.getByDisplayValue('Grow non-interest income share');
    const theirs = screen.getByDisplayValue(
      'Build the institutional client base',
    );
    expect(mine).not.toHaveAttribute('readonly');
    expect(theirs).toHaveAttribute('readonly');
    expect(screen.getByText('Yours')).toBeVisible();
    expect(screen.getByText('Owner: Kemi Adebayo')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /^Remove Build the institutional/ }),
    ).toBeNull();

    await user.type(
      emptyBoxes(/^Digital Transformation: Objective/)[0]!,
      'Move half of branch traffic online{Enter}',
    );
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      route: 'element',
      body: {
        title: 'Move half of branch traffic online',
        parentId: IDS.digital,
      },
    });
  });

  it('only lists the objectives for people who do not run a unit', async () => {
    renderPlan('/plan', { session: as(['TASK_OWNER']) });

    await screen.findByRole('heading', { name: 'Revenue Diversification' });
    expect(
      screen.getByDisplayValue('Grow non-interest income share'),
    ).toHaveAttribute('readonly');
    expect(
      screen.queryByRole('button', { name: 'Add another box' }),
    ).toBeNull();
    expect(screen.getByText(/ask yours to add one/)).toBeVisible();
  });

  it('adds initiatives as drafts under each objective', async () => {
    const { user, sent } = renderPlan('/plan?tab=initiatives', {
      session: as(['EXECUTIVE_SPONSOR']),
      initiatives: [DRAFT],
    });

    expect(
      await screen.findByDisplayValue('Launch fee products'),
    ).not.toHaveAttribute('readonly');
    expect(screen.getByText('Draft · Yours')).toBeVisible();
    const box = emptyBoxes(/^Grow non-interest income share: Initiative/)[0]!;
    await user.type(box, 'Open agency banking');
    await user.tab();

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      route: 'initiative',
      body: {
        title: 'Open agency banking',
        status: 'DRAFT',
        planId: IDS.plan,
        objectives: [{ elementId: IDS.o11, weight: 100, isPrimary: true }],
      },
    });
  });

  it('gives each task an owner, and a start and due date (slice 56g)', async () => {
    const withMilestone: InitiativeDetail = {
      ...DRAFT,
      milestones: [{ ...DIG_004.milestones[0]!, id: IDS.o21, tasks: [] }],
    };
    const { user, sent, container } = renderPlan('/plan?tab=tasks', {
      initiatives: [DRAFT],
      routes: {
        [`POST /api/v1/initiatives/${DRAFT.id}/milestones`]: (init) => {
          sent.push({ route: 'milestone', body: body(init) });
          return json(201, withMilestone);
        },
        [`POST /api/v1/milestones/${IDS.o21}/tasks`]: (init) => {
          sent.push({ route: 'task', body: body(init) });
          return json(201, withMilestone);
        },
      },
    });

    const card = within(
      await screen.findByRole('region', { name: /Launch fee products/ }),
    );
    expect(await axeViolations(container)).toEqual([]);
    await user.type(
      card.getByRole('textbox', { name: 'New task for Launch fee products' }),
      'Draft the product terms',
    );
    await user.selectOptions(
      card.getByRole('combobox', { name: 'Owner of the new task' }),
      'Amara Bello',
    );
    await user.type(
      card.getByLabelText('Start date of the new task'),
      '2027-01-04',
    );
    await user.type(
      card.getByLabelText('Due date of the new task'),
      '2027-02-15',
    );
    await user.click(card.getByRole('button', { name: 'Add task' }));

    await waitFor(() => expect(sent).toHaveLength(2));
    // The first task starts the initiative's first milestone.
    expect(sent).toEqual([
      {
        route: 'milestone',
        body: { title: 'Delivery', weight: 1, baselineDate: '2027-02-15' },
      },
      {
        route: 'task',
        body: {
          title: 'Draft the product terms',
          assigneeId: ME,
          assigneeInvitationId: null,
          startDate: '2027-01-04',
          dueDate: '2027-02-15',
        },
      },
    ]);
  });

  it('gives a task to someone invited who has not joined yet', async () => {
    const withMilestone: InitiativeDetail = {
      ...DRAFT,
      milestones: [{ ...DIG_004.milestones[0]!, id: IDS.o21, tasks: [] }],
    };
    const invitationId = '0192a1b2-c3d4-7e5f-8a9b-000000000777';
    const { user, sent } = renderPlan('/plan?tab=tasks', {
      initiatives: [withMilestone],
      routes: {
        'GET /api/v1/members/invited': () =>
          json(200, [
            {
              invitationId,
              name: 'Ngozi Eze',
              email: 'ngozi@meridian.example',
              jobTitle: null,
              roles: ['TASK_OWNER'],
            },
          ]),
        [`POST /api/v1/milestones/${IDS.o21}/tasks`]: (init) => {
          sent.push({ route: 'task', body: body(init) });
          return json(201, withMilestone);
        },
      },
    });

    const card = within(
      await screen.findByRole('region', { name: /Launch fee products/ }),
    );
    expect(
      screen.getByText(/People you have invited who have not joined yet/),
    ).toBeVisible();
    await user.type(
      card.getByRole('textbox', { name: 'New task for Launch fee products' }),
      'Map the customer journey',
    );
    await user.selectOptions(
      card.getByRole('combobox', { name: 'Owner of the new task' }),
      await card.findByRole('option', { name: 'Ngozi Eze (invited)' }),
    );
    await user.click(card.getByRole('button', { name: 'Add task' }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      route: 'task',
      body: {
        title: 'Map the customer journey',
        assigneeId: null,
        assigneeInvitationId: invitationId,
        startDate: null,
        dueDate: null,
      },
    });
  });

  it('shows heads of unit only the initiatives they own or sponsor in tasks', async () => {
    renderPlan('/plan?tab=tasks', {
      session: as(['EXECUTIVE_SPONSOR']),
      initiatives: [{ ...DRAFT, owner: OTHER }],
    });

    expect(
      await screen.findByText(/You have no initiatives to plan yet/),
    ).toBeVisible();
    expect(
      screen.queryByRole('region', { name: /Launch fee products/ }),
    ).toBeNull();
  });
});
