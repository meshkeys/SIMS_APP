import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { DEFAULT_RULESET_CONFIG } from '@sims/contracts';
import { DEMO_PASSWORD, emailFor } from '../../prisma/seed/demo/people.js';
import { MAILER } from '../../src/infrastructure/mail/index.js';
import { createAdminPool } from '../setup/admin-db.js';
import { cookieFrom, createTestApp } from '../setup/create-app.js';
import { loadDemo } from '../setup/demo.js';
import { FakeMailer } from '../setup/fake-mailer.js';

const ADMIN = emailFor('strategyHead'); // Strategy Office + system administrator
const ANALYST = emailFor('strategyAnalyst'); // Strategy Office only
const CEO = emailFor('ceo');
const CHAIR = emailFor('boardChair');

const NORTH_ADMIN = 'chika.obi@meridian-north.example';
const SOUTH_ADMIN = 'tunde.bakare@meridian-south.example';

const subsidiary = (name: string, adminEmail: string, adminName: string) => ({
  organisationName: name,
  sector: 'PRIVATE',
  country: 'ng',
  currency: 'ngn',
  timezone: 'Africa/Lagos',
  adminName,
  adminEmail,
  adminJobTitle: 'Managing Director',
});

interface Session {
  token: string;
  cookie: string;
  body: {
    session: {
      organisation: { id: string; name: string };
      membership: { roles: string[]; groupView: boolean };
      organisations: {
        id: string;
        name: string;
        roles: string[];
        groupView: boolean;
      }[];
    };
  };
}

