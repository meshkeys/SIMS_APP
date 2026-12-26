import {
  type CreatedSubsidiary,
  createdSubsidiarySchema,
  type GroupView,
  groupViewSchema,
} from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json, problem, SESSION } from '@/test/fake-api';

const NORTH = {
  id: '0192a1b2-c3d4-7e5f-8a9b-0c1d2e3f4b01',
  name: 'Meridian North Bank',
  slug: 'meridian-north-bank',
  status: 'ACTIVE' as const,
  createdAt: '2026-12-01T09:00:00.000Z',
};
const SOUTH = {
  ...NORTH,
  id: '0192a1b2-c3d4-7e5f-8a9b-0c1d2e3f4b02',
  name: 'Meridian South Bank',
  slug: 'meridian-south-bank',
  status: 'ONBOARDING' as const,
  createdAt: '2026-12-25T09:00:00.000Z',
};
const CEO = {
  membershipId: '0192a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c01',
  name: 'Ngozi Eze',
  email: 'ngozi.eze@meridian.example',
  jobTitle: 'MD/CEO',
  groupRole: 'GROUP_EXECUTIVE' as const,
};
const CHAIR = {
  membershipId: '0192a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c02',
  name: 'Olumide Adeyemi',
  jobTitle: 'Board Chair',
};

const PARENT: Extract<GroupView, { kind: 'PARENT' }> = {
  kind: 'PARENT',
  subsidiaries: [NORTH],
  oversight: [CEO],
  candidates: [CHAIR],
};

function renderGroup(view: GroupView = PARENT) {
  setSession(null);
  window.history.replaceState(null, '', '/admin?section=group');
  const sent: { path: string; body: unknown }[] = [];
  let current = view;
  fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/group': () => json(200, current),
      'POST /api/v1/group/subsidiaries': (init) => {
        const body = JSON.parse(String(init.body)) as {
          organisationName: string;
          adminEmail: string;
        };
        sent.push({ path: 'subsidiaries', body });
        if (body.adminEmail === 'taken@meridian.example') {
          return problem(
            409,
            'LICENCE_ORGANISATION_LIMIT',
            'The licence allows 2 companies, and all are in use.',
          );
        }
        current = { ...PARENT, subsidiaries: [NORTH, SOUTH] };
        const created: CreatedSubsidiary = {
          subsidiary: SOUTH,
          emailDelivered: true,
          group: current,
        };
        return json(201, created);
      },
      ...Object.fromEntries(
        [CEO.membershipId, CHAIR.membershipId].map((id) => [
          `PUT /api/v1/group/oversight/${id}`,
          (init: RequestInit) => setRole(id, init),
        ]),
      ),
    },
  });
  function setRole(id: string, init: RequestInit) {
    const body = JSON.parse(String(init.body)) as {
      groupRole: string | null;
    };
    sent.push({ path: `oversight/${id}`, body });
    current = {
      ...PARENT,
      oversight:
        body.groupRole === null
          ? []
          : [CEO, { ...CHAIR, email: 'olumide@x', groupRole: 'GROUP_BOARD' }],
      candidates: body.groupRole === null ? [CHAIR, CEO] : [],
    };
    return json(200, current);
  }
  return { ...render(<App />), sent };
}

