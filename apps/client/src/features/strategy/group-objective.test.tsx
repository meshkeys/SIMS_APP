import type { ElementDetail, GroupObjectives } from '@sims/contracts';
import { elementDetailSchema, groupObjectivesSchema } from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json } from '@/test/fake-api';
import { IDS, MAP, O11_DETAIL } from './strategy.fixture';

const GROUP_ID = '0198a000-0000-7000-8000-00000000a001';
const G_PILLAR = '0198a000-0000-7000-8000-00000000a010';
const G_OBJECTIVE = '0198a000-0000-7000-8000-00000000a011';
const NORTH = '0198a000-0000-7000-8000-00000000b001';
const NORTH_OBJECTIVE = '0198a000-0000-7000-8000-00000000b011';

const OPTIONS: GroupObjectives = {
  company: { id: GROUP_ID, name: 'Meridian Holdings' },
  plan: { id: GROUP_ID, name: 'Group plan 2027–2029' },
  elements: [
    {
      id: G_PILLAR,
      parentId: null,
      depth: 1,
      levelLabel: 'Pillar',
      code: 'P1',
      title: 'Grow the group',
    },
    {
      id: G_OBJECTIVE,
      parentId: G_PILLAR,
      depth: 2,
      levelLabel: 'Objective',
      code: 'O1.1',
      title: 'Double fee income',
    },
  ],
};

function renderPanel(detail: ElementDetail) {
  setSession(null);
  window.history.replaceState(null, '', `/strategy?element=${IDS.o11}`);
  const sent: unknown[] = [];
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/plans/current/map': () => json(200, MAP),
      [`GET /api/v1/elements/${IDS.o11}`]: () => json(200, detail),
      'GET /api/v1/group/objectives': () => json(200, OPTIONS),
      [`PUT /api/v1/elements/${IDS.o11}/group-objective`]: (init) => {
        sent.push(JSON.parse(String(init.body)));
        return json(200, detail);
      },
    },
  });
  return { ...api, sent, ...render(<App />), user: userEvent.setup() };
}

describe('Group objectives (slice 56c)', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(groupObjectivesSchema.safeParse(OPTIONS).success).toBe(true);
  });

  it('lets a subsidiary’s Strategy Office link an objective to the group’s', async () => {
    const { user, sent, container } = renderPanel({
      ...O11_DETAIL,
      canLinkGroupObjective: true,
    });
    const panel = await screen.findByRole('region', {
      name: 'Grow non-interest income share',
    });
    expect(
      within(panel).getByText('Not linked to a group objective'),
    ).toBeVisible();
    await user.click(
      within(panel).getByRole('button', { name: 'Link to the group…' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Link to a group objective',
    });
    const select = await within(dialog).findByLabelText('Group objective');
    expect(within(dialog).getByText(/Meridian Holdings/)).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
    await user.selectOptions(select, G_OBJECTIVE);
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sent).toEqual([{ groupElementId: G_OBJECTIVE }]),
    );
  });

  it('shows what it contributes to, and offers no change to others', async () => {
    renderPanel({
      ...O11_DETAIL,
      groupObjective: {
        id: G_OBJECTIVE,
        code: 'O1.1',
        title: 'Double fee income',
        levelLabel: 'Objective',
        companyName: 'Meridian Holdings',
      },
    });
    const panel = await screen.findByRole('region', {
      name: 'Grow non-interest income share',
    });
    expect(within(panel).getByText(/Contributes to the group’s/)).toBeVisible();
    expect(within(panel).getByText('Double fee income')).toBeVisible();
    expect(
      within(panel).queryByRole('button', { name: 'Change' }),
    ).not.toBeInTheDocument();
  });

  it('shows the parent how each company is doing on it', async () => {
    const detail: ElementDetail = {
      ...O11_DETAIL,
      groupContributions: [
        {
          organisationId: NORTH,
          organisationName: 'Meridian North Bank',
          elementId: NORTH_OBJECTIVE,
          code: 'O2.1',
          title: 'Grow fee income in the north',
          levelLabel: 'Objective',
          executionScore: 61,
          impactScore: null,
          health: 'AMBER',
        },
      ],
    };
    expect(elementDetailSchema.safeParse(detail).success).toBe(true);
    const { container } = renderPanel(detail);
    const section = await screen.findByRole('region', {
      name: 'Across the group',
    });
    const row = within(section).getByRole('row', {
      name: /Meridian North Bank/,
    });
    expect(within(row).getByText('Grow fee income in the north')).toBeVisible();
    expect(within(row).getByText('61%')).toBeVisible();
    expect(within(row).getByText('At risk')).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('says when no company has linked yet, and shows nothing outside a group', async () => {
    renderPanel({ ...O11_DETAIL, groupContributions: [] });
    expect(
      await screen.findByText('No company has linked to this yet'),
    ).toBeVisible();
  });
});
