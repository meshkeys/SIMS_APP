import type {
  PeriodSummary,
  UpdateForm,
  UpdateListItem,
} from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json, SESSION } from '@/test/fake-api';
import { DIG_004, FORM, PERIOD_ID, REV_005 } from './updates.fixture';

const PERIOD: PeriodSummary = {
  id: PERIOD_ID,
  name: 'October 2026',
  status: 'STRATEGY_REVIEW',
  cadence: 'MONTHLY',
  startDate: '2026-10-01',
  endDate: '2026-10-31',
  deadlines: {
    submissionOpensAt: null,
    submissionDueAt: '2026-10-10T16:00:00.000Z',
    strategyReviewDueAt: '2026-10-14T16:00:00.000Z',
    sponsorReviewDueAt: null,
    reportIssueDueAt: null,
  },
  lockedAt: null,
  reviewLine: { lineManagerFirst: false, sponsorConfirms: true },
  cycleDay: { day: 4, of: 8 },
  counts: {
    owed: 2,
    in: 2,
    outstanding: 0,
    drafts: 0,
    awaitingLineManager: 0,
    awaitingVerification: 1,
    challenged: 0,
    awaitingSponsor: 1,
    approved: 0,
  },
};

const listItem = (
  initiativeId: string,
  code: string,
  title: string,
  status: UpdateListItem['status'],
): UpdateListItem => ({
  updateId: `${initiativeId.slice(0, -3)}999`,
  initiativeId,
  code,
  title,
  owner: {
    membershipId: '0192a1b2-c3d4-7e5f-8a9b-000000000901',
    name: 'Hassan Danjuma',
    jobTitle: 'Head, Digital Business',
  },
  status,
  claimedProgress: 65,
  verifiedProgress: status === 'REVIEWED' ? 60 : null,
  plannedProgress: 74,
  submittedAt: '2026-10-09T15:00:00.000Z',
  lineManager: null,
  awaitingLineManager: false,
  evidenceFlags: status === 'SUBMITTED' ? 1 : 0,
});

const QUEUE = [
  listItem(
    DIG_004,
    'DIG-004',
    'Launch Digital Investment Platform',
    'SUBMITTED',
  ),
  {
    ...listItem(REV_005, 'REV-005', 'Bancassurance Product Bundle', 'REVIEWED'),
    updateId: '0192a1b2-c3d4-7e5f-8a9b-000000000998',
  },
];

/** DIG-004 as submitted: claims 85 / 44 / 0, waiting for the Strategy Office. */
const SUBMITTED: UpdateForm = {
  ...FORM,
  update: {
    ...FORM.update!,
    status: 'SUBMITTED',
    claimedProgress: 65,
    submittedAt: '2026-10-09T15:00:00.000Z',
    progressNarrative: 'Integration testing started.',
  },
  lines: FORM.lines.map((l, i) =>
    l.locked ? l : { ...l, claimed: [85, 44, 0][i - 1]! },
  ),
  can: {
    edit: false,
    submit: false,
    endorse: false,
    verify: true,
    challenge: true,
    approve: false,
    comment: true,
  },
};

type Role = (typeof SESSION.session.membership.roles)[number];

