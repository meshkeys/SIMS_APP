import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead'); // Strategy Office: records values
const HASSAN = emailFor('headDigital'); // owns DIG-004
const ED_BUSINESS = emailFor('edBusiness'); // sponsors DIG-004
const AUDITOR = emailFor('auditor'); // sees DIG-004, runs nothing

/** Assumptions on initiatives against market indicators (slice 51b, ADR-057). */
describe('Assumptions (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  let dig004: string;
  let fx: string;

  const call = async (
    as: string,
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' })
      .send(body);
  };
  const record = (date: string, value: number) =>
    call(AMARA, 'put', `/indicators/${fx}/values`, { date, value, note: null });
  const alertsOf = async (as: string) =>
    (await call(as, 'get', '/alerts')).body;

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [
        {
          provide: CLOCK,
          useValue: new FixedClock(new Date('2026-12-22T09:00:00Z')),
        },
      ],
    });
    token = signInAs(app);
    dig004 = (
      await admin.query(`SELECT id FROM "Initiative" WHERE code = 'DIG-004'`)
    ).rows[0].id;
    const created = await call(AMARA, 'post', '/indicators', {
      name: 'Naira per US dollar',
      category: 'ECONOMY',
      unit: '₦ per $',
      frequency: 'DAILY',
      source: 'CBN',
      sourceUrl: null,
      description: null,
    });
    expect(created.status).toBe(201);
    fx = created.body.id;
    await admin.query(`DELETE FROM "Alert"`);
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('lets the owner state one, refuses one already broken, and keeps others to reading', async () => {
    const empty = await call(HASSAN, 'get', `/initiatives/${dig004}/assumptions`);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ items: [], currency: 'NGN', can: { add: true } });
    const readOnly = await call(AUDITOR, 'get', `/initiatives/${dig004}/assumptions`);
    expect(readOnly.body.can.add).toBe(false);

    const body = {
      indicatorId: fx,
      direction: 'AT_MOST',
      threshold: 1600,
      benefitAtRisk: 250_000_000,
      impact: 'Imported servers are priced in dollars',
    };
    expect(
      (await call(AUDITOR, 'post', `/initiatives/${dig004}/assumptions`, body)).status,
    ).toBe(403);

    // No value yet: stated, with nothing to check against.
    const added = await call(HASSAN, 'post', `/initiatives/${dig004}/assumptions`, body);
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({
      direction: 'AT_MOST',
      threshold: 1600,
      severity: 'HIGH',
      benefitAtRisk: 250_000_000,
      state: 'NO_DATA',
      escalation: null,
      indicator: { name: 'Naira per US dollar', latest: null },
      can: { edit: true },
    });
    await call(HASSAN, 'delete', `/assumptions/${added.body.id}`);

    expect((await record('2026-12-18', 1650)).status).toBe(200);
    const broken = await call(HASSAN, 'post', `/initiatives/${dig004}/assumptions`, body);
    expect(broken.status).toBe(400);
    expect(broken.body.errors[0]).toMatchObject({
      path: 'threshold',
      message: expect.stringContaining('1,650 ₦ per $ on 18 Dec 2026'),
    });
    const archived = await call(HASSAN, 'post', `/initiatives/${dig004}/assumptions`, {
      ...body,
      indicatorId: '00000000-0000-7000-8000-000000000000',
    });
    expect(archived.body.errors[0].path).toBe('indicatorId');
  });

  it('breaks on a new value: alerts the owner and sponsor, opens one escalation, and says when it holds again', async () => {
    await record('2026-12-19', 1580);
    const added = await call(HASSAN, 'post', `/initiatives/${dig004}/assumptions`, {
      indicatorId: fx,
      direction: 'AT_MOST',
      threshold: 1600,
      severity: 'CRITICAL',
      benefitAtRisk: 250_000_000,
      impact: 'Imported servers are priced in dollars',
    });
    expect(added.status).toBe(201);
    expect(added.body.state).toBe('HOLDS');
    const id = added.body.id;

    await record('2026-12-20', 1645.5);
    const after = (await call(HASSAN, 'get', `/initiatives/${dig004}/assumptions`)).body
      .items[0];
    expect(after).toMatchObject({
      state: 'BROKEN',
      broken: { date: '2026-12-20', value: 1645.5 },
      escalation: { reference: expect.stringMatching(/^ESC-/), status: 'OPEN' },
    });

    const escalation = await call(AMARA, 'get', `/escalations/${after.escalation.id}`);
    expect(escalation.body).toMatchObject({
      source: 'BROKEN_ASSUMPTION',
      severity: 'CRITICAL',
      raisedBy: null,
      title: 'Assumption broken: Naira per US dollar stays at or below 1,600 ₦ per $',
    });
    expect(escalation.body.description).toContain('Imported servers are priced in dollars');
    expect(escalation.body.description).toContain('Benefit at risk:');

    for (const person of [HASSAN, ED_BUSINESS]) {
      const alerts = await alertsOf(person);
      expect(alerts.items[0]).toMatchObject({
        subject: 'INITIATIVE',
        link: `/initiatives/${dig004}?tab=assumptions`,
        actor: { name: 'Amara Bello' },
        change: expect.stringContaining('breaks the assumption that it stays at or below 1,600 ₦ per $'),
      });
    }
    // The recorder is not told of their own change.
    expect((await alertsOf(AMARA)).items).toHaveLength(0);

    // Still broken: no second escalation or alert.
    await record('2026-12-21', 1660);
    const count = await admin.query(
      `SELECT count(*)::int AS n FROM "Escalation" WHERE source = 'BROKEN_ASSUMPTION'`,
    );
    expect(count.rows[0].n).toBe(1);
    expect((await alertsOf(HASSAN)).items).toHaveLength(1);

    // Holds again: told, and the escalation stays open for the decision.
    await record('2026-12-22', 1590);
    const holds = (await call(HASSAN, 'get', `/initiatives/${dig004}/assumptions`)).body
      .items[0];
    expect(holds).toMatchObject({ state: 'HOLDS', broken: null });
    expect(holds.escalation.status).toBe('OPEN');
    expect((await alertsOf(HASSAN)).items[0].change).toContain('holds again');

    // The indicator's page lists the initiative resting on it.
    const indicator = await call(AMARA, 'get', `/indicators/${fx}`);
    expect(indicator.body.dependents).toEqual([
      expect.objectContaining({
        assumptionId: id,
        initiative: expect.objectContaining({ code: 'DIG-004' }),
        state: 'HOLDS',
      }),
    ]);
  });

  it('checks again when the assumption changes or a value is removed, and reuses the open escalation', async () => {
    const id = (await call(HASSAN, 'get', `/initiatives/${dig004}/assumptions`)).body
      .items[0].id;
    // Tightened below the latest value (1,590): broken, the same escalation.
    const tightened = await call(HASSAN, 'patch', `/assumptions/${id}`, {
      threshold: 1550,
    });
    expect(tightened.status).toBe(200);
    expect(tightened.body.state).toBe('BROKEN');
    const count = await admin.query(
      `SELECT count(*)::int AS n FROM "Escalation" WHERE source = 'BROKEN_ASSUMPTION'`,
    );
    expect(count.rows[0].n).toBe(1);

    await call(HASSAN, 'patch', `/assumptions/${id}`, { threshold: 1700 });
    // Removing the latest value goes back to 1,660 on 21 Dec: still holds at 1,700.
    const values = (await call(AMARA, 'get', `/indicators/${fx}`)).body.values;
    await call(AMARA, 'delete', `/indicator-values/${values[0].id}`);
    const now = (await call(HASSAN, 'get', `/initiatives/${dig004}/assumptions`)).body
      .items[0];
    expect(now.state).toBe('HOLDS');
    expect(now.indicator.latest).toEqual({ date: '2026-12-21', value: 1660 });

    expect((await call(AUDITOR, 'patch', `/assumptions/${id}`, { threshold: 1 })).status).toBe(403);
    expect((await call(HASSAN, 'delete', `/assumptions/${id}`)).status).toBe(204);
    expect(
      (await call(HASSAN, 'get', `/initiatives/${dig004}/assumptions`)).body.items,
    ).toEqual([]);
  });
});
