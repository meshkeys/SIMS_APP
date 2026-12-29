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

interface Session {
  token: string;
  cookie: string;
  organisationId: string;
}

/** Group objectives (slice 56c, ADR-075). */
describe('Group objectives (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  const mailer = new FakeMailer();
  let parent = '';
  let north = '';
  let northObjective = '';
  let groupObjective = ''; // O1.1 of the parent's plan

  const http = () => request(app.getHttpServer());
  const signIn = async (email: string, password = DEMO_PASSWORD) => {
    const response = await http()
      .post('/api/v1/auth/login')
      .send({ email, password });
    if (response.status !== 200) throw new Error(`Sign-in failed for ${email}`);
    return {
      token: response.body.accessToken as string,
      cookie: cookieFrom(response, 'sims_rt')!,
      organisationId: response.body.session.organisation.id as string,
    };
  };
  const as = (session: Session) => ({
    get: (path: string) =>
      http().get(`/api/v1${path}`).auth(session.token, { type: 'bearer' }),
    post: (path: string, body?: object) =>
      http()
        .post(`/api/v1${path}`)
        .auth(session.token, { type: 'bearer' })
        .send(body),
    put: (path: string, body?: object) =>
      http()
        .put(`/api/v1${path}`)
        .auth(session.token, { type: 'bearer' })
        .send(body),
    delete: (path: string) =>
      http().delete(`/api/v1${path}`).auth(session.token, { type: 'bearer' }),
  });
  const northSession = () => signIn(NORTH_ADMIN, 'north-bank-password');

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [{ provide: MAILER, useValue: mailer }],
    });

    // A subsidiary, set up and running, with a plan of its own.
    const amara = await signIn(ADMIN);
    parent = amara.organisationId;
    const created = await as(amara).post('/group/subsidiaries', {
      organisationName: 'Meridian North Bank',
      sector: 'PRIVATE',
      country: 'ng',
      currency: 'ngn',
      timezone: 'Africa/Lagos',
      adminName: 'Chika Obi',
      adminEmail: NORTH_ADMIN,
      adminJobTitle: 'Managing Director',
    });
    north = created.body.subsidiary.id;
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
    const chika = await northSession();
    const plan = await as(chika).post('/plans', {
      name: 'North 2027–2029 plan',
      startDate: '2027-01-01',
      endDate: '2029-12-31',
    });
    expect(plan.status).toBe(201);
    const pillar = await as(chika).post(`/plans/${plan.body.id}/elements`, {
      title: 'Grow the north',
    });
    const objective = await as(chika).post(`/plans/${plan.body.id}/elements`, {
      parentId: pillar.body.id,
      title: 'Grow fee income in the north',
    });
    expect(objective.status).toBe(201);
    northObjective = objective.body.id;

    groupObjective = (
      await admin.query(
        `SELECT id FROM "StrategyElement" WHERE "organisationId" = $1 AND code = 'O1.1'`,
        [parent],
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('offers a subsidiary its parent’s current plan to link to', async () => {
    const chika = await northSession();
    const options = await as(chika).get('/group/objectives');
    expect(options.status).toBe(200);
    expect(options.body.company).toEqual({
      id: parent,
      name: expect.any(String),
    });
    expect(options.body.elements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: groupObjective,
          code: 'O1.1',
          depth: 2,
          levelLabel: expect.any(String),
        }),
      ]),
    );
    // Top level first.
    expect(options.body.elements[0].depth).toBe(1);

    const own = await as(chika).get(`/elements/${northObjective}`);
    expect(own.body).toMatchObject({
      groupObjective: null,
      canLinkGroupObjective: true,
      groupContributions: null,
    });
  });

  it('has nothing to offer a company with no parent', async () => {
    const amara = await signIn(ADMIN);
    const options = await as(amara).get('/group/objectives');
    expect(options.body).toEqual({ company: null, plan: null, elements: [] });
    const refused = await as(amara).put(
      `/elements/${groupObjective}/group-objective`,
      { groupElementId: null },
    );
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('NOT_A_SUBSIDIARY');
  });

  it('links only to an element of the parent’s plan', async () => {
    const chika = await northSession();
    const ownElement = await as(chika).put(
      `/elements/${northObjective}/group-objective`,
      { groupElementId: northObjective },
    );
    expect(ownElement.status).toBe(400);
    expect(ownElement.body.errors[0].path).toBe('groupElementId');

    const linked = await as(chika).put(
      `/elements/${northObjective}/group-objective`,
      { groupElementId: groupObjective },
    );
    expect(linked.status).toBe(200);
    expect(linked.body.groupObjective).toMatchObject({
      id: groupObjective,
      code: 'O1.1',
      companyName: expect.any(String),
    });
  });

  it('shows the parent how its objective is doing in each company', async () => {
    const amara = await signIn(ADMIN);
    const detail = await as(amara).get(`/elements/${groupObjective}`);
    expect(detail.status).toBe(200);
    expect(detail.body.canLinkGroupObjective).toBe(false);
    expect(detail.body.groupContributions).toEqual([
      {
        organisationId: north,
        organisationName: 'Meridian North Bank',
        elementId: northObjective,
        code: expect.any(String),
        title: 'Grow fee income in the north',
        levelLabel: expect.any(String),
        executionScore: null,
        impactScore: null,
        health: 'UNKNOWN',
      },
    ]);
    expect(
      (await as(await signIn(CEO)).get(`/elements/${groupObjective}`)).body
        .groupContributions,
    ).toHaveLength(1);
  });

  it('keeps it to those who oversee the group', async () => {
    const sponsor = await signIn(SPONSOR);
    expect(
      (await as(sponsor).get(`/elements/${groupObjective}`)).body
        .groupContributions,
    ).toBeNull();

    // The Board chair sees it once given a group role.
    const chairBefore = await signIn(CHAIR);
    expect(
      (await as(chairBefore).get(`/elements/${groupObjective}`)).body
        .groupContributions,
    ).toBeNull();
    const chairId = (
      await admin.query(
        `SELECT m.id FROM "Membership" m JOIN "User" u ON u.id = m."userId"
         WHERE u.email = $1 AND m."organisationId" = $2`,
        [CHAIR, parent],
      )
    ).rows[0].id;
    const amara = await signIn(ADMIN);
    await as(amara)
      .put(`/group/oversight/${chairId}`, { groupRole: 'GROUP_BOARD' })
      .expect(200);
    expect(
      (await as(await signIn(CHAIR)).get(`/elements/${groupObjective}`)).body
        .groupContributions,
    ).toHaveLength(1);
  });

  it('is never changed from a group view', async () => {
    const amara = await signIn(ADMIN);
    const ceoId = (
      await admin.query(
        `SELECT m.id FROM "Membership" m JOIN "User" u ON u.id = m."userId"
         WHERE u.email = $1 AND m."organisationId" = $2`,
        [CEO, parent],
      )
    ).rows[0].id;
    await as(amara)
      .put(`/group/oversight/${ceoId}`, { groupRole: 'GROUP_EXECUTIVE' })
      .expect(200);
    const ceo = await signIn(CEO);
    const switched = await http()
      .post('/api/v1/auth/switch-organisation')
      .auth(ceo.token, { type: 'bearer' })
      .set('Cookie', ceo.cookie)
      .send({ organisationId: north });
    expect(switched.status).toBe(200);
    const view = {
      token: switched.body.accessToken,
      cookie: '',
      organisationId: north,
    };
    const detail = await as(view).get(`/elements/${northObjective}`);
    expect(detail.body).toMatchObject({
      groupObjective: { code: 'O1.1' },
      canLinkGroupObjective: false,
    });
    const refused = await as(view).put(
      `/elements/${northObjective}/group-objective`,
      { groupElementId: null },
    );
    expect(refused.status).toBe(403);
  });

  it('unlinks, and is cleared when the group element goes', async () => {
    const chika = await northSession();
    const unlinked = await as(chika).put(
      `/elements/${northObjective}/group-objective`,
      { groupElementId: null },
    );
    expect(unlinked.status).toBe(200);
    expect(unlinked.body.groupObjective).toBeNull();

    // A group objective added, linked, then removed by the parent.
    const amara = await signIn(ADMIN);
    const pillar = (
      await admin.query(
        `SELECT id, "planId" FROM "StrategyElement" WHERE "organisationId" = $1 AND code = 'P1'`,
        [parent],
      )
    ).rows[0];
    const added = await as(amara).post(`/plans/${pillar.planId}/elements`, {
      parentId: pillar.id,
      title: 'Open northern branches',
    });
    expect(added.status).toBe(201);
    await as(chika)
      .put(`/elements/${northObjective}/group-objective`, {
        groupElementId: added.body.id,
      })
      .expect(200);
    await as(amara).delete(`/elements/${added.body.id}`).expect(204);
    const after = await admin.query(
      `SELECT "groupElementId" FROM "StrategyElement" WHERE id = $1`,
      [northObjective],
    );
    expect(after.rows[0].groupElementId).toBeNull();

    const { rows } = await admin.query(
      `SELECT action FROM "AuditEvent" WHERE "entityId" = $1 ORDER BY "createdAt"`,
      [northObjective],
    );
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        'GROUP_OBJECTIVE_LINKED',
        'GROUP_OBJECTIVE_UNLINKED',
      ]),
    );
  });
});
