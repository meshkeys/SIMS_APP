import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { DEMO_PASSWORD, emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import {
  LICENCE_BEGIN,
  LICENCE_END,
} from '../../src/domain/licensing/licence-codec.js';
import { LicenceService } from '../../src/modules/licensing/licence.service.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';
import { testLicence } from '../setup/test-licence.js';

const ADMIN = emailFor('strategyHead'); // Strategy Office + system administrator
const ANALYST = emailFor('strategyAnalyst'); // Strategy Office, not an administrator

const START = new Date('2027-02-01T09:00:00Z');
const day = (iso: string) => new Date(`${iso}T09:00:00Z`);

const newOrg = (email: string) => ({
  organisationName: 'Second Company',
  sector: 'PRIVATE',
  country: 'ng',
  name: 'Grace Hopper',
  email,
  password: 'correct-horse-battery',
});

describe('Licensing (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const clock = new FixedClock(START);
  const saved = process.env.SIMS_LICENCE;

  const http = () => request(app.getHttpServer());
  const call = async (
    as: string,
    method: 'get' | 'post' | 'put' | 'delete',
    path: string,
    body?: object,
  ) => {
    const bearer = await token(as);
    return http()
      [method](`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' })
      .send(body);
  };
  const install = (text: string) => call(ADMIN, 'put', '/licence', { text });
  const invite = (email: string) =>
    call(ADMIN, 'post', '/invitations', {
      email,
      roles: ['INITIATIVE_OWNER'],
    });
  const forget = () => app.get(LicenceService).forget();
  const at = (when: Date) => {
    clock.set(when);
    forget();
  };

  beforeAll(async () => {
    // This suite starts without a licence, to see the trial.
    delete process.env.SIMS_LICENCE;
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [{ provide: CLOCK, useValue: clock }],
    });
    token = signInAs(app);
  });

  afterAll(async () => {
    process.env.SIMS_LICENCE = saved;
    // The next suite or picture run starts a fresh trial.
    await admin.query(`DELETE FROM "Installation"`);
    await app.close();
    await admin.end();
  });

  describe('without a licence', () => {
    it('runs a 30-day trial from the day the install started', async () => {
      const status = await call(ANALYST, 'get', '/licence/status');
      expect(status.status).toBe(200);
      expect(status.body).toEqual({
        state: 'TRIAL',
        trial: true,
        readOnly: false,
        endsOn: '2027-03-02',
        daysLeft: 29,
        readOnlyFrom: '2027-03-03',
      });
    });

    it('shows the details to system administrators only', async () => {
      expect((await call(ANALYST, 'get', '/licence')).status).toBe(403);
      const detail = await call(ADMIN, 'get', '/licence');
      expect(detail.status).toBe(200);
      expect(detail.body).toMatchObject({
        state: 'TRIAL',
        source: 'NONE',
        licence: null,
        problem: null,
        trialStartedOn: '2027-02-01',
        canInstall: true,
        usage: { organisations: 1, pendingInvitations: 0 },
      });
      expect(detail.body.usage.users).toBeGreaterThan(5);
    });
  });

  describe('installing a licence', () => {
    it('refuses text that is not a licence, or was changed', async () => {
      const junk = await install('hello');
      expect(junk.status).toBe(422);
      expect(junk.body.code).toBe('LICENCE_INVALID');

      // A licence for 5 people, edited to say 5000: the signature no longer fits.
      const real = testLicence({ maxUsers: 5 });
      const token = real
        .slice(
          real.indexOf(LICENCE_BEGIN) + LICENCE_BEGIN.length,
          real.indexOf(LICENCE_END),
        )
        .replace(/\s+/g, '');
      const [body, signature] = token.split('.') as [string, string];
      const terms = JSON.parse(Buffer.from(body, 'base64url').toString());
      const edited = Buffer.from(
        JSON.stringify({ ...terms, maxUsers: 5000 }),
      ).toString('base64url');
      const forged = `${LICENCE_BEGIN}\n${edited}.${signature}\n${LICENCE_END}`;
      const changed = await install(forged);
      expect(changed.status).toBe(422);
      expect(changed.body.code).toBe('LICENCE_INVALID');
    });

    it('refuses one that allows fewer people than have access', async () => {
      const response = await install(testLicence({ maxUsers: 2 }));
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('LICENCE_TOO_SMALL');
      expect(response.body.detail).toMatch(/allows 2 people/);
    });

    it('installs one, records it in the audit log, and the trial is over', async () => {
      const users = (await call(ADMIN, 'get', '/licence')).body.usage
        .users as number;
      const text = testLicence({
        id: 'SIMS-2027-ACME',
        licensee: 'Meridian Group',
        kind: 'PAID',
        maxUsers: users + 1,
        maxOrganisations: 1,
        issuedOn: '2027-01-20',
        expiresOn: '2027-12-31',
      });
      // Pasted from an email: text around it and broken lines are fine.
      const response = await install(`Your licence:\n\n${text}\nThanks`);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        state: 'ACTIVE',
        readOnly: false,
        endsOn: '2027-12-31',
        source: 'ADMINISTRATION',
        licence: {
          id: 'SIMS-2027-ACME',
          licensee: 'Meridian Group',
          kind: 'PAID',
          maxUsers: users + 1,
          maxOrganisations: 1,
        },
        installedBy: expect.stringContaining(ADMIN),
      });

      const audit = await admin.query(
        `SELECT after->>'id' AS licence, after->>'maxUsers' AS users FROM "AuditEvent" WHERE action = 'LICENCE_INSTALLED'`,
      );
      expect(audit.rows).toEqual([
        { licence: 'SIMS-2027-ACME', users: String(users + 1) },
      ]);
    });
  });

  describe('limits', () => {
    it('holds a place for each invitation, and refuses one past the limit', async () => {
      expect((await invite('first.new@meridian.example')).status).toBe(201);
      // Inviting the same person again takes no second place.
      expect((await invite('first.new@meridian.example')).status).toBe(201);

      const over = await invite('second.new@meridian.example');
      expect(over.status).toBe(409);
      expect(over.body.code).toBe('LICENCE_USER_LIMIT');
      expect(over.body.detail).toMatch(/invitation not yet accepted/);
    });

    it('refuses a new company past the licence', async () => {
      const response = await http()
        .post('/api/v1/auth/signup')
        .send(newOrg('grace@second.example'));
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('LICENCE_ORGANISATION_LIMIT');
    });
  });

  describe('when it ends', () => {
    it('warns 30 days ahead, then gives 14 days of grace', async () => {
      at(day('2027-12-10'));
      expect(
        (await call(ANALYST, 'get', '/licence/status')).body,
      ).toMatchObject({
        state: 'ENDING_SOON',
        daysLeft: 21,
        readOnlyFrom: '2028-01-15',
      });
      at(day('2028-01-05'));
      expect(
        (await call(ANALYST, 'get', '/licence/status')).body,
      ).toMatchObject({ state: 'GRACE', readOnly: false });
      // Still works in the grace period.
      expect(
        (
          await call(
            ADMIN,
            'delete',
            '/invitations/00000000-0000-7000-8000-000000000000',
          )
        ).status,
      ).not.toBe(403);
    });

    it('is read-only after the grace period, but signing in and reading work', async () => {
      at(day('2028-01-15'));
      expect(
        (await call(ANALYST, 'get', '/licence/status')).body,
      ).toMatchObject({ state: 'LOCKED', readOnly: true });

      const change = await invite('third.new@meridian.example');
      expect(change.status).toBe(403);
      expect(change.body.code).toBe('LICENCE_READ_ONLY');
      expect(change.body.detail).toMatch(
        /the licence ended on 31 December 2027/,
      );

      const login = await http()
        .post('/api/v1/auth/login')
        .send({ email: ANALYST, password: DEMO_PASSWORD });
      expect(login.status).toBe(200);
      expect((await call(ANALYST, 'get', '/auth/me')).status).toBe(200);
    });

    it('is back to normal once a new licence is installed', async () => {
      const response = await install(
        testLicence({
          id: 'SIMS-2028-RENEW',
          issuedOn: '2028-01-15',
          expiresOn: '2028-12-31',
        }),
      );
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ state: 'ACTIVE', readOnly: false });
      expect((await invite('third.new@meridian.example')).status).toBe(201);
    });
  });

  describe('a trial that ended', () => {
    it('is read-only too', async () => {
      await admin.query(
        `UPDATE "Installation" SET licence = NULL, "startedAt" = '2028-01-01T00:00:00Z'`,
      );
      at(day('2028-02-01'));
      const status = await call(ANALYST, 'get', '/licence/status');
      expect(status.body).toMatchObject({
        state: 'LOCKED',
        readOnly: true,
        endsOn: '2028-01-30',
      });
      const change = await invite('fourth.new@meridian.example');
      expect(change.body.detail).toMatch(/the trial ended on 30 January 2028/);
    });
  });

  describe('a licence in the server settings', () => {
    let configured: NestExpressApplication;

    beforeAll(async () => {
      process.env.SIMS_LICENCE = testLicence({ licensee: 'From settings' });
      configured = await createTestApp();
      delete process.env.SIMS_LICENCE;
    });
    afterAll(() => configured.close());

    it('is used, and cannot be replaced from the app', async () => {
      const bearer = await signInAs(configured)(ADMIN);
      const detail = await request(configured.getHttpServer())
        .get('/api/v1/licence')
        .auth(bearer, { type: 'bearer' });
      expect(detail.body).toMatchObject({
        source: 'SERVER_SETTINGS',
        canInstall: false,
        licence: { licensee: 'From settings' },
      });
      const replace = await request(configured.getHttpServer())
        .put('/api/v1/licence')
        .auth(bearer, { type: 'bearer' })
        .send({ text: testLicence() });
      expect(replace.status).toBe(409);
      expect(replace.body.code).toBe('LICENCE_FROM_SETTINGS');
    });

    it('reports one that does not check out, and runs the trial instead', async () => {
      process.env.SIMS_LICENCE = `${LICENCE_BEGIN}\nabc\n${LICENCE_END}`;
      const broken = await createTestApp({
        overrides: [{ provide: CLOCK, useValue: new FixedClock(START) }],
      });
      delete process.env.SIMS_LICENCE;
      try {
        const bearer = await signInAs(broken)(ADMIN);
        const detail = await request(broken.getHttpServer())
          .get('/api/v1/licence')
          .auth(bearer, { type: 'bearer' });
        expect(detail.body).toMatchObject({
          state: 'TRIAL',
          source: 'SERVER_SETTINGS',
          licence: null,
          problem: 'MALFORMED',
        });
      } finally {
        await broken.close();
      }
    });
  });
});
