import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead'); // Strategy Office: verifies
const HASSAN = emailFor('headDigital'); // owns DIG-002 (active) and DIG-015 (draft)
const CEO = emailFor('ceo'); // sees everything, accountable for neither

const MILLION = 1_000_000;

/** Benefits entry per initiative (ADR-044). */
describe('Benefits (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const ids: Record<string, string> = {};

  const call = async (
    as: string,
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    body?: object,
  ) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' })
      .send(body);
  };

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [
        {
          provide: CLOCK,
          useValue: new FixedClock(new Date('2026-10-20T09:00:00Z')),
        },
      ],
    });
    token = signInAs(app);
    const rows = await admin.query<{ code: string; id: string }>(
      `SELECT code, id FROM "Initiative" WHERE code IN ('DIG-002','DIG-015')`,
    );
    for (const row of rows.rows) ids[row.code] = row.id;
    const periods = await admin.query<{ name: string; id: string }>(
      `SELECT name, id FROM "ReportingPeriod" WHERE name IN ('October 2026','September 2026')`,
    );
    for (const row of periods.rows) ids[row.name] = row.id;
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('shows an active initiative’s benefits with expected amounts locked for its owner', async () => {
    const sheet = await call(
      HASSAN,
      'get',
      `/initiatives/${ids['DIG-002']}/benefits`,
    );
    expect(sheet.status).toBe(200);
    expect(sheet.body.initiative.code).toBe('DIG-002');
    expect(sheet.body.currency).toBe('NGN');
    expect(sheet.body.can).toEqual({ add: false, expectedLocked: true });
    expect(sheet.body.openPeriods.map((p: { name: string }) => p.name)).toEqual(
      ['October 2026'],
    );
    expect(sheet.body.planQuarters).toContainEqual({
      periodEnd: '2026-03-31',
      label: 'Q1 2026',
    });
    const [benefit] = sheet.body.benefits;
    expect(benefit).toMatchObject({
      name: 'Digital channel cost savings',
      type: 'FINANCIAL',
      unit: 'NGN',
      can: {
        edit: true,
        editExpected: false,
        remove: false,
        record: true,
        verify: false,
      },
    });
    expect(benefit.expected).toBeGreaterThan(0);
    expect(benefit.realisedToDate).toBeGreaterThan(0);
    expect(benefit.quarters.map((q: { label: string }) => q.label)).toEqual([
      'Q1 2026',
      'Q2 2026',
      'Q3 2026',
      'Q4 2026',
    ]);
    ids.benefit = benefit.id;

    // Anyone who can see it may read it; only the accountable change it.
    const ceo = await call(
      CEO,
      'get',
      `/initiatives/${ids['DIG-002']}/benefits`,
    );
    expect(ceo.status).toBe(200);
    expect(ceo.body.benefits[0].can.edit).toBe(false);
    const denied = await call(CEO, 'patch', `/benefits/${benefit.id}`, {
      name: 'Renamed',
    });
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('NOT_ACCOUNTABLE');
  });

  it('lets the owner re-forecast but not change what was expected', async () => {
    const sheet = await call(
      HASSAN,
      'get',
      `/initiatives/${ids['DIG-002']}/benefits`,
    );
    const quarters = sheet.body.benefits[0].quarters as {
      periodEnd: string;
      expected: number;
      forecast: number | null;
    }[];
    const profile = quarters.map((q) => ({
      periodEnd: q.periodEnd,
      expected: q.expected,
      forecast: q.forecast,
    }));

    const raised = await call(HASSAN, 'patch', `/benefits/${ids.benefit}`, {
      profile: profile.map((q, i) =>
        i === 3 ? { ...q, expected: q.expected * 2 } : q,
      ),
    });
    expect(raised.status).toBe(409);
    expect(raised.body.code).toBe('BENEFIT_EXPECTED_LOCKED');

    const added = await call(
      HASSAN,
      'post',
      `/initiatives/${ids['DIG-002']}/benefits`,
      { name: 'More savings', type: 'FINANCIAL', profile: [] },
    );
    expect(added.status).toBe(409);

    const reforecast = await call(HASSAN, 'patch', `/benefits/${ids.benefit}`, {
      profile: profile.map((q, i) =>
        i === 3 ? { ...q, forecast: 40 * MILLION } : q,
      ),
    });
    expect(reforecast.status).toBe(200);
    const after = reforecast.body.benefits[0];
    expect(after.quarters[3].forecast).toBe(40 * MILLION);
    expect(after.forecast).toBe(
      after.expected - quarters[3].expected + 40 * MILLION,
    );
  });

  it('counts realised value once the Strategy Office verifies it, here and on Performance', async () => {
    const before = await call(AMARA, 'get', '/performance?year=2026');
    const realisedBefore = before.body.benefits.realisedToDate as number;
    const sheet = await call(
      HASSAN,
      'get',
      `/initiatives/${ids['DIG-002']}/benefits`,
    );
    const benefitBefore = sheet.body.benefits[0].realisedToDate as number;

    const locked = await call(
      HASSAN,
      'put',
      `/benefits/${ids.benefit}/actuals`,
      {
        periodId: ids['September 2026'],
        realised: 1,
      },
    );
    expect(locked.status).toBe(409);
    expect(locked.body.code).toBe('PERIOD_LOCKED');

    const recorded = await call(
      HASSAN,
      'put',
      `/benefits/${ids.benefit}/actuals`,
      {
        periodId: ids['October 2026'],
        realised: 25 * MILLION,
        evidence: 'Finance ledger, October close',
      },
    );
    expect(recorded.status).toBe(200);
    const waiting = recorded.body.benefits[0];
    expect(waiting.realisedToDate).toBe(benefitBefore);
    expect(waiting.awaitingVerification).toBe(25 * MILLION);
    expect(waiting.actuals[0]).toMatchObject({
      period: { name: 'October 2026' },
      realised: 25 * MILLION,
      verified: false,
      recordedBy: { name: 'Hassan Danjuma' },
      verifiedBy: null,
    });

    const notOffice = await call(
      HASSAN,
      'post',
      `/benefits/${ids.benefit}/actuals/verify`,
      { periodId: ids['October 2026'] },
    );
    expect(notOffice.status).toBe(403);

    const verified = await call(
      AMARA,
      'post',
      `/benefits/${ids.benefit}/actuals/verify`,
      { periodId: ids['October 2026'] },
    );
    expect(verified.status).toBe(200);
    expect(verified.body.benefits[0].realisedToDate).toBe(
      benefitBefore + 25 * MILLION,
    );
    expect(verified.body.benefits[0].actuals[0].verifiedBy.name).toBe(
      'Amara Bello',
    );

    const changed = await call(
      HASSAN,
      'put',
      `/benefits/${ids.benefit}/actuals`,
      { periodId: ids['October 2026'], realised: 1 },
    );
    expect(changed.status).toBe(409);
    expect(changed.body.code).toBe('BENEFIT_ACTUAL_VERIFIED');

    const after = await call(AMARA, 'get', '/performance?year=2026');
    expect(after.body.benefits.realisedToDate).toBe(
      realisedBefore + 25 * MILLION,
    );
    const audit = await admin.query(
      `SELECT action FROM "AuditEvent" WHERE "entityId" = $1 ORDER BY "createdAt"`,
      [ids.benefit],
    );
    expect(audit.rows.map((r) => r.action)).toEqual([
      'BENEFIT_CHANGED',
      'BENEFIT_REALISED_RECORDED',
      'BENEFIT_REALISED_VERIFIED',
    ]);
  });

  it('lets the owner add, change and remove benefits before delivery starts', async () => {
    const path = `/initiatives/${ids['DIG-015']}/benefits`;
    const empty = await call(HASSAN, 'get', path);
    expect(empty.body.can).toEqual({ add: true, expectedLocked: false });
    expect(empty.body.benefits).toEqual([]);

    const noUnit = await call(HASSAN, 'post', path, {
      name: 'Customer satisfaction',
      type: 'NON_FINANCIAL',
      profile: [],
    });
    expect(noUnit.status).toBe(400);
    const badQuarter = await call(HASSAN, 'post', path, {
      name: 'Customer satisfaction',
      type: 'NON_FINANCIAL',
      unit: 'NPS points',
      profile: [{ periodEnd: '2027-06-15', expected: 5 }],
    });
    expect(badQuarter.status).toBe(400);
    expect(badQuarter.body.errors[0].path).toBe('profile.0.periodEnd');

    const created = await call(HASSAN, 'post', path, {
      name: 'Customer satisfaction',
      type: 'NON_FINANCIAL',
      unit: 'NPS points',
      description: 'Quarterly NPS survey of assistant users',
      profile: [
        { periodEnd: '2027-06-30', expected: 5 },
        { periodEnd: '2027-09-30', expected: 5 },
      ],
    });
    expect(created.status).toBe(201);
    const benefit = created.body.benefits[0];
    expect(benefit).toMatchObject({
      unit: 'NPS points',
      expected: 10,
      expectedBy: '2027-09-30',
      can: { editExpected: true, remove: true },
    });
    // Non-financial benefits are not added to the money totals.
    expect(created.body.totals.expected).toBe(0);

    const changed = await call(HASSAN, 'patch', `/benefits/${benefit.id}`, {
      profile: [{ periodEnd: '2027-09-30', expected: 8, forecast: null }],
    });
    expect(changed.status).toBe(200);
    expect(changed.body.benefits[0]).toMatchObject({
      expected: 8,
      expectedBy: '2027-09-30',
    });

    const removed = await call(HASSAN, 'delete', `/benefits/${benefit.id}`);
    expect(removed.status).toBe(200);
    expect(removed.body.benefits).toEqual([]);
  });
});
