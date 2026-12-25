import {
  type LicenceDetail,
  licenceDetailSchema,
  type LicenceStatus,
  licenceStatusSchema,
} from '@sims/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app';
import { setSession } from '@/lib/api/session-token';
import { axeViolations } from '@/test/axe';
import { fakeApi, json, problem, SESSION } from '@/test/fake-api';

const TRIAL: LicenceDetail = {
  state: 'TRIAL',
  trial: true,
  readOnly: false,
  endsOn: '2027-01-23',
  daysLeft: 29,
  readOnlyFrom: '2027-01-24',
  source: 'NONE',
  licence: null,
  problem: null,
  trialStartedOn: '2026-12-25',
  installedAt: null,
  installedBy: null,
  usage: { users: 28, pendingInvitations: 2, organisations: 1 },
  canInstall: true,
};

const LICENSED: LicenceDetail = {
  ...TRIAL,
  state: 'ACTIVE',
  trial: false,
  endsOn: '2027-12-31',
  daysLeft: 371,
  readOnlyFrom: '2028-01-15',
  source: 'ADMINISTRATION',
  licence: {
    id: 'SIMS-2026-1A2B3C4D',
    licensee: 'Meridian Financial Group',
    kind: 'PAID',
    maxUsers: 50,
    maxOrganisations: 3,
    issuedOn: '2026-12-25',
    expiresOn: '2027-12-31',
  },
  installedAt: '2026-12-25T09:00:00.000Z',
  installedBy: 'Amara Bello (amara.bello@meridian.example)',
};

const LICENCE_TEXT =
  '-----BEGIN SIMS LICENCE-----\nabc.def\n-----END SIMS LICENCE-----\n';

function renderLicence(detail: LicenceDetail = TRIAL) {
  setSession(null);
  window.history.replaceState(null, '', '/admin?section=licence');
  const sent: unknown[] = [];
  const api = fakeApi({
    signedIn: true,
    routes: {
      'GET /api/v1/licence': () => json(200, detail),
      'GET /api/v1/licence/status': () => json(200, detail),
      'PUT /api/v1/licence': (init) => {
        const body = JSON.parse(String(init.body)) as { text: string };
        sent.push(body);
        return body.text.includes('BEGIN SIMS LICENCE')
          ? json(200, LICENSED)
          : problem(422, 'LICENCE_INVALID', 'This is not a SIMS licence.');
      },
    },
  });
  const view = render(<App />);
  return { ...view, sent, api };
}

describe('Administration → Licence', () => {
  it('fixtures follow the contract', () => {
    expect(licenceDetailSchema.parse(TRIAL)).toEqual(TRIAL);
    expect(licenceDetailSchema.parse(LICENSED)).toEqual(LICENSED);
  });

  it('shows the trial and what is used, accessibly', async () => {
    const { container } = renderLicence();
    const card = await screen.findByRole('region', { name: 'Licence' });
    expect(within(card).getByText('Trial')).toBeInTheDocument();
    expect(
      within(card).getByText(/Trial: 29 days left\. It ends on 23 Jan 2027/),
    ).toBeInTheDocument();
    expect(within(card).getByText('28 (no limit)')).toBeInTheDocument();
    expect(
      within(card).getByText(/2 invitations not yet accepted/),
    ).toBeInTheDocument();
    // The notice at the top would say the same: not shown here.
    expect(screen.getAllByText(/Trial: 29 days left/)).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('installs a pasted licence and shows what it allows', async () => {
    const user = userEvent.setup();
    const { sent } = renderLicence();
    const box = await screen.findByRole('textbox', { name: /^Licence/ });
    await user.click(box);
    await user.paste(LICENCE_TEXT);
    await user.click(screen.getByRole('button', { name: 'Install licence' }));

    expect(
      await screen.findByText(
        'Licence for Meridian Financial Group installed.',
      ),
    ).toBeInTheDocument();
    expect(sent).toEqual([{ text: LICENCE_TEXT }]);
    const card = screen.getByRole('region', { name: 'Licence' });
    expect(within(card).getByText('Active')).toBeInTheDocument();
    expect(within(card).getByText('28 of 50')).toBeInTheDocument();
    expect(within(card).getByText('1 of 3')).toBeInTheDocument();
    expect(within(card).getByText('SIMS-2026-1A2B3C4D')).toBeInTheDocument();
  });

  it('reads a chosen licence file', async () => {
    const user = userEvent.setup();
    const { sent, container } = renderLicence();
    await screen.findByRole('button', { name: 'Choose licence file' });
    const input =
      container.querySelector<HTMLInputElement>('input[type=file]')!;
    await user.upload(
      input,
      new File([LICENCE_TEXT], 'Meridian.sims-licence', { type: '' }),
    );
    expect(
      await screen.findByText('From Meridian.sims-licence'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Install licence' }));
    await waitFor(() => expect(sent).toEqual([{ text: LICENCE_TEXT }]));
  });

  it('says why a licence was refused', async () => {
    const user = userEvent.setup();
    renderLicence();
    await user.click(await screen.findByRole('textbox', { name: /^Licence/ }));
    await user.paste('hello');
    await user.click(screen.getByRole('button', { name: 'Install licence' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This is not a SIMS licence.',
    );
  });

  it('cannot be replaced here when the server provides it', async () => {
    renderLicence({
      ...LICENSED,
      source: 'SERVER_SETTINGS',
      canInstall: false,
    });
    expect(
      await screen.findByText(/From the server’s settings/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Install licence' }),
    ).not.toBeInTheDocument();
  });
});

describe('the licence notice', () => {
  const OWNER = {
    ...SESSION,
    session: {
      ...SESSION.session,
      membership: {
        ...SESSION.session.membership,
        roles: ['INITIATIVE_OWNER'],
      },
    },
  } as typeof SESSION;

  function renderHome(status: LicenceStatus, session = SESSION) {
    setSession(null);
    window.history.replaceState(null, '', '/my-work');
    fakeApi({
      signedIn: true,
      session,
      routes: { 'GET /api/v1/licence/status': () => json(200, status) },
    });
    return render(<App />);
  }

  const LOCKED: LicenceStatus = licenceStatusSchema.parse({
    state: 'LOCKED',
    trial: false,
    readOnly: true,
    endsOn: '2026-12-01',
    daysLeft: -24,
    readOnlyFrom: '2026-12-16',
  });

  it('tells everyone when SIMS is read-only', async () => {
    renderHome(LOCKED, OWNER);
    const notice = await screen.findByText(/SIMS is read-only/);
    expect(notice).toHaveTextContent('The licence ended on 1 Dec 2026.');
    expect(
      screen.getByText(
        'Ask your system administrator to install a new licence.',
      ),
    ).toBeInTheDocument();
  });

  it('keeps the trial between system administrators', async () => {
    const trial = licenceStatusSchema.parse({
      state: 'TRIAL',
      trial: true,
      readOnly: false,
      endsOn: '2027-01-23',
      daysLeft: 29,
      readOnlyFrom: '2027-01-24',
    });
    renderHome(trial, OWNER);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText(/Trial:/)).not.toBeInTheDocument();
  });

  it('shows system administrators the trial, with a way to the licence', async () => {
    renderHome(
      licenceStatusSchema.parse({
        state: 'TRIAL',
        trial: true,
        readOnly: false,
        endsOn: '2027-01-23',
        daysLeft: 29,
        readOnlyFrom: '2027-01-24',
      }),
    );
    expect(await screen.findByText(/Trial: 29 days left/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Install a licence' }),
    ).toHaveAttribute('href', '/admin?section=licence');
  });
});
