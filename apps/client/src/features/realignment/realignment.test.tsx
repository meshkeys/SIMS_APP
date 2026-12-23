import {
  type RealignmentReview,
  type RealignmentReviewList,
  type RealignmentRow,
  realignmentReviewListSchema,
  realignmentReviewSchema,
} from '@sims/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json, problem } from '@/test/fake-api';

const id = (n: number) =>
  `0192a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, '0')}`;
const REVIEW_ID = id(1);
const pillar = { id: id(2), code: 'P2', title: 'Digital Transformation' };
const amara = { membershipId: id(3), name: 'Amara Bello', jobTitle: 'Head, Strategy Office' };

const row = (
  n: number,
  code: string,
  title: string,
  more: Partial<RealignmentRow> = {},
): RealignmentRow => ({
  initiative: {
    id: id(10 + n),
    code,
    title,
    status: 'ACTIVE',
    priority: 2,
    pillar,
    owner: { membershipId: id(20 + n), name: 'Kunle Adeyemi', jobTitle: null },
  },
  signals: {
    health: 'GREEN',
    verifiedProgress: 62,
    plannedProgress: 63,
    earlyWarnings: [],
    brokenAssumptions: [],
  },
  statusAfter: null,
  decision: null,
  ...more,
});

const OPEN: RealignmentReview = {
  id: REVIEW_ID,
  title: 'Q4 2026 review',
  status: 'OPEN',
  plan: { id: id(4), name: 'FY2024–2026 Strategic Plan' },
  openedBy: amara,
  openedAt: '2026-12-22T09:00:00.000Z',
  closedBy: null,
  closedAt: null,
  summary: null,
  counts: { initiatives: 2, decided: 1, CONTINUE: 1, SPEED_UP: 0, PAUSE: 0, STOP: 0 },
  rows: [
    row(1, 'DIG-003', 'Cloud Migration Wave 2', {
      signals: {
        health: 'AMBER',
        verifiedProgress: 40,
        plannedProgress: 52,
        earlyWarnings: [
          {
            kind: 'HEADING_FOR_RED',
            detail: 'Falling further behind plan by about 4 pp a month: at this pace it turns Red around 21 Jan 2027',
            date: '2027-01-21',
          },
        ],
        brokenAssumptions: ['Assumed naira per US dollar stays at or below 1,600 ₦ per $: now 1,650 ₦ per $'],
      },
    }),
    row(2, 'OPS-003', 'Procurement Consolidation', {
      initiative: { ...row(2, 'OPS-003', 'x').initiative, title: 'Procurement Consolidation', status: 'ON_HOLD' },
      decision: {
        priority: 2,
        decision: 'CONTINUE',
        reason: null,
        decidedBy: amara,
        decidedAt: '2026-12-22T10:00:00.000Z',
      },
    }),
  ],
  gaps: [{ id: id(5), code: 'O2.4', title: 'Open APIs for partners', pillar }],
  can: { decide: true, close: true, remove: true },
};

const LIST: RealignmentReviewList = {
  reviews: [
    {
      id: REVIEW_ID,
      title: 'Q4 2026 review',
      status: 'OPEN',
      openedAt: OPEN.openedAt,
      closedAt: null,
      counts: OPEN.counts,
    },
  ],
  suggestedTitle: 'Q4 2026 review',
  can: { open: false },
};

