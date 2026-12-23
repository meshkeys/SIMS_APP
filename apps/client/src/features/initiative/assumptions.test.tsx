import {
  type AssumptionView,
  type IndicatorList,
  type InitiativeAssumptions,
  initiativeAssumptionsSchema,
} from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json } from '@/test/fake-api';
import { DIG_004, DIG_004_ID } from './initiative.fixture';

const FX_ID = '01a29688-3778-7009-be4a-dc2819169c51';
const ASSUMPTION_ID = '01a29688-3778-7009-be4a-dc2819169c52';
const ESCALATION_ID = '01a29688-3778-7009-be4a-dc2819169c53';

const BROKEN: AssumptionView = {
  id: ASSUMPTION_ID,
  indicator: {
    id: FX_ID,
    name: 'Naira per US dollar',
    unit: '₦ per $',
    latest: { date: '2026-12-20', value: 1645.5 },
    stale: false,
  },
  direction: 'AT_MOST',
  threshold: 1600,
  severity: 'CRITICAL',
  benefitAtRisk: 250_000_000,
  impact: 'Imported servers are priced in dollars',
  state: 'BROKEN',
  stateSince: '2026-12-20T09:00:00.000Z',
  broken: { date: '2026-12-20', value: 1645.5 },
  escalation: { id: ESCALATION_ID, reference: 'ESC-0007', status: 'OPEN' },
  can: { edit: true },
};

const SHEET: InitiativeAssumptions = {
  items: [BROKEN],
  currency: 'NGN',
  can: { add: true },
};

const INDICATORS: IndicatorList = {
  items: [
    {
      id: FX_ID,
      name: 'Naira per US dollar',
      category: 'ECONOMY',
      unit: '₦ per $',
      frequency: 'DAILY',
      source: 'CBN',
      sourceUrl: null,
      description: null,
      archived: false,
      latest: { date: '2026-12-20', value: 1645.5 },
      previous: null,
      change: null,
      stale: false,
      valueCount: 1,
      usedForInflation: false,
      feed: null,
      feedCheckedAt: null,
      feedProblem: null,
    },
  ],
  can: { manage: false },
};

function renderAssumptions(sheet: InitiativeAssumptions = SHEET) {
  setSession(null);
  window.history.replaceState(
    null,
    '',
    `/initiatives/${DIG_004_ID}?tab=assumptions`,
  );
  const sent: { route: string; body: unknown }[] = [];
  const api = fakeApi({
    signedIn: true,
    routes: {
      [`GET /api/v1/initiatives/${DIG_004_ID}`]: () => json(200, DIG_004),
      [`GET /api/v1/initiatives/${DIG_004_ID}/assumptions`]: () =>
        json(200, sheet),
      'GET /api/v1/indicators': () => json(200, INDICATORS),
      [`POST /api/v1/initiatives/${DIG_004_ID}/assumptions`]: (init) => {
        sent.push({ route: 'add', body: JSON.parse(String(init.body)) });
        return json(400, {
          code: 'VALIDATION_FAILED',
          message: 'Some fields are missing or invalid.',
          errors: [
            {
              path: 'threshold',
              message:
                'The latest value, 1,645.5 ₦ per $ on 20 Dec 2026, already breaks this',
              code: 'custom',
            },
          ],
        });
      },
      [`PATCH /api/v1/assumptions/${ASSUMPTION_ID}`]: (init) => {
        sent.push({ route: 'update', body: JSON.parse(String(init.body)) });
        return json(200, { ...BROKEN, threshold: 1700, state: 'HOLDS' });
      },
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

describe('Initiative assumptions tab', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(initiativeAssumptionsSchema.safeParse(SHEET).success).toBe(true);
  });

  it('shows a broken assumption with its escalation, and changes the threshold', async () => {
    const { user, sent, container } = renderAssumptions();
    const card = await screen.findByRole('region', {
      name: /Naira per US dollar stays at or below 1,600 ₦ per \$/,
    });
    expect(screen.getByText('An assumption is broken')).toBeVisible();
    expect(within(card).getByText('Broken')).toBeVisible();
    expect(
      within(card).getByText('Broken by 1,645.5 ₦ per $ on 20 Dec 2026.'),
    ).toBeVisible();
    expect(within(card).getByText('Critical escalation')).toBeVisible();
    expect(within(card).getByText('₦250m')).toBeVisible();
    expect(within(card).getByRole('link', { name: 'ESC-0007' })).toHaveAttribute(
      'href',
      `/risks?escalation=${ESCALATION_ID}`,
    );
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(card).getByRole('button', { name: 'Change' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Change the assumption',
    });
    const threshold = within(dialog).getByLabelText(/Threshold/);
    await user.clear(threshold);
    await user.type(threshold, '1,700');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sent).toContainEqual({
        route: 'update',
        body: {
          direction: 'AT_MOST',
          threshold: 1700,
          severity: 'CRITICAL',
          benefitAtRisk: 250_000_000,
          impact: 'Imported servers are priced in dollars',
        },
      }),
    );
  });

  it('marks the threshold when the latest value already breaks a new one', async () => {
    const { user, sent } = renderAssumptions({ ...SHEET, items: [] });
    await user.click(
      await screen.findByRole('button', { name: 'Add assumption' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Add an assumption',
    });
    await user.selectOptions(
      await within(dialog).findByLabelText(/Indicator/),
      FX_ID,
    );
    await user.type(within(dialog).getByLabelText(/Threshold/), '1600');
    await user.click(
      within(dialog).getByRole('button', { name: 'Add assumption' }),
    );
    expect(
      await within(dialog).findByText(/already breaks this/),
    ).toBeVisible();
    expect(sent[0]).toMatchObject({
      route: 'add',
      body: { indicatorId: FX_ID, threshold: 1600, severity: 'HIGH' },
    });
  });
});
