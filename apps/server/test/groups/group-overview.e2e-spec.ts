import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { DEMO_PASSWORD, emailFor } from '../../prisma/seed/demo/people.js';
import { MAILER } from '../../src/infrastructure/mail/index.js';
import { createAdminPool } from '../setup/admin-db.js';
import { cookieFrom, createTestApp } from '../setup/create-app.js';
import { loadDemo } from '../setup/demo.js';
import { FakeMailer } from '../setup/fake-mailer.js';

const ADMIN = emailFor('strategyHead'); // Strategy Office + system administrator
const CEO = emailFor('ceo');
const CHAIR = emailFor('boardChair');
const SPONSOR = emailFor('edBusiness');
const NORTH_ADMIN = 'chika.obi@meridian-north.example';

/** Group oversight: every company side by side (slice 56d, ADR-076). */
describe('Group overview (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  const mailer = new FakeMailer();
  let parent = '';
  let north = '';

  const http = () => request(app.getHttpServer());
  const signIn = async (email: string, password = DEMO_PASSWORD) => {
    const response = await http()
      .post('/api/v1/auth/login')
      .send({ email, password });
    if (response.status !== 200) throw new Error(`Sign-in failed for ${email}`);
    return {
      token: response.body.accessToken as string,
      cookie: cookieFrom(response, 'sims_rt')!,
      session: response.body.session,
    };
  };
  const get = (token: string, path: string) =>
    http().get(`/api/v1${path}`).auth(token, { type: 'bearer' });
  const membershipOf = async (email: string) =>
    (
      await admin.query(
        `SELECT m.id FROM "Membership" m JOIN "User" u ON u.id = m."userId"
         WHERE u.email = $1 AND m."organisationId" = $2`,
        [email, parent],
      )
    ).rows[0].id as string;

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [{ provide: MAILER, useValue: mailer }],
    });
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('is not offered to a company on its own', async () => {
    const amara = await signIn(ADMIN);
    parent = amara.session.organisation.id;
    expect(amara.session.membership.groupOverview).toBe(false);
    expect((await get(amara.token, '/group/overview')).body).toEqual({
      companies: [],
    });
  });

  it('lists every company side by side once there is a group', async () => {
    let amara = await signIn(ADMIN);
    const created = await http()
      .post('/api/v1/group/subsidiaries')
      .auth(amara.token, { type: 'bearer' })
      .send({
        organisationName: 'Meridian North Bank',
        sector: 'PRIVATE',
        country: 'ng',
        currency: 'ghs',
        timezone: 'Africa/Lagos',
        adminName: 'Chika Obi',
        adminEmail: NORTH_ADMIN,
        adminJobTitle: 'Managing Director',
      });
    expect(created.status).toBe(201);
    north = created.body.subsidiary.id;

    amara = await signIn(ADMIN);
    expect(amara.session.membership.groupOverview).toBe(true);
    const overview = await get(amara.token, '/group/overview');
    expect(overview.status).toBe(200);
    const [own, sub] = overview.body.companies;
    expect(overview.body.companies).toHaveLength(2);

    // The holding company first, with figures that match its own data.
    const facts = (
      await admin.query(
        `SELECT
           count(*) FILTER (WHERE i.status = 'ACTIVE')::int AS active,
           count(*) FILTER (WHERE i.status = 'ON_HOLD')::int AS on_hold,
           (SELECT count(*)::int FROM "RiskIssue" r
             WHERE r."organisationId" = $1 AND r.status = 'OPEN' AND r.type = 'RISK') AS risks,
           (SELECT count(*)::int FROM "RiskIssue" r
             WHERE r."organisationId" = $1 AND r.status = 'OPEN' AND r.type = 'ISSUE') AS issues
         FROM "Initiative" i WHERE i."organisationId" = $1`,
        [parent],
      )
    ).rows[0];
    expect(own).toMatchObject({
      id: parent,
      relation: 'PARENT',
      status: 'ACTIVE',
      currency: 'NGN',
      initiatives: { active: facts.active, onHold: facts.on_hold },
      risks: { open: facts.risks, issues: facts.issues },
    });
    const health = own.initiatives.health;
    expect(health.GREEN + health.AMBER + health.RED + health.UNKNOWN).toBe(
      facts.active,
    );
    expect(own.progress.verified).toEqual(expect.any(Number));
    expect(own.budget.baseline).toBeGreaterThan(0);
    expect(own.lastLockedPeriod).toEqual({
      name: expect.any(String),
      lockedAt: expect.any(String),
    });

    // A subsidiary still being set up: in its own currency, nothing yet.
    expect(sub).toEqual({
      id: north,
      name: 'Meridian North Bank',
      relation: 'SUBSIDIARY',
      status: 'ONBOARDING',
      currency: 'GHS',
      initiatives: {
        active: 0,
        onHold: 0,
        health: { GREEN: 0, AMBER: 0, RED: 0, UNKNOWN: 0 },
      },
      progress: { verified: null, planned: null },
      risks: { open: 0, high: 0, issues: 0 },
      budget: { baseline: null, spent: null },
      lastLockedPeriod: null,
    });
  });

  it('is for those who oversee the group', async () => {
    expect((await signIn(CEO)).session.membership.groupOverview).toBe(true);

    const sponsor = await signIn(SPONSOR);
    expect(sponsor.session.membership.groupOverview).toBe(false);
    const refused = await get(sponsor.token, '/group/overview');
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('NOT_GROUP_OVERSEER');

    // The Board chair, once given a group role.
    expect((await signIn(CHAIR)).session.membership.groupOverview).toBe(false);
    const amara = await signIn(ADMIN);
    await http()
      .put(`/api/v1/group/oversight/${await membershipOf(CHAIR)}`)
      .auth(amara.token, { type: 'bearer' })
      .send({ groupRole: 'GROUP_BOARD' })
      .expect(200);
    const chair = await signIn(CHAIR);
    expect(chair.session.membership.groupOverview).toBe(true);
    expect(
      (await get(chair.token, '/group/overview')).body.companies,
    ).toHaveLength(2);
  });

  it('shows a subsidiary nothing of its group, even from a group view', async () => {
    await http()
      .post('/api/v1/invitations/accept')
      .send({
        token: mailer.tokenSentTo(NORTH_ADMIN),
        name: 'Chika Obi',
        password: 'north-bank-password',
      })
      .expect(200);
    await admin.query(
      `UPDATE "Organisation" SET status = 'ACTIVE', "onboardingStep" = 4 WHERE id = $1`,
      [north],
    );
    const chika = await signIn(NORTH_ADMIN, 'north-bank-password');
    expect(chika.session.membership.groupOverview).toBe(false);
    expect((await get(chika.token, '/group/overview')).body).toEqual({
      companies: [],
    });

    const amara = await signIn(ADMIN);
    await http()
      .put(`/api/v1/group/oversight/${await membershipOf(CEO)}`)
      .auth(amara.token, { type: 'bearer' })
      .send({ groupRole: 'GROUP_EXECUTIVE' })
      .expect(200);
    const ceo = await signIn(CEO);
    const switched = await http()
      .post('/api/v1/auth/switch-organisation')
      .auth(ceo.token, { type: 'bearer' })
      .set('Cookie', ceo.cookie)
      .send({ organisationId: north });
    expect(switched.status).toBe(200);
    expect(switched.body.session.membership.groupOverview).toBe(false);
    expect(
      (await get(switched.body.accessToken, '/group/overview')).status,
    ).toBe(403);
  });
});
