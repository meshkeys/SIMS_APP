import {
  OVERSIGHT_CHECKS,
  type Oversight,
  type OversightCheckKey,
  type OversightItem,
  oversightSchema,
} from '@sims/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json, SESSION } from '@/test/fake-api';

const id = (n: number) =>
  `0192a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, '0')}`;

const task = (n: number, days: number): OversightItem => ({
  kind: 'TASK',
  id: id(100 + n),
  elementId: null,
  initiativeId: id(10),
  code: 'DIG-002',
  title: `Task ${n}`,
  context: 'Mobile Banking 2.0',
  pillar: { code: 'P2', title: 'Digital Transformation' },
  responsible: { name: 'Hassan Danjuma', invited: false },
  detail: `${days} days overdue`,
  dueDate: '2026-10-01',
});

const found: Partial<Record<OversightCheckKey, OversightItem[]>> = {
  OBJECTIVE_NO_INITIATIVES: [
    {
      kind: 'OBJECTIVE',
      id: id(20),
      elementId: id(20),
      initiativeId: null,
      code: 'O1.2',
      title: 'Win SME customers',
      context: null,
      pillar: { code: 'P1', title: 'Revenue Diversification' },
      responsible: null,
      detail: null,
      dueDate: null,
    },
  ],
  WAITING_FOR_INVITEE: [
    {
      ...task(9, 0),
      title: 'Map the journey',
      responsible: { name: 'Ngozi Eze', invited: true },
      detail: 'Task · invitation expired',
      dueDate: null,
    },
  ],
  TASK_OVERDUE: [7, 6, 5, 4, 3, 2, 1].map((n) => task(n, n * 3)),
};

const OVERSIGHT: Oversight = {
  plan: { id: id(1), name: 'FY2024–2026 Strategic Plan' },
  asAt: '2026-10-16T09:00:00.000Z',
  pillars: [
    { id: id(2), code: 'P1', title: 'Revenue Diversification' },
    { id: id(3), code: 'P2', title: 'Digital Transformation' },
  ],
  scope: null,
  counts: { MISSING: 2, OVERDUE: 7, OFF_TRACK: 0 },
  checks: (Object.keys(OVERSIGHT_CHECKS) as OversightCheckKey[]).map((key) => ({
    key,
    group: OVERSIGHT_CHECKS[key],
    total: found[key]?.length ?? 0,
    items: found[key] ?? [],
  })),
  people: [
    {
      name: 'Hassan Danjuma',
      invited: false,
      missing: 0,
      overdue: 7,
      offTrack: 0,
    },
    { name: 'Ngozi Eze', invited: true, missing: 1, overdue: 0, offTrack: 0 },
  ],
};

function renderOversight(roles = SESSION.session.membership.roles) {
  setSession(null);
  window.history.replaceState(null, '', '/oversight');
  const api = fakeApi({
    signedIn: true,
    session: {
      ...SESSION,
      session: {
        ...SESSION.session,
        membership: { ...SESSION.session.membership, roles },
      },
    },
    routes: { 'GET /api/v1/oversight': () => json(200, OVERSIGHT) },
  });
  return { ...api, ...render(<App />), user: userEvent.setup() };
}

describe('Oversight', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(oversightSchema.safeParse(OVERSIGHT).success).toBe(true);
  });

  it('shows the totals, who to follow up with, and each check found', async () => {
    const { user, container, calls } = renderOversight();
    const totals = await screen.findByRole('region', { name: 'Totals' });
    expect(
      within(totals).getByRole('link', { name: /Overdue\s*7/ }),
    ).toBeVisible();

    const people = screen.getByRole('region', {
      name: 'Who to follow up with',
    });
    expect(
      within(people).getByRole('rowheader', { name: 'Ngozi Eze (invited)' }),
    ).toBeVisible();

    const overdue = screen.getByRole('region', { name: 'Tasks overdue · 7' });
    expect(within(overdue).getAllByRole('listitem')).toHaveLength(5);
    expect(
      within(overdue).getByRole('link', { name: /DIG-002\s*Task 7/ }),
    ).toHaveAttribute('href', `/initiatives/${id(10)}`);
    expect(
      within(overdue).getAllByText(
        'Task of Mobile Banking 2.0 — P2 · Digital Transformation',
      )[0],
    ).toBeVisible();
    await user.click(
      within(overdue).getByRole('button', { name: 'Show all 7' }),
    );
    expect(within(overdue).getAllByRole('listitem')).toHaveLength(7);

    const objective = screen.getByRole('region', {
      name: 'Objectives with no initiatives · 1',
    });
    expect(
      within(objective).getByRole('link', { name: /O1\.2\s*Win SME customers/ }),
    ).toHaveAttribute('href', `/strategy?element=${id(20)}`);
    expect(within(objective).getByText('Strategy Office')).toBeVisible();
    expect(screen.getByText('Task · invitation expired')).toBeVisible();
    expect(screen.getByText(/^All clear: initiatives delayed/)).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);

    await user.selectOptions(
      screen.getByLabelText('Show'),
      'P2 · Digital Transformation',
    );
    expect(calls).toContain(`GET /api/v1/oversight?pillarId=${id(3)}`);
  });

  it('is not for heads of unit', async () => {
    renderOversight(['EXECUTIVE_SPONSOR']);
    expect(
      await screen.findByText('For the Strategy Office, MD and Board'),
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Oversight' })).toBeNull();
  });
});
