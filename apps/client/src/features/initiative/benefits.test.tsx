import {
  type BenefitView,
  type InitiativeBenefits,
  initiativeBenefitsSchema,
} from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json } from '@/test/fake-api';
import { DIG_004, DIG_004_ID } from './initiative.fixture';

const OCTOBER = '01a29688-3778-7009-be4a-dc2819169c18';
const BENEFIT_ID = '01a29688-38c8-7009-bb11-91cbfed4602a';

const BENEFIT: BenefitView = {
  id: BENEFIT_ID,
  name: 'Investment platform revenue',
  type: 'FINANCIAL',
  unit: 'NGN',
  description: 'Fee income booked in the finance ledger',
  expected: 150_000_000,
  expectedBy: '2026-12-31',
  forecast: 130_000_000,
  realisedToDate: 50_000_000,
  awaitingVerification: 10_000_000,
  quarters: [
    {
      periodEnd: '2026-09-30',
      label: 'Q3 2026',
      expected: 50_000_000,
      forecast: null,
      realised: 50_000_000,
    },
    {
      periodEnd: '2026-12-31',
      label: 'Q4 2026',
      expected: 100_000_000,
      forecast: 80_000_000,
      realised: 0,
    },
  ],
  actuals: [
    {
      period: {
        id: OCTOBER,
        name: 'October 2026',
        endDate: '2026-10-31',
        status: 'SPONSOR_REVIEW',
      },
      realised: 10_000_000,
      evidence: 'October close',
      verified: false,
      recordedBy: {
        membershipId: '01a29688-3778-7009-be4a-dc2819169c01',
        name: 'Hassan Danjuma',
        jobTitle: null,
      },
      verifiedBy: null,
    },
  ],
  can: {
    edit: true,
    editExpected: false,
    remove: false,
    record: true,
    verify: true,
  },
};

const SHEET: InitiativeBenefits = {
  initiative: {
    id: DIG_004_ID,
    code: DIG_004.code,
    title: DIG_004.title,
    status: 'ACTIVE',
  },
  currency: 'NGN',
  benefits: [BENEFIT],
  totals: {
    expected: 150_000_000,
    forecast: 130_000_000,
    realisedToDate: 50_000_000,
    awaitingVerification: 10_000_000,
  },
  real: null,
  planQuarters: [
    { periodEnd: '2026-09-30', label: 'Q3 2026' },
    { periodEnd: '2026-12-31', label: 'Q4 2026' },
  ],
  openPeriods: [{ id: OCTOBER, name: 'October 2026', endDate: '2026-10-31' }],
  can: { add: false, expectedLocked: true },
};

