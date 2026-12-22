import type { IndicatorDetail, IndicatorList } from '@sims/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { type FakeRoute, fakeApi, json } from '@/test/fake-api';

const id = (n: number) =>
  `0192a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, '0')}`;

const FX: IndicatorDetail = {
  id: id(1),
  name: 'Exchange rate, naira per US dollar (official market)',
  category: 'ECONOMY',
  unit: '₦ per $',
  frequency: 'DAILY',
  source: 'Central Bank of Nigeria',
  sourceUrl: 'https://www.cbn.gov.ng',
  description: 'The closing official rate.',
  archived: false,
  latest: { date: '2026-12-19', value: 1520.5 },
  previous: { date: '2026-12-18', value: 1498.25 },
  change: 22.25,
  stale: false,
  valueCount: 2,
  values: [
    {
      id: id(11),
      date: '2026-12-19',
      value: 1520.5,
      note: 'CBN closing rate',
      recordedBy: { membershipId: id(70), name: 'Amara Bello', jobTitle: null },
      recordedAt: '2026-12-19T15:00:00.000Z',
    },
    {
      id: id(12),
      date: '2026-12-18',
      value: 1498.25,
      note: null,
      recordedBy: { membershipId: id(70), name: 'Amara Bello', jobTitle: null },
      recordedAt: '2026-12-18T15:00:00.000Z',
    },
  ],
  can: { manage: true, delete: false },
};

const CPI = {
  id: id(2),
  name: 'Headline inflation (year on year)',
  category: 'ECONOMY' as const,
  unit: '%',
  frequency: 'MONTHLY' as const,
  source: 'National Bureau of Statistics',
  sourceUrl: null,
  description: null,
  archived: false,
  latest: { date: '2026-09-30', value: 32.7 },
  previous: { date: '2026-08-31', value: 33.1 },
  change: -0.4,
  stale: true,
  valueCount: 2,
};

const PEER = {
  ...CPI,
  id: id(3),
  name: 'Peer bank A: mobile app users',
  category: 'PEER' as const,
  unit: 'million users',
  frequency: 'QUARTERLY' as const,
  source: null,
  latest: null,
  previous: null,
  change: null,
  stale: true,
  valueCount: 0,
};

const { values: _values, can: _can, ...FX_SUMMARY } = FX;

function renderAt(
  path: string,
  options: { manage?: boolean; routes?: Record<string, FakeRoute> } = {},
) {
  setSession(null);
  window.history.replaceState(null, '', path);
  const manage = options.manage ?? true;
  const sent: { route: string; body: unknown }[] = [];
  const list: IndicatorList = {
    items: [FX_SUMMARY, CPI, PEER],
    can: { manage },
  };
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/indicators': () => json(200, list),
      [`GET /api/v1/indicators/${FX.id}`]: () =>
        json(200, { ...FX, can: { manage, delete: false } }),
      [`PUT /api/v1/indicators/${FX.id}/values`]: (init) => {
        sent.push({ route: 'record', body: JSON.parse(String(init.body)) });
        return json(200, FX);
      },
      ...options.routes,
    },
  });
  return { ...api, ...render(<App />), user: userEvent.setup(), sent };
}

describe('Market indicators', () => {
  it('lists indicators by kind, with the latest value, the change and what needs updating', async () => {
    const { container } = renderAt('/indicators');

    const economy = await screen.findByRole('list', { name: 'Economy' });
    const fx = within(economy).getByRole('link', { name: /Exchange rate/ });
    expect(fx).toHaveTextContent('1,520.5 ₦ per $');
    expect(fx).toHaveTextContent('+22.25');
    const cpi = within(economy).getByRole('link', { name: /Headline inflation/ });
    expect(cpi).toHaveTextContent('32.7%');
    expect(cpi).toHaveTextContent('−0.4 pts');
    expect(cpi).toHaveTextContent('Needs updating');
    expect(
      within(screen.getByRole('list', { name: 'Competitors' })).getByText(
        'No value yet',
      ),
    ).toBeVisible();
    expect(screen.getByText('2 indicators need a new value.')).toBeVisible();
    expect(screen.getByRole('link', { name: /Upload values/ })).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('adds the usual indicators from an empty list', async () => {
    let added = false;
    const { user } = renderAt('/indicators', {
      routes: {
        'GET /api/v1/indicators': () =>
          json(200, { items: added ? [CPI] : [], can: { manage: true } }),
        'POST /api/v1/indicators/starter-set': () => {
          added = true;
          return json(200, { added: 7 });
        },
      },
    });

    const empty = await screen.findByText('No indicators yet');
    expect(empty).toBeVisible();
    const buttons = screen.getAllByRole('button', {
      name: 'Add the usual indicators',
    });
    await user.click(buttons.at(-1)!);

    expect(
      await screen.findByText(/Added 7 indicators\. Record their values/),
    ).toBeVisible();
  });

  it('records a value, saying when it corrects one already there', async () => {
    const { user, sent, container } = renderAt(`/indicators/${FX.id}`);

    expect(
      await screen.findByRole('heading', { name: FX.name }),
    ).toBeVisible();
    expect(
      screen.getByRole('img', { name: /1,520\.5 ₦ per \$ on 19 Dec 2026/ }),
    ).toBeVisible();
    const table = screen.getByRole('table', { name: /Every value of/ });
    expect(within(table).getAllByRole('row')).toHaveLength(3);

    await user.type(screen.getByLabelText(/^Date/), '2026-12-19');
    expect(
      screen.getByText(/1,520\.5 ₦ per \$ is already recorded for 19 Dec 2026/),
    ).toBeVisible();
    await user.clear(screen.getByLabelText(/^Date/));
    await user.type(screen.getByLabelText(/^Date/), '2026-12-20');
    await user.type(screen.getByLabelText(/^Value/), '1,531.75');
    await user.type(screen.getByLabelText(/^Note/), 'CBN closing rate');
    await user.click(screen.getByRole('button', { name: 'Record' }));

    expect(
      await screen.findByText('Recorded 1,531.75 ₦ per $ for 20 Dec 2026.'),
    ).toBeVisible();
    expect(sent).toEqual([
      {
        route: 'record',
        body: { date: '2026-12-20', value: 1531.75, note: 'CBN closing rate' },
      },
    ]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows the figures read-only to everyone else', async () => {
    renderAt(`/indicators/${FX.id}`, { manage: false });

    expect(
      await screen.findByRole('heading', { name: FX.name }),
    ).toBeVisible();
    expect(screen.queryByText('Record a value')).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove the value/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
  });
});
