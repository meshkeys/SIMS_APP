import { elementDetailSchema, strategyMapSchema } from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json, problem, SESSION } from '@/test/fake-api';
import { IDS, MAP, O11_DETAIL, P1_DETAIL } from './strategy.fixture';

function renderMap(
  path = '/strategy',
  options: {
    roles?: (typeof SESSION.session.membership.roles)[number][];
    map?: () => Response;
    create?: (body: unknown) => Response;
    remove?: () => Response;
  } = {},
) {
  window.history.replaceState(null, '', path);
  const created: unknown[] = [];
  const updated: unknown[] = [];
  const deleted: string[] = [];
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
      'GET /api/v1/plans/current/map': () => options.map?.() ?? json(200, MAP),
      [`GET /api/v1/elements/${IDS.o11}`]: () => json(200, O11_DETAIL),
      [`GET /api/v1/elements/${IDS.revenue}`]: () => json(200, P1_DETAIL),
      [`PATCH /api/v1/elements/${IDS.o11}`]: (init) => {
        updated.push(JSON.parse(String(init.body)));
        return json(200, O11_DETAIL);
      },
      [`DELETE /api/v1/elements/${IDS.o11}`]: () => {
        deleted.push(IDS.o11);
        return options.remove?.() ?? new Response(null, { status: 204 });
      },
      [`DELETE /api/v1/initiatives/${O11_DETAIL.pipeline[0]!.initiativeId}`]:
        () => {
          deleted.push('REV-009');
          return new Response(null, { status: 204 });
        },
      // The objective the add-dialog test creates.
      [`GET /api/v1/elements/${IDS.o12}`]: () =>
        json(200, { ...O11_DETAIL, id: IDS.o12, title: 'New objective' }),
      [`POST /api/v1/plans/${IDS.plan}/elements`]: (init) => {
        const body: unknown = JSON.parse(String(init.body));
        created.push(body);
        return (
          options.create?.(body) ??
          json(201, { ...O11_DETAIL, id: IDS.o12, title: 'New objective' })
        );
      },
    },
  });
  return {
    ...api,
    created,
    updated,
    deleted,
    ...render(<App />),
    user: userEvent.setup(),
  };
}

beforeEach(() => setSession(null));

