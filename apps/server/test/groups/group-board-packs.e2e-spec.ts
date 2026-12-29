import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { DEMO_PASSWORD, emailFor } from '../../prisma/seed/demo/people.js';
import { MAILER } from '../../src/infrastructure/mail/index.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo } from '../setup/demo.js';
import { FakeMailer } from '../setup/fake-mailer.js';

const ADMIN = emailFor('strategyHead'); // Strategy Office + system administrator
const NORTH_ADMIN = 'chika.obi@meridian-north.example';
const NORTH_PASSWORD = 'north-bank-password';

/** Group Board packs (slice 56d2, ADR-077). */
describe('Group Board packs (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  const mailer = new FakeMailer();
  let north = '';
  let northObjective = '';
  let parentSnapshot = '';

  const http = () => request(app.getHttpServer());
  const signIn = async (email: string, password = DEMO_PASSWORD) => {
    const response = await http()
      .post('/api/v1/auth/login')
      .send({ email, password });
    if (response.status !== 200) throw new Error(`Sign-in failed for ${email}`);
    return response.body.accessToken as string;
  };
  const as = (token: string) => ({
    get: (path: string) =>
      http().get(`/api/v1${path}`).auth(token, { type: 'bearer' }),
    post: (path: string, body?: object) =>
      http().post(`/api/v1${path}`).auth(token, { type: 'bearer' }).send(body),
    put: (path: string, body?: object) =>
      http().put(`/api/v1${path}`).auth(token, { type: 'bearer' }).send(body),
  });
  const snapshotOf = async (organisationId: string) =>
    (
      await admin.query(
        `SELECT s.id, s.data FROM "ReportSnapshot" s
         JOIN "ReportingPeriod" p ON p.id = s."periodId"
         WHERE s."organisationId" = $1 AND s.kind = 'PERIOD_LOCK'
         ORDER BY p."lockedAt" DESC NULLS LAST LIMIT 1`,
        [organisationId],
      )
    ).rows[0] as { id: string; data: Record<string, unknown> };

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [{ provide: MAILER, useValue: mailer }],
    });

    // A subsidiary with a plan, one objective linked to the group's O1.1
    // and one active initiative, which locks its September cycle.
    const amara = await signIn(ADMIN);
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
        password: NORTH_PASSWORD,
      })
      .expect(200);
    await admin.query(
      `UPDATE "Organisation" SET status = 'ACTIVE', "onboardingStep" = 4 WHERE id = $1`,
      [north],
    );
    const chika = await signIn(NORTH_ADMIN, NORTH_PASSWORD);
    const plan = await as(chika).post('/plans', {
      name: 'North 2026–2028 plan',
      startDate: '2026-01-01',
      endDate: '2028-12-31',
    });
    expect(plan.status).toBe(201);
    const pillar = await as(chika).post(`/plans/${plan.body.id}/elements`, {
      title: 'Grow the north',
    });
    const objective = await as(chika).post(`/plans/${plan.body.id}/elements`, {
      parentId: pillar.body.id,
      title: 'Grow fee income in the north',
    });
    northObjective = objective.body.id;
    const groupObjective = (
      await admin.query(
        `SELECT e.id FROM "StrategyElement" e
         WHERE e."organisationId" <> $1 AND e.code = 'O1.1'
           AND e."organisationId" = (SELECT "parentId" FROM "Organisation" WHERE id = $1)`,
        [north],
      )
    ).rows[0].id;
    await as(chika)
      .put(`/elements/${northObjective}/group-objective`, {
        groupElementId: groupObjective,
      })
      .expect(200);
    await admin.query(
      `UPDATE "StrategyElement" SET "executionScore" = 58, "impactScore" = 41, health = 'AMBER' WHERE id = $1`,
      [northObjective],
    );
    const initiative = await as(chika).post('/initiatives', {
      title: 'Roll out merchant wallets',
      objectives: [{ elementId: northObjective, weight: 50, isPrimary: true }],
    });
    expect(initiative.status).toBe(201);
    await admin.query(
      `UPDATE "Initiative" SET status = 'ACTIVE', "calculatedHealth" = 'RED',
         "verifiedProgress" = 22, "plannedProgress" = 48 WHERE id = $1`,
      [initiative.body.id],
    );
    const period = await as(chika).post('/periods', {
      name: 'September 2026',
      startDate: '2026-09-01',
      endDate: '2026-09-30',
      opensOn: '2026-10-01',
    });
    expect(period.status).toBe(201);
    const locked = await as(chika).post(`/periods/${period.body.id}/lock`, {
      lockUnfinished: true,
      approveAwaitingSponsor: true,
    });
    expect(locked.status).toBe(200);

    // Then the holding company locks October.
    const october = (
      await admin.query(
        `SELECT id FROM "ReportingPeriod"
         WHERE "organisationId" = (SELECT "parentId" FROM "Organisation" WHERE id = $1)
           AND name = 'October 2026'`,
        [north],
      )
    ).rows[0].id;
    const parentLock = await as(amara).post(`/periods/${october}/lock`, {
      lockUnfinished: true,
      approveAwaitingSponsor: true,
    });
    expect(parentLock.status).toBe(200);
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('freezes each subsidiary’s own locked figures into the holding company’s snapshot', async () => {
    const amara = await signIn(ADMIN);
    const snapshots = await as(amara).get('/reports/snapshots');
    const october = snapshots.body.find(
      (s: { period: string }) => s.period === 'October 2026',
    );
    expect(october.group).toBe(true);
    parentSnapshot = october.id;
    const { rows } = await admin.query(
      `SELECT data -> 'group' AS "group" FROM "ReportSnapshot" WHERE id = $1`,
      [october.id],
    );
    // Exactly what the subsidiary's own locked cycle recorded.
    const own = (await snapshotOf(north)).data as {
      totals: { initiatives: number; byHealth: Record<string, number> };
      initiatives: { verifiedProgress: number; plannedProgress: number }[];
      elements: {
        id: string;
        code: string;
        health: string;
        executionScore: number | null;
        impactScore: number | null;
      }[];
    };
    const linked = own.elements.find((e) => e.id === northObjective)!;
    expect(rows[0].group).toEqual([
      {
        organisationId: north,
        name: 'Meridian North Bank',
        reported: { period: 'September 2026', lockedAt: expect.any(String) },
        initiatives: 1,
        byHealth: own.totals.byHealth,
        verifiedProgress: own.initiatives[0]!.verifiedProgress,
        plannedProgress: own.initiatives[0]!.plannedProgress,
        contributions: [
          {
            groupElementId: expect.any(String),
            groupCode: 'O1.1',
            groupTitle: expect.any(String),
            code: linked.code,
            title: 'Grow fee income in the north',
            health: linked.health,
            executionScore: linked.executionScore,
            impactScore: linked.impactScore,
          },
        ],
      },
    ]);
    // Older snapshots, from before the group existed, offer no group section.
    expect(
      snapshots.body
        .filter((s: { period: string }) => s.period !== 'October 2026')
        .every((s: { group: boolean }) => !s.group),
    ).toBe(true);
  });

  it('gives a subsidiary no group of its own', async () => {
    const own = await snapshotOf(north);
    expect(own.data.group).toEqual([]);
    const chika = await signIn(NORTH_ADMIN, NORTH_PASSWORD);
    const snapshots = await as(chika).get('/reports/snapshots');
    expect(snapshots.body).toHaveLength(1);
    expect(snapshots.body[0]).toMatchObject({
      period: 'September 2026',
      group: false,
    });
  });

  it('prints Group of companies in the Board pack, in every format', async () => {
    const amara = await signIn(ADMIN);
    const preview = await as(amara).post('/reports/preview', {
      snapshotId: parentSnapshot,
      template: 'QUARTERLY_BOARD',
      audience: 'BOARD',
      sections: ['executive_summary', 'group_companies'],
    });
    expect(preview.status).toBe(200);
    const section = preview.body.sections[1];
    expect(section).toMatchObject({
      key: 'group_companies',
      title: 'Group of companies',
      pages: 2,
    });
    expect(
      section.companies.map((c: { name: string; holding: boolean }) => [
        c.name,
        c.holding,
      ]),
    ).toEqual([
      [expect.any(String), true],
      ['Meridian North Bank', false],
    ]);
    expect(section.companies[1]).toMatchObject({
      reported: { period: 'September 2026' },
      initiatives: 1,
    });
    expect(section.contributions).toEqual([
      expect.objectContaining({
        groupCode: 'O1.1',
        company: 'Meridian North Bank',
        title: 'Grow fee income in the north',
      }),
    ]);

    const pack = await as(amara).post('/reports/packs', {
      snapshotId: parentSnapshot,
      template: 'QUARTERLY_BOARD',
      audience: 'BOARD',
      sections: ['group_companies'],
      formats: ['PDF', 'PPTX', 'XLSX'],
    });
    expect(pack.status).toBe(201);
    expect(pack.body).toMatchObject({
      status: 'READY',
      available: ['PDF', 'PPTX', 'XLSX'],
      error: null,
    });
  }, 60_000);
});