describe('Groups of companies (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  const mailer = new FakeMailer();
  const ids: Record<string, string> = {};
  let north = '';
  let south = '';

  const http = () => request(app.getHttpServer());
  const signIn = async (
    email: string,
    password = DEMO_PASSWORD,
  ): Promise<Session> => {
    const response = await http()
      .post('/api/v1/auth/login')
      .send({ email, password });
    if (response.status !== 200) {
      throw new Error(
        `Sign-in failed for ${email}: ${JSON.stringify(response.body)}`,
      );
    }
    return {
      token: response.body.accessToken,
      cookie: cookieFrom(response, 'sims_rt')!,
      body: response.body,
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
  });
  const switchTo = async (session: Session, organisationId: string) => {
    const response = await http()
      .post('/api/v1/auth/switch-organisation')
      .auth(session.token, { type: 'bearer' })
      .set('Cookie', session.cookie)
      .send({ organisationId });
    return {
      response,
      session:
        response.status === 200
          ? ({
              token: response.body.accessToken,
              cookie: cookieFrom(response, 'sims_rt') ?? session.cookie,
              body: response.body,
            } as Session)
          : null,
    };
  };

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [{ provide: MAILER, useValue: mailer }],
    });
    const rows = await admin.query(
      `SELECT u.email, m.id FROM "Membership" m JOIN "User" u ON u.id = m."userId"`,
    );
    for (const row of rows.rows) ids[row.email] = row.id;
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  describe('a company on its own', () => {
    it('is shown as a parent with no subsidiaries yet, to administrators only', async () => {
      const amara = await signIn(ADMIN);
      const view = await as(amara).get('/group');
      expect(view.status).toBe(200);
      expect(view.body).toMatchObject({
        kind: 'PARENT',
        subsidiaries: [],
        oversight: [],
      });
      expect(
        view.body.candidates.map((c: { name: string }) => c.name),
      ).toContain('Amara Bello');
      expect((await as(await signIn(ANALYST)).get('/group')).status).toBe(403);
    });
  });

  describe('adding subsidiaries', () => {
    it('creates one and invites its first administrator', async () => {
      const amara = await signIn(ADMIN);
      const created = await as(amara).post(
        '/group/subsidiaries',
        subsidiary('Meridian North Bank', NORTH_ADMIN, 'Chika Obi'),
      );
      expect(created.status).toBe(201);
      expect(created.body.emailDelivered).toBe(true);
      expect(created.body.subsidiary).toMatchObject({
        name: 'Meridian North Bank',
        slug: 'meridian-north-bank',
        status: 'ONBOARDING',
      });
      north = created.body.subsidiary.id;
      expect(mailer.lastTo(NORTH_ADMIN)?.text).toContain('Meridian North Bank');

      const { rows } = await admin.query(
        `SELECT o."parentId", o.currency, o.country,
                m.status, m."viaGroup", m.roles::text[] AS roles
         FROM "Organisation" o JOIN "Membership" m ON m."organisationId" = o.id
         WHERE o.id = $1`,
        [north],
      );
      // The one setting it up is recorded, with no access.
      expect(rows).toEqual([
        {
          parentId: amara.body.session.organisation.id,
          currency: 'NGN',
          country: 'NG',
          status: 'DEACTIVATED',
          viaGroup: true,
          roles: ['SYSTEM_ADMIN'],
        },
      ]);
    });

    it('lets the first administrator set it up as their own company', async () => {
      const accepted = await http()
        .post('/api/v1/invitations/accept')
        .send({
          token: mailer.tokenSentTo(NORTH_ADMIN),
          name: 'Chika Obi',
          password: 'north-bank-password',
        });
      expect(accepted.status).toBe(200);
      expect(accepted.body.session).toMatchObject({
        organisation: { name: 'Meridian North Bank', status: 'ONBOARDING' },
        membership: {
          roles: ['SYSTEM_ADMIN', 'STRATEGY_OFFICE'],
          groupView: false,
        },
      });
      // Only their own company: the parent is not theirs to open.
      expect(
        accepted.body.session.organisations.map(
          (o: { name: string }) => o.name,
        ),
      ).toEqual(['Meridian North Bank']);
    });

    it('adds a second, which never sees the first', async () => {
      const amara = await signIn(ADMIN);
      const created = await as(amara).post(
        '/group/subsidiaries',
        subsidiary('Meridian South Bank', SOUTH_ADMIN, 'Tunde Bakare'),
      );
      expect(created.status).toBe(201);
      south = created.body.subsidiary.id;
      expect(
        created.body.group.subsidiaries.map((s: { name: string }) => s.name),
      ).toEqual(['Meridian North Bank', 'Meridian South Bank']);

      const chika = await signIn(NORTH_ADMIN, 'north-bank-password');
      const view = await as(chika).get('/group');
      expect(view.body).toEqual({
        kind: 'SUBSIDIARY',
        parent: {
          id: amara.body.session.organisation.id,
          name: 'Meridian Financial Group',
        },
        viewers: [],
      });
      expect(JSON.stringify(view.body)).not.toContain('South');
      const { response } = await switchTo(chika, south);
      expect(response.status).toBe(403);
    });

    it('is one level deep: a subsidiary adds no companies', async () => {
      const chika = await signIn(NORTH_ADMIN, 'north-bank-password');
      const response = await as(chika).post(
        '/group/subsidiaries',
        subsidiary('Meridian North Leasing', 'x@north.example', 'X Person'),
      );
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('NOT_A_PARENT');
    });

    it('keeps the group out of the subsidiary’s own people list', async () => {
      const chika = await signIn(NORTH_ADMIN, 'north-bank-password');
      const people = await as(chika).get(
        '/admin/members?status=ACTIVE,INVITED,DEACTIVATED',
      );
      expect(people.status).toBe(200);
      expect(people.body.items.map((p: { email: string }) => p.email)).toEqual([
        NORTH_ADMIN,
      ]);
    });
  });

  describe('group roles', () => {
    it('are given by the parent’s administrator to chosen people', async () => {
      const amara = await signIn(ADMIN);
      const exec = await as(amara).put(`/group/oversight/${ids[CEO]}`, {
        groupRole: 'GROUP_EXECUTIVE',
      });
      expect(exec.status).toBe(200);
      const board = await as(amara).put(`/group/oversight/${ids[CHAIR]}`, {
        groupRole: 'GROUP_BOARD',
      });
      expect(board.body.oversight).toEqual([
        expect.objectContaining({ email: CEO, groupRole: 'GROUP_EXECUTIVE' }),
        expect.objectContaining({ email: CHAIR, groupRole: 'GROUP_BOARD' }),
      ]);
    });

    it('open a subsidiary only once it is set up', async () => {
      let ceo = await signIn(CEO);
      expect(ceo.body.session.organisations.map((o) => o.name)).toEqual([
        'Meridian Financial Group',
      ]);
      await admin.query(
        `UPDATE "Organisation" SET status = 'ACTIVE', "onboardingStep" = 4 WHERE id = $1`,
        [north],
      );
      ceo = await signIn(CEO);
      expect(ceo.body.session.organisations).toEqual([
        expect.objectContaining({
          name: 'Meridian Financial Group',
          groupView: false,
        }),
        expect.objectContaining({
          name: 'Meridian North Bank',
          roles: ['CEO'],
          groupView: true,
        }),
      ]);
      const chair = await signIn(CHAIR);
      expect(
        chair.body.session.organisations.find((o) => o.id === north),
      ).toMatchObject({ roles: ['BOARD'], groupView: true });
    });

    it('let them look but not change anything', async () => {
      const { response, session } = await switchTo(await signIn(CEO), north);
      expect(response.status).toBe(200);
      expect(session!.body.session).toMatchObject({
        organisation: { name: 'Meridian North Bank' },
        membership: { roles: ['CEO'], groupView: true },
      });
      expect((await as(session!).get('/licence/status')).status).toBe(200);
      expect((await as(session!).get('/members')).status).toBe(200);

      const change = await as(session!).put('/me/email-preferences', {
        emailReminders: false,
      });
      expect(change.status).toBe(403);
      expect(change.body.code).toBe('GROUP_VIEW_ONLY');

      // Taking part in the discussion is let through: here it reaches the
      // update itself, which this new company does not have yet.
      const comment = await as(session!).post(
        `/periods/${north}/updates/${north}/comments`,
        { body: 'How is the branch roll-out going?' },
      );
      expect(comment.status).toBe(404);

      // So is board oversight: a group executive may raise an intervention
      // on the company's plan (ADR-070), marked as coming from the group.
      const plan = (
        await admin.query(
          `INSERT INTO "StrategicPlan" (id, "organisationId", name, "startDate", "endDate", "updatedAt")
           VALUES (gen_random_uuid(), $1, 'North 2027 plan', '2027-01-01', '2029-12-31', now())
           RETURNING id`,
          [north],
        )
      ).rows[0].id as string;
      const listed = await as(session!).get(
        `/threads?subjectType=PLAN&subjectId=${plan}`,
      );
      expect(listed.status).toBe(200);
      expect(listed.body.can.intervention).toBe(true);
      const raised = await as(session!).post('/threads', {
        subjectType: 'PLAN',
        subjectId: plan,
        kind: 'INTERVENTION',
        body: 'The group expects North to set a deposit growth objective.',
      });
      expect(raised.status).toBe(201);
      expect(raised.body).toMatchObject({
        kind: 'INTERVENTION',
        status: 'OPEN',
        fromGroup: true,
      });

      // Unless the company's rules keep interventions to the Board (slice 56e).
      const active = (
        await admin.query(
          `SELECT id, config FROM "Ruleset" WHERE "organisationId" = $1 AND status = 'ACTIVE'`,
          [north],
        )
      ).rows[0] as { id: string; config: object } | undefined;
      const boardOnly = JSON.stringify({
        ...DEFAULT_RULESET_CONFIG,
        ...active?.config,
        oversight: {
          ...DEFAULT_RULESET_CONFIG.oversight,
          groupExecutivesMayIntervene: false,
        },
      });
      const ruleset = active
        ? active.id
        : ((
            await admin.query(
              `INSERT INTO "Ruleset" (id, "organisationId", version, status, config, "effectiveFrom", "updatedAt")
               VALUES (gen_random_uuid(), $1,
                 (SELECT coalesce(max(version), 0) + 1 FROM "Ruleset" WHERE "organisationId" = $1),
                 'ACTIVE', $2, now(), now())
               RETURNING id`,
              [north, boardOnly],
            )
          ).rows[0].id as string);
      if (active)
        await admin.query(`UPDATE "Ruleset" SET config = $2 WHERE id = $1`, [
          ruleset,
          boardOnly,
        ]);
      try {
        const kept = await as(session!).get(
          `/threads?subjectType=PLAN&subjectId=${plan}`,
        );
        expect(kept.body.can.intervention).toBe(false);
        const refused = await as(session!).post('/threads', {
          subjectType: 'PLAN',
          subjectId: plan,
          kind: 'INTERVENTION',
          body: 'The group expects a recovery plan.',
        });
        expect(refused.status).toBe(403);
        expect(refused.body.code).toBe('CANNOT_INTERVENE');
      } finally {
        if (active)
          await admin.query(`UPDATE "Ruleset" SET config = $2 WHERE id = $1`, [
            ruleset,
            JSON.stringify(active.config),
          ]);
        else
          await admin.query(`DELETE FROM "Ruleset" WHERE id = $1`, [ruleset]);
      }
    });

    it('are shown to the subsidiary, so it knows who can see it', async () => {
      const chika = await signIn(NORTH_ADMIN, 'north-bank-password');
      const view = await as(chika).get('/group');
      expect(view.body.viewers).toEqual([
        expect.objectContaining({ email: CEO, groupRole: 'GROUP_EXECUTIVE' }),
        expect.objectContaining({ email: CHAIR, groupRole: 'GROUP_BOARD' }),
      ]);
    });

    it('reach a subsidiary added later', async () => {
      await admin.query(
        `UPDATE "Organisation" SET status = 'ACTIVE', "onboardingStep" = 4 WHERE id = $1`,
        [south],
      );
      const ceo = await signIn(CEO);
      expect(ceo.body.session.organisations.map((o) => o.name)).toEqual([
        'Meridian Financial Group',
        'Meridian North Bank',
        'Meridian South Bank',
      ]);
    });

    it('end when taken away', async () => {
      const amara = await signIn(ADMIN);
      const response = await as(amara).put(`/group/oversight/${ids[CHAIR]}`, {
        groupRole: null,
      });
      expect(
        response.body.oversight.map((p: { email: string }) => p.email),
      ).toEqual([CEO]);
      const chair = await signIn(CHAIR);
      expect(chair.body.session.organisations.map((o) => o.name)).toEqual([
        'Meridian Financial Group',
      ]);
      const { response: switched } = await switchTo(chair, north);
      expect(switched.status).toBe(403);
    });

    it('end when the person leaves the parent', async () => {
      const amara = await signIn(ADMIN);
      const left = await as(amara).post(
        `/admin/members/${ids[CEO]}/deactivate`,
      );
      expect(left.status).toBe(200);
      const { rows } = await admin.query(
        `SELECT m.status FROM "Membership" m JOIN "User" u ON u.id = m."userId"
         WHERE u.email = $1 AND m."organisationId" = ANY($2::uuid[])`,
        [CEO, [north, south]],
      );
      expect(rows.map((r) => r.status)).toEqual(['DEACTIVATED', 'DEACTIVATED']);
    });
  });
});