describe('Strategy map', () => {
  it('uses fixtures that satisfy the contract', () => {
    expect(strategyMapSchema.safeParse(MAP).success).toBe(true);
    expect(elementDetailSchema.safeParse(O11_DETAIL).success).toBe(true);
    expect(elementDetailSchema.safeParse(P1_DETAIL).success).toBe(true);
  });

  it('shows the plan as pillars holding objectives, in the plan’s own words', async () => {
    const { container } = renderMap();

    expect(
      await screen.findByRole('heading', {
        name: 'From strategy to execution',
      }),
    ).toBeVisible();
    expect(document.title).toBe('Strategy map · SIMS');
    expect(screen.getByText(/v3 approved 12 Jan 2026/)).toBeVisible();
    expect(
      screen.getByText(/Pillar → Objective → KPI → initiative/),
    ).toBeVisible();

    const banner = screen.getByRole('region', { name: 'Strategic aspiration' });
    expect(within(banner).getByText(/most trusted diversified/)).toBeVisible();
    expect(
      within(banner).getByText('Objectives').closest('div'),
    ).toHaveTextContent('3');

    expect(screen.getByText('Pillar 01')).toBeVisible();
    expect(screen.getByText('Sponsor: ED, Business')).toBeVisible();
    // Headline KPIs in natural units, health in words.
    expect(screen.getByText('Non-interest income: 18% → 30%')).toBeVisible();
    expect(
      screen.getByText('Institutional clients: 40 clients → 120 clients'),
    ).toBeVisible();
    expect(screen.getByText(/5 initiatives · off track/)).toBeVisible();

    expect(
      screen.getByText(
        'Select any pillar or objective to see what is delivering it',
      ),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('opens an objective’s KPIs and contributors, kept in the URL', async () => {
    const { user, container } = renderMap();
    await user.click(
      await screen.findByRole('link', {
        name: /Grow non-interest income share/,
      }),
    );

    const panel = await screen.findByRole('region', {
      name: 'Grow non-interest income share',
    });
    expect(window.location.search).toBe(`?element=${IDS.o11}`);
    expect(
      screen.getByRole('link', { name: /Grow non-interest income share/ }),
    ).toHaveAttribute('aria-current', 'page');

    expect(
      within(panel).getByText('Objective owner: Head, Business Development'),
    ).toBeVisible();
    const row = within(panel).getByRole('row', {
      name: /Non-interest income share/,
    });
    expect(within(row).getByText('23%')).toBeVisible();
    expect(within(row).getByText('FY2026')).toBeVisible();
    expect(within(row).getByRole('meter')).toHaveAttribute(
      'aria-valuenow',
      '42',
    );

    expect(
      within(panel).getByText('REV-001 · Primary contributor · 50%'),
    ).toBeVisible();
    // Drafts are listed too, apart from the delivering work.
    expect(within(panel).getByText('Draft')).toBeVisible();
    expect(
      within(panel).getByRole('link', { name: 'Add initiative' }),
    ).toHaveAttribute('href', `/initiatives/new?objective=${IDS.o11}`);
    expect(
      within(panel).getByRole('link', { name: 'Wealth advisory pilot' }),
    ).toHaveAttribute(
      'href',
      `/initiatives/${O11_DETAIL.pipeline[0]!.initiativeId}`,
    );
    expect(within(panel).getByText('At risk')).toBeVisible();
    expect(
      within(panel).getByText('1 restricted initiative not shown.'),
    ).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lets the Strategy Office add an objective under a pillar', async () => {
    const { user, created } = renderMap();
    await user.click(
      await screen.findByRole('button', {
        name: 'Add objective to Revenue Diversification',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Add objective' });
    // It starts under the pillar whose button was used.
    expect(within(dialog).getByLabelText('Under')).toHaveValue(IDS.revenue);

    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Required')).toBeVisible();

    await user.selectOptions(
      within(dialog).getByLabelText('Under'),
      within(dialog).getByRole('option', {
        name: /P2 · Digital Transformation/,
      }),
    );
    await user.type(
      within(dialog).getByLabelText(/Title/),
      'Modernise core platforms',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));

    await screen.findByRole('region', { name: 'New objective' });
    // Blank optional fields are omitted (code) or cleared (description).
    expect(created).toEqual([
      {
        parentId: IDS.digital,
        title: 'Modernise core platforms',
        description: null,
      },
    ]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('adds a new pillar from its own button, at the top level', async () => {
    const { user, created } = renderMap();
    await user.click(await screen.findByRole('button', { name: 'Add pillar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add pillar' });

    expect(within(dialog).getByLabelText('Under')).toHaveValue('');
    await user.type(within(dialog).getByLabelText(/Title/), 'Sustainability');
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));

    await waitFor(() =>
      expect(created).toEqual([{ title: 'Sustainability', description: null }]),
    );
  });

  it('opens a pillar with every objective and their initiatives', async () => {
    const { user } = renderMap();
    await user.click(
      await screen.findByRole('link', { name: /Revenue Diversification/ }),
    );
    const panel = await screen.findByRole('region', {
      name: 'Revenue Diversification',
    });
    expect(
      within(panel).getByRole('heading', {
        name: 'Objectives under this pillar',
      }),
    ).toBeVisible();
    expect(within(panel).getByText('Grow fee income')).toBeVisible();
    expect(
      within(panel).getByText('Expand Institutional Partnerships'),
    ).toBeVisible();
    expect(within(panel).getByText('Wealth advisory pilot')).toBeVisible();
    expect(within(panel).getByText('No initiatives yet.')).toBeVisible();

    // Adding from the pillar starts under it.
    await user.click(
      within(panel).getByRole('button', { name: 'Add objective' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Add objective' });
    expect(within(dialog).getByLabelText('Under')).toHaveValue(IDS.revenue);
  });

  it('edits an objective from its panel', async () => {
    const { user, updated } = renderMap(`/strategy?element=${IDS.o11}`);
    const panel = await screen.findByRole('region', {
      name: 'Grow non-interest income share',
    });
    await user.click(
      within(panel).getByRole('button', { name: 'Edit objective' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Edit objective',
    });
    const title = within(dialog).getByLabelText(/Title/);
    await user.clear(title);
    await user.type(title, 'Grow fee and commission income');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' }),
    );

    await waitFor(() =>
      expect(updated).toEqual([
        expect.objectContaining({
          title: 'Grow fee and commission income',
          code: 'O1.1',
          ownerId: O11_DETAIL.owner!.membershipId,
        }),
      ]),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('deletes an objective, or says why it cannot', async () => {
    const { user, deleted } = renderMap(`/strategy?element=${IDS.o11}`, {
      remove: () =>
        problem(
          409,
          'ELEMENT_IN_USE',
          'O1.1 still has 0 sub-item(s), 1 KPI(s) and 2 linked initiative(s). Move or remove them first.',
        ),
    });
    const panel = await screen.findByRole('region', {
      name: 'Grow non-interest income share',
    });
    await user.click(within(panel).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Delete this objective?',
    });
    expect(within(dialog).getByText(/Something is still linked/)).toBeVisible();
    await user.click(
      within(dialog).getByRole('button', { name: 'Delete objective' }),
    );
    expect(
      await within(dialog).findByText(/Move or remove them first/),
    ).toBeVisible();
    expect(deleted).toEqual([IDS.o11]);
  });

  it('deletes a draft initiative from the map', async () => {
    const { user, deleted } = renderMap(`/strategy?element=${IDS.o11}`);
    const panel = await screen.findByRole('region', {
      name: 'Grow non-interest income share',
    });
    await user.click(
      within(panel).getByRole('button', {
        name: 'Delete draft Wealth advisory pilot',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Delete this draft initiative?',
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'Delete draft' }),
    );
    await waitFor(() => expect(deleted).toEqual(['REV-009']));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('hides editing from people who cannot change the plan', async () => {
    renderMap('/strategy', { roles: ['INITIATIVE_OWNER'] });
    await screen.findByRole('heading', { name: 'From strategy to execution' });
    expect(
      screen.queryByRole('button', { name: /Add/ }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('link', { name: /Grow non-interest income share/ }),
    );
    await screen.findByRole('region', {
      name: 'Grow non-interest income share',
    });
    expect(
      screen.queryByRole('button', { name: /Edit|Delete/ }),
    ).not.toBeInTheDocument();
  });

  it('explains when there is no plan yet', async () => {
    renderMap('/strategy', {
      map: () =>
        problem(404, 'NO_PLAN', 'This organisation has no strategic plan yet.'),
    });
    expect(await screen.findByText('No strategic plan yet')).toBeVisible();
  });
});