function renderReviews(
  options: {
    roles?: Role[];
    form?: UpdateForm;
    path?: string;
    queue?: UpdateListItem[];
    period?: PeriodSummary | null;
    /** Every period, newest first; defaults to just `period`. */
    periods?: PeriodSummary[];
    routes?: Record<string, (init: RequestInit) => Response>;
  } = {},
) {
  window.history.replaceState(null, '', options.path ?? '/reviews');
  const sent: { route: string; body: unknown }[] = [];
  const base = `/api/v1/periods/${PERIOD_ID}/updates/${DIG_004}`;
  const record =
    (route: string, status: NonNullable<UpdateForm['update']>['status']) =>
    (init: RequestInit) => {
      sent.push({ route, body: JSON.parse(String(init.body)) });
      const form = options.form ?? SUBMITTED;
      return json(200, {
        ...form,
        update: { ...form.update!, status },
        can: {
          ...form.can,
          endorse: false,
          verify: false,
          challenge: false,
          approve: false,
        },
      } satisfies UpdateForm);
    };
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
      ...options.routes,
      'GET /api/v1/periods': () => {
        const one = 'period' in options ? options.period : PERIOD;
        return json(200, options.periods ?? (one ? [one] : []));
      },
      [`GET /api/v1/periods/${PERIOD_ID}/updates`]: () =>
        json(200, options.queue ?? QUEUE),
      [`POST ${base}/endorse`]: record('endorse', 'SUBMITTED'),
      [`GET ${base}`]: () => json(200, options.form ?? SUBMITTED),
      [`POST ${base}/verify`]: record('verify', 'REVIEWED'),
      [`POST ${base}/challenge`]: record('challenge', 'CHALLENGED'),
      [`POST ${base}/approve`]: record('approve', 'APPROVED'),
      [`POST ${base}/comments`]: (init) => {
        sent.push({ route: 'comment', body: JSON.parse(String(init.body)) });
        return json(201, {
          ...(options.form ?? SUBMITTED),
          comments: [
            {
              id: '0192a1b2-c3d4-7e5f-8a9b-000000000990',
              parentId: null,
              kind: 'COMMENT',
              body: 'Please attach the test report.',
              author: {
                membershipId: SESSION.session.membership.id,
                name: 'Amara Bello',
                jobTitle: 'Head, Strategy Office',
              },
              at: '2026-10-12T09:00:00.000Z',
            },
          ],
        } satisfies UpdateForm);
      },
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

beforeEach(() => setSession(null));

describe('Running the cycle (slice 56f)', () => {
  it('moves the cycle to its next stage', async () => {
    const advanced: string[] = [];
    const { user } = renderReviews({
      routes: {
        [`POST /api/v1/periods/${PERIOD_ID}/advance`]: () => {
          advanced.push('advance');
          return json(200, { ...PERIOD, status: 'SPONSOR_REVIEW' });
        },
      },
    });
    await user.click(
      await screen.findByRole('button', { name: 'Move to sponsor review' }),
    );
    await waitFor(() => expect(advanced).toEqual(['advance']));
  });

  it('names the updates that stop a lock, and can approve those with the sponsor', async () => {
    const bodies: unknown[] = [];
    const { user } = renderReviews({
      period: { ...PERIOD, status: 'SPONSOR_REVIEW' },
      routes: {
        [`POST /api/v1/periods/${PERIOD_ID}/lock`]: (init) => {
          bodies.push(JSON.parse(String(init.body)));
          return json(409, {
            type: 'about:blank',
            title: 'Conflict',
            status: 409,
            code: 'UPDATES_PENDING',
            detail: 'Some updates are not finished.',
            instance: `/api/v1/periods/${PERIOD_ID}/lock`,
            errors: [
              {
                path: 'DIG-004',
                message: 'Submitted, awaiting Strategy Office verification',
                code: 'SUBMITTED',
              },
            ],
          });
        },
      },
    });
    await user.click(
      await screen.findByRole('button', { name: 'Lock the period…' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Lock October 2026',
    });
    await user.click(
      within(dialog).getByRole('checkbox', {
        name: /Approve the update still waiting for the sponsor/,
      }),
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Lock the period' }),
    );
    expect(
      await within(dialog).findByText('Some updates are not finished.'),
    ).toBeVisible();
    expect(
      within(dialog).getByText(/awaiting Strategy Office verification/),
    ).toBeVisible();
    // Then locks anyway, leaving the unfinished one as it is (slice 56g).
    await user.click(
      within(dialog).getByRole('checkbox', {
        name: /Lock even though one update is not finished/,
      }),
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Lock the period' }),
    );
    await waitFor(() =>
      expect(bodies).toEqual([
        { approveAwaitingSponsor: true, lockUnfinished: false },
        { approveAwaitingSponsor: true, lockUnfinished: true },
      ]),
    );
  });

  it('opens the next cycle on the dates suggested from the cadence', async () => {
    const opened: unknown[] = [];
    const { user, container } = renderReviews({
      period: null,
      routes: {
        'GET /api/v1/periods/next': () =>
          json(200, {
            cadence: 'FORTNIGHTLY',
            name: '1–14 Nov 2026',
            startDate: '2026-11-01',
            endDate: '2026-11-14',
            opensOn: '2026-11-08',
          }),
        'POST /api/v1/periods': (init) => {
          opened.push(JSON.parse(String(init.body)));
          return json(201, PERIOD);
        },
      },
    });
    await user.click(
      await screen.findByRole('button', { name: 'Open the next cycle' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Open the next cycle',
    });
    expect(
      await within(dialog).findByText(/Owners report every two weeks/),
    ).toBeVisible();
    expect(within(dialog).getByLabelText(/Owners submit from/)).toHaveValue(
      '2026-11-08',
    );
    const name = within(dialog).getByLabelText(/Name/);
    await user.clear(name);
    await user.type(name, 'Fortnight 1, November');
    expect(await axeViolations(container)).toEqual([]);
    await user.click(
      within(dialog).getByRole('button', { name: 'Open the cycle' }),
    );
    await waitFor(() =>
      expect(opened).toEqual([
        {
          name: 'Fortnight 1, November',
          startDate: '2026-11-01',
          endDate: '2026-11-14',
          opensOn: '2026-11-08',
        },
      ]),
    );
  });
});

describe('Several cycles open (slice 56g)', () => {
  it('reviews the oldest open cycle first and switches between them', async () => {
    const LATER_ID = '0192a1b2-c3d4-7e5f-8a9b-000000000555';
    const { user } = renderReviews({
      periods: [
        { ...PERIOD, id: LATER_ID, name: '15–28 Nov 2026' },
        { ...PERIOD, name: '1–14 Nov 2026' },
        {
          ...PERIOD,
          id: '0192a1b2-c3d4-7e5f-8a9b-000000000444',
          name: 'October 2026',
          status: 'LOCKED',
        },
      ],
      routes: {
        [`GET /api/v1/periods/${LATER_ID}/updates`]: () => json(200, []),
      },
    });
    const cycle = await screen.findByRole('combobox', { name: /Cycle/ });
    expect(cycle).toHaveDisplayValue('1–14 Nov 2026');
    expect(screen.getByText('2 cycles open')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Open the next cycle' }),
    ).toBeVisible();
    await user.selectOptions(cycle, '15–28 Nov 2026');
    expect(
      await screen.findByText(/Reporting · 15–28 Nov 2026 cycle/i),
    ).toBeVisible();
  });
});

describe('Update reviews', () => {
  it('lets a line manager check an update before the Strategy Office (slice 56e2)', async () => {
    const me = {
      membershipId: SESSION.session.membership.id,
      name: 'Ibrahim Musa',
      jobTitle: 'COO',
    };
    const { user, sent } = renderReviews({
      roles: ['EXECUTIVE_SPONSOR'],
      period: {
        ...PERIOD,
        reviewLine: { lineManagerFirst: true, sponsorConfirms: true },
      },
      queue: [{ ...QUEUE[0]!, awaitingLineManager: true, lineManager: me }],
      form: {
        ...SUBMITTED,
        update: {
          ...SUBMITTED.update!,
          awaitingLineManager: true,
          lineManager: me,
        },
        can: {
          edit: false,
          submit: false,
          endorse: true,
          verify: false,
          challenge: true,
          approve: false,
          comment: true,
        },
      },
    });
    // A line manager lands on what waits for their check.
    expect(
      await screen.findByRole('button', { name: 'With line manager · 1' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Check the updates of the people/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Review DIG-004' }));
    expect(
      await screen.findByText(
        /waiting for Ibrahim Musa \(line manager\) to check/,
      ),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Verify' }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('button', {
        name: 'Checked — pass to the Strategy Office',
      }),
    );
    await waitFor(() => expect(sent).toEqual([{ route: 'endorse', body: {} }]));
  });

  it('shows the Strategy Office what is waiting to be verified', async () => {
    const { container } = renderReviews();
    expect(
      await screen.findByRole('heading', { name: 'Update reviews' }),
    ).toBeVisible();
    expect(
      await screen.findByRole('button', { name: 'To verify · 1' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('button', { name: 'Waiting for sponsor · 1' }),
    ).toBeVisible();
    const table = screen.getByRole('table');
    expect(
      within(table).getByText('Launch Digital Investment Platform'),
    ).toBeVisible();
    expect(
      within(table).queryByText('Bancassurance Product Bundle'),
    ).not.toBeInTheDocument();
    expect(within(table).getByText('1 missing')).toBeVisible();
    // Reviewing is a tab of Monthly updates for reviewers.
    const tabs = screen.getByRole('navigation', { name: 'Monthly updates' });
    expect(
      within(tabs).getByRole('link', { name: 'To review' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole(
        'link',
        { name: /Monthly updates/ },
      ),
    ).toHaveAttribute('aria-current', 'page');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('verifies the figures, adjusting a claim the evidence does not support', async () => {
    const { user, sent, container } = renderReviews();
    await user.click(
      await screen.findByRole('button', { name: 'Review DIG-004' }),
    );
    expect(window.location.search).toContain(`initiative=${DIG_004}`);

    const review = await screen.findByRole('region', {
      name: /Review of DIG-004/,
    });
    expect(
      within(review).getByText('Integration testing started.'),
    ).toBeVisible();
    const testing = await within(review).findByRole('spinbutton', {
      name: 'Verified completion, Testing and deployment',
    });
    expect(testing).toHaveValue(44);
    await user.clear(testing);
    await user.type(testing, '30');
    // 20×100 + 40×85 + 25×30 + 15×0 = 6,150 ÷ 100
    expect(within(review).getByText('62%')).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    await user.type(
      within(review).getByLabelText(/Note/),
      'Testing capped at last month: no report yet.',
    );
    await user.click(within(review).getByRole('button', { name: 'Verify' }));
    await waitFor(() =>
      expect(sent).toEqual([
        {
          route: 'verify',
          body: {
            lines: [
              {
                milestoneId: FORM.lines[1]!.milestoneId,
                verifiedCompletion: 85,
              },
              {
                milestoneId: FORM.lines[2]!.milestoneId,
                verifiedCompletion: 30,
              },
              {
                milestoneId: FORM.lines[3]!.milestoneId,
                verifiedCompletion: 0,
              },
            ],
            comment: 'Testing capped at last month: no report yet.',
          },
        },
      ]),
    );
    expect(
      await within(review).findByText(/Verified — waiting for the sponsor/),
    ).toBeVisible();
    expect(
      within(review).queryByRole('button', { name: 'Verify' }),
    ).not.toBeInTheDocument();
  });

  it('challenges an update, saying what must change', async () => {
    const { user, sent } = renderReviews({
      path: `/reviews?initiative=${DIG_004}`,
    });
    const review = await screen.findByRole('region', {
      name: /Review of DIG-004/,
    });
    await user.click(
      await within(review).findByRole('button', { name: 'Challenge' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Challenge DIG-004',
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'Send back to owner' }),
    );
    expect(within(dialog).getByText(/10\+ characters/)).toBeVisible();
    await user.type(
      within(dialog).getByLabelText(/What needs to change/),
      'Attach the test report for 44%.',
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Send back to owner' }),
    );
    await waitFor(() =>
      expect(sent).toEqual([
        {
          route: 'challenge',
          body: { comment: 'Attach the test report for 44%.' },
        },
      ]),
    );
  });

  it('lets the sponsor confirm a verified update', async () => {
    const { user } = renderReviews({
      roles: ['EXECUTIVE_SPONSOR'],
      form: {
        ...SUBMITTED,
        update: {
          ...SUBMITTED.update!,
          status: 'REVIEWED',
          verifiedProgress: 61.5,
        },
        can: {
          edit: false,
          submit: false,
          endorse: false,
          verify: false,
          challenge: true,
          approve: true,
          comment: true,
        },
      },
    });
    // Sponsors land on what waits for them.
    expect(
      await screen.findByRole('button', { name: 'Waiting for you · 1' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Review REV-005' }));
  });

  it('confirms and approves from the review panel', async () => {
    const { user, sent } = renderReviews({
      roles: ['EXECUTIVE_SPONSOR'],
      path: `/reviews?initiative=${DIG_004}`,
      form: {
        ...SUBMITTED,
        update: {
          ...SUBMITTED.update!,
          status: 'REVIEWED',
          verifiedProgress: 61.5,
        },
        can: {
          edit: false,
          submit: false,
          endorse: false,
          verify: false,
          challenge: true,
          approve: true,
          comment: true,
        },
      },
    });
    const review = await screen.findByRole('region', {
      name: /Review of DIG-004/,
    });
    expect(await within(review).findByText('62%')).toBeVisible();
    expect(within(review).queryByRole('spinbutton')).not.toBeInTheDocument();
    await user.click(
      within(review).getByRole('button', { name: 'Confirm and approve' }),
    );
    await waitFor(() => expect(sent).toEqual([{ route: 'approve', body: {} }]));
    expect(
      await within(review).findByText(/Approved — locked into the report/),
    ).toBeVisible();
  });

  it('adds a comment to the conversation', async () => {
    const { user, sent } = renderReviews({
      path: `/reviews?initiative=${DIG_004}`,
    });
    const review = await screen.findByRole('region', {
      name: /Review of DIG-004/,
    });
    const conversation = await within(review).findByRole('region', {
      name: 'Conversation',
    });
    await user.type(
      within(conversation).getByLabelText('Add a comment'),
      'Please attach the test report.',
    );
    await user.click(
      within(conversation).getByRole('button', { name: 'Comment' }),
    );
    await waitFor(() =>
      expect(sent).toEqual([
        { route: 'comment', body: { body: 'Please attach the test report.' } },
      ]),
    );
    expect(
      await within(conversation).findByText('Please attach the test report.'),
    ).toBeVisible();
  });

  it('shows no To review tab to people who do not review', async () => {
    window.history.replaceState(null, '', '/my-updates');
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
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(
      within(nav).getByRole('link', { name: /Monthly updates/ }),
    ).toBeVisible();
    // An owner has nothing to review, so there are no tabs.
    expect(
      await screen.findByRole('heading', { name: 'Monthly progress update' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('navigation', { name: 'Monthly updates' }),
    ).not.toBeInTheDocument();
  });
});