describe('Administration → Group of companies', () => {
  it('fixtures follow the contract', () => {
    expect(groupViewSchema.parse(PARENT)).toEqual(PARENT);
    expect(
      createdSubsidiarySchema.parse({
        subsidiary: SOUTH,
        emailDelivered: false,
        group: PARENT,
      }).subsidiary,
    ).toEqual(SOUTH);
  });

  it('shows a parent its subsidiaries and oversight, accessibly', async () => {
    const { container } = renderGroup();
    const companies = await screen.findByRole('region', {
      name: 'Subsidiaries',
    });
    expect(within(companies).getByText('Meridian North Bank')).toBeVisible();
    expect(within(companies).getByText('Active')).toBeVisible();
    const oversight = screen.getByRole('region', { name: 'Group oversight' });
    expect(
      within(oversight).getByRole('combobox', {
        name: 'Group role for Ngozi Eze',
      }),
    ).toHaveValue('GROUP_EXECUTIVE');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('adds a company and says its administrator was invited', async () => {
    const user = userEvent.setup();
    const { sent } = renderGroup();
    await user.click(
      await screen.findByRole('button', { name: 'Add a company' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Add a company' });
    await user.type(
      within(dialog).getByRole('textbox', { name: /Company name/ }),
      'Meridian South Bank',
    );
    await user.type(
      within(dialog).getByRole('textbox', { name: /Country/ }),
      'NG',
    );
    await user.type(
      within(dialog).getByRole('textbox', { name: /^Name/ }),
      'Tunde Bakare',
    );
    await user.type(
      within(dialog).getByRole('textbox', { name: /Work email/ }),
      'tunde@south.example',
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Add company' }),
    );

    expect(
      await screen.findByText(
        'Meridian South Bank was added. Tunde Bakare has been emailed an invitation to set it up.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Being set up')).toBeVisible();
    expect(sent[0]).toEqual({
      path: 'subsidiaries',
      body: expect.objectContaining({
        organisationName: 'Meridian South Bank',
        country: 'NG',
        adminName: 'Tunde Bakare',
        adminEmail: 'tunde@south.example',
      }),
    });
  });

  it('checks the form and says why a company was refused', async () => {
    const user = userEvent.setup();
    renderGroup();
    await user.click(
      await screen.findByRole('button', { name: 'Add a company' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Add company' }),
    );
    expect(
      await within(dialog).findByText('Use a two-letter country code, e.g. NG'),
    ).toBeVisible();

    await user.type(
      within(dialog).getByRole('textbox', { name: /Company name/ }),
      'Meridian West',
    );
    await user.type(
      within(dialog).getByRole('textbox', { name: /Country/ }),
      'NG',
    );
    await user.type(
      within(dialog).getByRole('textbox', { name: /^Name/ }),
      'Ada Obi',
    );
    await user.type(
      within(dialog).getByRole('textbox', { name: /Work email/ }),
      'taken@meridian.example',
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Add company' }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The licence allows 2 companies, and all are in use.',
    );
  });

  it('gives and takes away group roles', async () => {
    const user = userEvent.setup();
    const { sent } = renderGroup();
    const oversight = await screen.findByRole('region', {
      name: 'Group oversight',
    });
    await user.selectOptions(
      within(oversight).getByRole('combobox', { name: 'Person' }),
      CHAIR.membershipId,
    );
    await user.selectOptions(
      within(oversight).getByRole('combobox', { name: 'Group role' }),
      'GROUP_BOARD',
    );
    await user.click(
      within(oversight).getByRole('button', { name: 'Give group role' }),
    );
    expect(
      await within(oversight).findByText('Olumide Adeyemi is now group board.'),
    ).toBeVisible();
    expect(sent.at(-1)).toEqual({
      path: `oversight/${CHAIR.membershipId}`,
      body: { groupRole: 'GROUP_BOARD' },
    });

    await user.click(
      within(oversight).getAllByRole('button', { name: 'Remove' })[0]!,
    );
    await waitFor(() =>
      expect(sent.at(-1)).toEqual({
        path: `oversight/${CEO.membershipId}`,
        body: { groupRole: null },
      }),
    );
    expect(
      await within(oversight).findByText('Nobody has a group role yet'),
    ).toBeVisible();
  });

  it('shows a subsidiary its parent and who can see it', async () => {
    renderGroup({
      kind: 'SUBSIDIARY',
      parent: {
        id: SESSION.session.organisation.id,
        name: 'Meridian Holdings',
      },
      viewers: [CEO],
    });
    const card = await screen.findByRole('region', {
      name: 'Group of companies',
    });
    expect(card).toHaveTextContent(
      'This company is a subsidiary of Meridian Holdings.',
    );
    expect(within(card).getByText('Ngozi Eze')).toBeVisible();
    expect(within(card).getByText('Group executive')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Add a company' }),
    ).not.toBeInTheDocument();
  });
});

describe('looking into a subsidiary from the group', () => {
  const GROUP_VIEW = {
    ...SESSION,
    session: {
      ...SESSION.session,
      organisation: {
        ...SESSION.session.organisation,
        id: NORTH.id,
        name: NORTH.name,
      },
      membership: {
        ...SESSION.session.membership,
        roles: ['CEO'],
        groupView: true,
      },
      organisations: [
        {
          id: SESSION.session.organisation.id,
          name: 'Meridian Financial Group',
          slug: 'meridian',
          roles: ['STRATEGY_OFFICE', 'SYSTEM_ADMIN'],
          groupView: false,
        },
        {
          id: NORTH.id,
          name: NORTH.name,
          slug: NORTH.slug,
          roles: ['CEO'],
          groupView: true,
        },
      ],
    },
  } as typeof SESSION;

  it('says it is view only, with a way back', async () => {
    setSession(null);
    window.history.replaceState(null, '', '/my-work');
    fakeApi({ signedIn: true, session: GROUP_VIEW });
    render(<App />);
    expect(
      await screen.findByText(
        /You are viewing Meridian North Bank from the group/,
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Back to Meridian Financial Group' }),
    ).toBeVisible();
  });

  it('marks group companies in the switcher', async () => {
    const user = userEvent.setup();
    setSession(null);
    window.history.replaceState(null, '', '/my-work');
    fakeApi({
      signedIn: true,
      session: {
        ...SESSION,
        session: {
          ...SESSION.session,
          organisations: GROUP_VIEW.session.organisations,
        },
      } as typeof SESSION,
    });
    render(<App />);
    expect(screen.queryByText(/from the group/)).not.toBeInTheDocument();
    const [account] = await screen.findAllByRole('button', {
      name: 'Account: Amara Bello',
    });
    await user.click(account!);
    const item = await screen.findByRole('menuitem', {
      name: /Meridian North Bank/,
    });
    expect(item).toHaveTextContent('Group view');
  });
});
