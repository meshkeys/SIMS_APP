import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead'); // Strategy Office
const HASSAN = emailFor('headDigital'); // owns DIG-004

/** Benefits after inflation and KPIs against the sector (slice 51c, ADR-058). */
describe('Real terms and benchmarks (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;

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
  const addIndicator = async (name: string, unit: string, category = 'ECONOMY') => {
    const created = await call(AMARA, 'post', '/indicators', {
      name,
      category,
      unit,
      frequency: 'MONTHLY',
      source: null,
      sourceUrl: null,
      description: null,
    });
    expect(created.status).toBe(201);
    return created.body.id as string;
  };
  const record = (id: string, date: string, value: number) =>
    call(AMARA, 'put', `/indicators/${id}/values`, { date, value, note: null });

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
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('shows realised benefits in the plan’s starting prices once an inflation measure is chosen', async () => {
    const before = await call(AMARA, 'get', '/performance?year=2026');
    expect(before.body.benefits.real).toBeNull();

    const fx = await addIndicator('Naira per US dollar', '₦ per $');
    const marked = await call(AMARA, 'patch', `/indicators/${fx}`, {
      usedForInflation: true,
    });
    expect(marked.status).toBe(400);
    expect(marked.body.errors[0].path).toBe('usedForInflation');

    const cpi = await addIndicator('Headline inflation', '%');
    expect(
      (await call(HASSAN, 'patch', `/indicators/${cpi}`, { usedForInflation: true }))
        .status,
    ).toBe(403);
    const ok = await call(AMARA, 'patch', `/indicators/${cpi}`, {
      usedForInflation: true,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.usedForInflation).toBe(true);

    // Chosen, but no values yet: nothing to show.
    expect((await call(AMARA, 'get', '/performance?year=2026')).body.benefits.real).toBeNull();
    await record(cpi, '2025-12-31', 24);

    const after = (await call(AMARA, 'get', '/performance?year=2026')).body.benefits;
    expect(after.realisedToDate).toBeGreaterThan(0);
    expect(after.real).toMatchObject({
      indicator: { id: cpi, name: 'Headline inflation' },
      pricesUpPct: expect.any(Number),
    });
    // The plan began on 1 Jan 2024: 2026's quarters are 27, 30 and 33 months on,
    // and prices are up 35 months' worth by 22 Dec 2026, all at 24% a year.
    expect(after.real.since).toBe('2024-01-01');
    expect(after.real.pricesUpPct).toBeCloseTo((1.24 ** (35 / 12) - 1) * 100, 0);
    expect(after.realisedToDate).toBe(1_900_000_000);
    const expected =
      520_000_000 / 1.24 ** (27 / 12) +
      700_000_000 / 1.24 ** (30 / 12) +
      680_000_000 / 1.24 ** (33 / 12);
    expect(Math.abs(after.real.realisedToDate - expected)).toBeLessThan(1);

    // The initiative's Benefits tab too.
    const dig004 = (
      await admin.query(`SELECT id FROM "Initiative" WHERE code = 'DIG-004'`)
    ).rows[0].id;
    const sheet = (await call(HASSAN, 'get', `/initiatives/${dig004}/benefits`)).body;
    expect(sheet.real).toMatchObject({ indicator: { id: cpi } });
    if (sheet.totals.realisedToDate > 0)
      expect(sheet.real.realisedToDate).toBeLessThan(sheet.totals.realisedToDate);

    // One measure: marking another % indicator moves the mark.
    const food = await addIndicator('Food inflation', '%');
    await call(AMARA, 'patch', `/indicators/${food}`, { usedForInflation: true });
    expect((await call(AMARA, 'get', `/indicators/${cpi}`)).body.usedForInflation).toBe(
      false,
    );
    expect((await call(AMARA, 'get', '/performance?year=2026')).body.benefits.real).toBeNull();
  });

  it('compares a KPI with a sector indicator in the same unit', async () => {
    const kpi = (await admin.query(
      `SELECT id, code, unit, direction, "latestValue"::float AS value,
              to_char("latestAt", 'YYYY-MM-DD') AS at
         FROM "Kpi" WHERE unit = '%' AND "latestValue" IS NOT NULL
         ORDER BY code LIMIT 1`,
    )).rows[0];
    expect(kpi).toBeDefined();

    const users = await addIndicator('Peer bank A: app users', 'million users', 'PEER');
    const wrongUnit = await call(AMARA, 'patch', `/kpis/${kpi.id}`, {
      benchmarkIndicatorId: users,
    });
    expect(wrongUnit.status).toBe(400);
    expect(wrongUnit.body.errors[0]).toMatchObject({
      path: 'benchmarkIndicatorId',
      message: 'Choose an indicator measured in %, like this KPI',
    });

    const sector = await addIndicator('Sector benchmark', '%', 'SECTOR');
    await record(sector, kpi.at, kpi.value - 2);
    expect(
      (await call(HASSAN, 'patch', `/kpis/${kpi.id}`, { benchmarkIndicatorId: sector }))
        .status,
    ).toBe(403);
    expect(
      (await call(AMARA, 'patch', `/kpis/${kpi.id}`, { benchmarkIndicatorId: sector }))
        .status,
    ).toBe(200);

    const row = (await call(AMARA, 'get', '/performance?year=2026')).body.scorecard.find(
      (r: { id: string }) => r.id === kpi.id,
    );
    const ahead = kpi.direction === 'LOWER_IS_BETTER' ? 'BEHIND' : 'AHEAD';
    expect(row.benchmark).toMatchObject({
      indicator: { id: sector, name: 'Sector benchmark', category: 'SECTOR' },
      value: { date: kpi.at },
      gap: 2,
      position: kpi.direction === 'WITHIN_RANGE' ? null : ahead,
    });

    const detail = (await call(AMARA, 'get', `/indicators/${sector}`)).body;
    expect(detail.comparedKpis).toEqual([
      expect.objectContaining({ id: kpi.id, code: kpi.code, gap: 2 }),
    ]);

    await call(AMARA, 'patch', `/kpis/${kpi.id}`, { benchmarkIndicatorId: null });
    expect((await call(AMARA, 'get', `/indicators/${sector}`)).body.comparedKpis).toEqual(
      [],
    );
  });
});