function renderReview(
  options: { list?: RealignmentReviewList; review?: RealignmentReview } = {},
) {
  setSession(null);
  window.history.replaceState(null, '', '/realignment');
  const sent: { route: string; body: unknown }[] = [];
  let review = options.review ?? OPEN;
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/realignment-reviews': () => json(200, options.list ?? LIST),
      [`GET /api/v1/realignment-reviews/${REVIEW_ID}`]: () => json(200, review),
      [`PUT /api/v1/realignment-reviews/${REVIEW_ID}/initiatives/${id(11)}`]: (init) => {
        const body = JSON.parse(String(init.body)) as RealignmentRow['decision'];
        sent.push({ route: 'decide', body });
        review = {
          ...review,
          counts: { ...review.counts, decided: 2, PAUSE: 1 },
          rows: review.rows.map((r) =>
            r.initiative.id === id(11)
              ? { ...r, decision: { ...body!, decidedBy: amara, decidedAt: '2026-12-22T11:00:00.000Z' } }
              : r,
          ),
        };
        return json(200, review);
      },
      [`POST /api/v1/realignment-reviews/${REVIEW_ID}/continue-rest`]: () => {
        sent.push({ route: 'continue-rest', body: null });
        review = { ...review, counts: { ...review.counts, decided: 2, CONTINUE: 2 } };
        return json(200, review);
      },
      [`POST /api/v1/realignment-reviews/${REVIEW_ID}/close`]: (init) => {
        sent.push({ route: 'close', body: JSON.parse(String(init.body)) });
        return problem(409, 'DECISIONS_MISSING', '1 initiative still needs a decision: DIG-003.');
      },
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

describe('Quarterly review', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(realignmentReviewSchema.parse(OPEN)).toEqual(OPEN);
    expect(realignmentReviewListSchema.parse(LIST)).toEqual(LIST);
  });

  it('shows each initiative with its signals, and records a decision', async () => {
    const { user, container, sent } = renderReview();
    const card = await screen.findByRole('region', { name: 'Initiatives in delivery · 2' });
    expect(screen.getByText('1 of 2 decided')).toBeVisible();

    const rows = () => card.querySelectorAll<HTMLElement>(':scope ul > li:not(li li)');
    const items = [...rows()];
    expect(items[0]).toHaveTextContent('DIG-003Cloud Migration Wave 2');
    expect(items[0]).toHaveTextContent('40% done vs 52% planned · 12 pp behind');
    expect(items[0]).toHaveTextContent(
      'Assumption broken: Assumed naira per US dollar stays at or below 1,600 ₦ per $: now 1,650 ₦ per $',
    );
    expect(items[0]).toHaveTextContent('Heading for Red: Falling further behind plan');
    expect(items[0]).toHaveTextContent('Not decided yet');
    expect(items[1]).toHaveTextContent('On hold');
    expect(items[1]).toHaveTextContent('ContinuePriority 2');

    const gaps = screen.getByRole('region', { name: 'Objectives with nothing in delivery · 1' });
    expect(within(gaps).getByRole('link', { name: /O2\.4\s*Open APIs for partners/ })).toHaveAttribute(
      'href',
      `/strategy?element=${id(5)}`,
    );
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(items[0]!).getByRole('button', { name: 'Decide on DIG-003' }));
    const dialog = await screen.findByRole('dialog', { name: 'DIG-003 Cloud Migration Wave 2' });
    await user.click(within(dialog).getByRole('radio', { name: /^Pause\./ }));
    expect(within(dialog).getByText('Goes on hold: delivery and reporting pause.')).toBeVisible();
    await user.selectOptions(within(dialog).getByLabelText(/Priority/), '3');
    await user.click(within(dialog).getByRole('button', { name: 'Save decision' }));
    // A reason is needed unless it continues.
    expect(await within(dialog).findByText('Say why: the owner and sponsor are told')).toBeVisible();
    expect(sent).toHaveLength(0);

    await user.type(within(dialog).getByLabelText(/Reason/), 'Funding moved to the switch');
    await user.click(within(dialog).getByRole('button', { name: 'Save decision' }));
    expect(sent).toEqual([
      { route: 'decide', body: { priority: 3, decision: 'PAUSE', reason: 'Funding moved to the switch' } },
    ]);
    expect(await screen.findByText('2 of 2 decided · 1 pause')).toBeVisible();
    expect(rows()[0]).toHaveTextContent(
      'PausePriority 3 (was 2)Funding moved to the switch',
    );
  });

  it('says what closing will do, and carries it out', async () => {
    const decided: RealignmentReview = {
      ...OPEN,
      counts: { ...OPEN.counts, decided: 2, STOP: 1 },
      rows: [
        {
          ...OPEN.rows[0]!,
          decision: { priority: 4, decision: 'STOP', reason: 'Market moved on', decidedBy: amara, decidedAt: OPEN.openedAt },
        },
        OPEN.rows[1]!,
      ],
    };
    const { user, sent } = renderReview({ review: decided });
    await user.click(await screen.findByRole('button', { name: 'Close the review' }));
    const dialog = await screen.findByRole('dialog', { name: 'Close the Q4 2026 review?' });
    expect(dialog).toHaveTextContent(
      '1 stopped, 1 resumed, 1 new priority. Owners and sponsors are told of every change.',
    );
    await user.type(within(dialog).getByLabelText(/Summary/), 'Focus on payments');
    await user.click(within(dialog).getByRole('button', { name: 'Close and carry out' }));
    expect(sent).toEqual([{ route: 'close', body: { summary: 'Focus on payments' } }]);
    expect(await within(dialog).findByText('1 initiative still needs a decision: DIG-003.')).toBeVisible();
  });

  it('continues the rest in one go', async () => {
    const { user, sent } = renderReview();
    await user.click(await screen.findByRole('button', { name: 'Continue the rest (1)' }));
    expect(await screen.findByText('2 of 2 decided')).toBeVisible();
    expect(sent).toEqual([{ route: 'continue-rest', body: null }]);
    expect(screen.queryByRole('button', { name: /Continue the rest/ })).toBeNull();
  });

  it('invites the first review when there is none', async () => {
    renderReview({ list: { reviews: [], suggestedTitle: 'Q4 2026 review', can: { open: true } } });
    expect(await screen.findByText('No reviews yet')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Start the Q4 2026 review' })).toHaveLength(2);
  });
});