function renderBenefits(sheet: InitiativeBenefits = SHEET) {
  setSession(null);
  window.history.replaceState(
    null,
    '',
    `/initiatives/${DIG_004_ID}?tab=benefits`,
  );
  const sent: { route: string; body: unknown }[] = [];
  const api = fakeApi({
    signedIn: true,
    routes: {
      [`GET /api/v1/initiatives/${DIG_004_ID}`]: () => json(200, DIG_004),
      [`GET /api/v1/initiatives/${DIG_004_ID}/benefits`]: () =>
        json(200, sheet),
      [`POST /api/v1/initiatives/${DIG_004_ID}/benefits`]: (init) => {
        sent.push({ route: 'create', body: JSON.parse(String(init.body)) });
        return json(201, { ...sheet, benefits: [BENEFIT] });
      },
      [`PATCH /api/v1/benefits/${BENEFIT_ID}`]: (init) => {
        sent.push({ route: 'update', body: JSON.parse(String(init.body)) });
        return json(200, sheet);
      },
      [`PUT /api/v1/benefits/${BENEFIT_ID}/actuals`]: (init) => {
        sent.push({ route: 'record', body: JSON.parse(String(init.body)) });
        return json(200, sheet);
      },
      [`POST /api/v1/benefits/${BENEFIT_ID}/actuals/verify`]: (init) => {
        sent.push({ route: 'verify', body: JSON.parse(String(init.body)) });
        return json(200, {
          ...sheet,
          benefits: [
            {
              ...BENEFIT,
              realisedToDate: 60_000_000,
              awaitingVerification: 0,
              actuals: [
                {
                  ...BENEFIT.actuals[0],
                  verified: true,
                  verifiedBy: {
                    membershipId: '01a29688-3778-7009-be4a-dc2819169c02',
                    name: 'Amara Bello',
                    jobTitle: null,
                  },
                },
              ],
              can: { ...BENEFIT.can, verify: false },
            },
          ],
        });
      },
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

describe('Initiative benefits tab', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(initiativeBenefitsSchema.safeParse(SHEET).success).toBe(true);
  });

  it('shows expected, forecast and realised, and verifies a waiting figure', async () => {
    const { user, sent, container } = renderBenefits();
    const card = await screen.findByRole('region', {
      name: /Investment platform revenue/,
    });
    expect(within(card).getByText('₦150m')).toBeVisible();
    expect(
      within(card).getByText('₦10m waiting for verification'),
    ).toBeVisible();
    expect(
      within(card).getByText('33% of what was expected has been realised'),
    ).toBeVisible();
    expect(screen.getByText('Expected amounts are locked')).toBeVisible();
    expect(
      within(card).getByRole('button', { name: 'Re-forecast' }),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(
      within(card).getByRole('button', { name: 'Verify October 2026' }),
    );
    expect(
      await within(card).findByText('Verified by Amara Bello'),
    ).toBeVisible();
    expect(sent).toEqual([{ route: 'verify', body: { periodId: OCTOBER } }]);
  });

  it('re-forecasts without touching the locked expected amounts', async () => {
    const { user, sent } = renderBenefits();
    await user.click(
      await screen.findByRole('button', { name: 'Re-forecast' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Re-forecast Investment platform revenue',
    });
    expect(within(dialog).getByLabelText('Expected, Q4 2026')).toBeDisabled();
    const forecast = within(dialog).getByLabelText('Forecast, Q3 2026');
    await user.type(forecast, '45000000');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' }),
    );
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      route: 'update',
      body: {
        name: 'Investment platform revenue',
        description: 'Fee income booked in the finance ledger',
        profile: [
          {
            periodEnd: '2026-09-30',
            expected: 50_000_000,
            forecast: 45_000_000,
          },
          {
            periodEnd: '2026-12-31',
            expected: 100_000_000,
            forecast: 80_000_000,
          },
        ],
      },
    });
  });

  it('records realised value for an open period', async () => {
    const { user, sent } = renderBenefits();
    await user.click(
      await screen.findByRole('button', { name: 'Record realised value' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Record Investment platform revenue',
    });
    const field = within(dialog).getByLabelText(/Realised/);
    expect(field).toHaveValue('10000000');
    await user.clear(field);
    await user.type(field, '12,500,000');
    expect(within(dialog).getByText('= ₦12.5m')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      route: 'record',
      body: {
        periodId: OCTOBER,
        realised: 12_500_000,
        evidence: 'October close',
      },
    });
  });

  it('invites the owner to add the first benefit before delivery', async () => {
    const { user, sent } = renderBenefits({
      ...SHEET,
      benefits: [],
      can: { add: true, expectedLocked: false },
    });
    expect(await screen.findByText('No benefits yet')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Add benefit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add benefit' });
    await user.type(within(dialog).getByLabelText(/^Name/), 'Fee income');
    await user.type(
      within(dialog).getByLabelText('Expected, Q4 2026'),
      '75000000',
    );
    expect(within(dialog).getByText('Total expected ₦75m')).toBeVisible();
    await user.click(
      within(dialog).getByRole('button', { name: 'Add benefit' }),
    );
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      route: 'create',
      body: {
        name: 'Fee income',
        description: null,
        type: 'FINANCIAL',
        unit: '',
        profile: [
          { periodEnd: '2026-12-31', expected: 75_000_000, forecast: null },
        ],
      },
    });
  });
});
