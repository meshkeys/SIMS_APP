import {
  type QuestionLog,
  questionLogSchema,
  type ThreadView,
  threadViewSchema,
} from '@sims/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json } from '@/test/fake-api';
import { DIG_004, DIG_004_ID } from '@/features/initiative/initiative.fixture';

const id = (n: number) =>
  `0192a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, '0')}`;

const QUESTION: ThreadView = {
  id: id(1),
  kind: 'QUESTION',
  status: 'ANSWERED',
  subject: {
    type: 'INITIATIVE',
    id: id(10),
    label: 'DIG-004 · Launch Digital Investment Platform',
    link: `/initiatives/${id(10)}?tab=questions`,
  },
  body: 'What is holding back the launch?',
  author: { membershipId: id(70), name: 'Olumide Adeyemi', jobTitle: null },
  fromGroup: false,
  at: '2026-12-20T09:00:00.000Z',
  replies: [
    {
      id: id(2),
      body: 'Vendor integration slipped two weeks.',
      author: { membershipId: id(71), name: 'Hassan Danjuma', jobTitle: null },
      fromGroup: false,
      at: '2026-12-21T09:00:00.000Z',
    },
  ],
  closedAt: null,
  closedBy: null,
  answerBy: '2027-01-03T09:00:00.000Z',
  overdue: false,
  can: { reply: true, close: true },
};

const INTERVENTION: ThreadView = {
  ...QUESTION,
  id: id(3),
  kind: 'INTERVENTION',
  status: 'OPEN',
  subject: {
    type: 'ELEMENT',
    id: id(11),
    label: 'Objective O2.1 · Grow retail deposits',
    link: `/strategy?element=${id(11)}`,
  },
  body: 'Behind for two quarters: please present a recovery plan.',
  author: { membershipId: id(72), name: 'Ngozi Eze', jobTitle: null },
  fromGroup: true,
  replies: [],
  answerBy: '2026-12-27T09:00:00.000Z',
  overdue: true,
};

const LOG: QuestionLog = {
  items: [INTERVENTION],
  counts: { OPEN: 1, ANSWERED: 1, CLOSED: 0, interventions: 1, overdue: 1 },
  answerWithinDays: { question: 14, intervention: 7 },
};

function renderPage(path: string) {
  setSession(null);
  window.history.replaceState(null, '', path);
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/questions': (_init, url) =>
        json(
          200,
          url.searchParams.get('status') === 'ANSWERED'
            ? { ...LOG, items: [QUESTION] }
            : LOG,
        ),
    },
  });
  return { ...api, ...render(<App />), user: userEvent.setup() };
}

describe('Board questions', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(threadViewSchema.safeParse(QUESTION).success).toBe(true);
    expect(threadViewSchema.safeParse(INTERVENTION).success).toBe(true);
    expect(questionLogSchema.safeParse(LOG).success).toBe(true);
  });

  it('lists open questions, flags interventions and filters by status', async () => {
    const { user, container, calls } = renderPage('/questions');
    expect(
      await screen.findByRole('heading', { name: 'Board questions' }),
    ).toBeVisible();
    expect(
      await screen.findByText(/One intervention is still open/),
    ).toBeVisible();
    const list = screen.getByRole('list', { name: 'Questions' });
    expect(within(list).getByText('Intervention')).toBeVisible();
    expect(
      within(list).getByRole('link', {
        name: 'Objective O2.1 · Grow retail deposits',
      }),
    ).toHaveAttribute('href', `/strategy?element=${id(11)}`);
    expect(within(list).getByText(/from the group/)).toBeVisible();
    expect(within(list).getByText('Overdue')).toBeVisible();
    expect(within(list).getByText(/Answer was due/)).toBeVisible();
    expect(
      screen.getByText(/One question has waited longer than its answer time/),
    ).toBeVisible();
    expect(
      screen.getByText(
        /a question within 14 days and an intervention within 7/,
      ),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Answered · 1' }));
    expect(
      await screen.findByText('Vendor integration slipped two weeks.'),
    ).toBeVisible();
    expect(calls).toContain('GET /api/v1/questions?status=ANSWERED');
  });

  it('asks a question from an initiative, offering interventions only to the Board', async () => {
    setSession(null);
    window.history.replaceState(
      null,
      '',
      `/initiatives/${DIG_004_ID}?tab=questions`,
    );
    const sent: unknown[] = [];
    fakeApi({
      signedIn: true,
      routes: {
        [`GET /api/v1/initiatives/${DIG_004_ID}`]: () => json(200, DIG_004),
        'GET /api/v1/threads': () =>
          json(200, {
            threads: [QUESTION],
            can: { comment: true, question: true, intervention: false },
          }),
        'POST /api/v1/threads': (init) => {
          sent.push(JSON.parse(String(init.body)));
          return json(201, QUESTION);
        },
      },
    });
    const { container } = render(<App />);
    const user = userEvent.setup();

    const panel = await screen.findByRole('region', {
      name: 'Questions and comments',
    });
    expect(
      await within(panel).findByText('What is holding back the launch?'),
    ).toBeVisible();
    const kind = within(panel).getByRole('combobox', { name: 'Kind' });
    expect(
      within(kind)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Question', 'Comment']);
    expect(await axeViolations(container)).toEqual([]);

    await user.type(
      within(panel).getByRole('textbox', { name: /Your question/ }),
      'When will the vendor be ready?',
    );
    await user.click(within(panel).getByRole('button', { name: 'Ask' }));
    await vi.waitFor(() =>
      expect(sent).toEqual([
        {
          subjectType: 'INITIATIVE',
          subjectId: DIG_004_ID,
          kind: 'QUESTION',
          body: 'When will the vendor be ready?',
        },
      ]),
    );
  });

  it('opens the questions on a task from its row on the board', async () => {
    setSession(null);
    window.history.replaceState(
      null,
      '',
      `/initiatives/${DIG_004_ID}?tab=milestones`,
    );
    const { calls } = fakeApi({
      signedIn: true,
      routes: {
        [`GET /api/v1/initiatives/${DIG_004_ID}`]: () => json(200, DIG_004),
        'GET /api/v1/threads': () =>
          json(200, {
            threads: [],
            can: { comment: true, question: true, intervention: true },
          }),
      },
    });
    render(<App />);
    const user = userEvent.setup();

    const tasks = await screen.findByRole('region', { name: 'Tasks' });
    await user.click(
      within(tasks).getByRole('button', {
        name: 'Questions about API integration',
      }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByRole('combobox', { name: 'Kind' }),
    ).toBeVisible();
    expect(calls).toContainEqual(
      expect.stringMatching(/^GET \/api\/v1\/threads\?.*subjectType=TASK/),
    );
  });
});
