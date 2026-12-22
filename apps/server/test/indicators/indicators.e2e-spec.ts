import type { NestExpressApplication } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead'); // Strategy Office: keeps the indicators
const HASSAN = emailFor('headDigital'); // reads them only
const FX = 'Exchange rate, naira per US dollar (official market)';
const CPI = 'Headline inflation (year on year)';

async function sheetOf(rows: unknown[][], name = 'Indicator values') {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(name);
  sheet.addRow(['header']);
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** Market indicators and their values (slice 51a, ADR-056). */
describe('Market indicators (e2e)', () => {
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
  const upload = async (path: string, file: Buffer) => {
    const bearer = await token(AMARA);
    return request(app.getHttpServer())
      .post(`/api/v1/indicators/import${path}`)
      .auth(bearer, { type: 'bearer' })
      .attach('file', file, 'values.xlsx');
  };
  const idOf = async (name: string) =>
    (
      (await call(HASSAN, 'get', '/indicators')).body.items as {
        id: string;
        name: string;
      }[]
    ).find((i) => i.name === name)!.id;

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

  it('starts empty, and adds the usual indicators once, with no values', async () => {
    const empty = await call(HASSAN, 'get', '/indicators');
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ items: [], can: { manage: false } });

    expect((await call(HASSAN, 'post', '/indicators/starter-set')).status).toBe(403);
    const added = await call(AMARA, 'post', '/indicators/starter-set');
    expect(added.status).toBe(200);
    expect(added.body.added).toBe(7);
    expect((await call(AMARA, 'post', '/indicators/starter-set')).body.added).toBe(0);

    const list = await call(AMARA, 'get', '/indicators');
    expect(list.body.can.manage).toBe(true);
    const fx = list.body.items.find((i: { name: string }) => i.name === FX);
    expect(fx).toMatchObject({
      category: 'ECONOMY',
      unit: '₦ per $',
      frequency: 'DAILY',
      source: 'Central Bank of Nigeria',
      latest: null,
      valueCount: 0,
      stale: true,
    });
    // A rate that changes only when announced is never chased.
    expect(
      list.body.items.find((i: { name: string }) => i.name === 'Monetary Policy Rate').stale,
    ).toBe(false);
  });

  it('records values by date, corrects one, and shows the latest and the change', async () => {
    const id = await idOf(FX);

    const first = await call(AMARA, 'put', `/indicators/${id}/values`, {
      date: '2026-12-18',
      value: 1498.25,
    });
    expect(first.status).toBe(200);
    await call(AMARA, 'put', `/indicators/${id}/values`, {
      date: '2026-12-19',
      value: 1510,
      note: 'CBN closing rate',
    });
    const corrected = await call(AMARA, 'put', `/indicators/${id}/values`, {
      date: '2026-12-19',
      value: 1520.5,
      note: 'CBN closing rate, corrected',
    });

    expect(corrected.body).toMatchObject({
      latest: { date: '2026-12-19', value: 1520.5 },
      previous: { date: '2026-12-18', value: 1498.25 },
      change: 22.25,
      stale: false,
      valueCount: 2,
      can: { manage: true, delete: false },
    });
    expect(corrected.body.values[0]).toMatchObject({
      date: '2026-12-19',
      note: 'CBN closing rate, corrected',
      recordedBy: { name: 'Amara Bello' },
    });

    const future = await call(AMARA, 'put', `/indicators/${id}/values`, {
      date: '2027-01-05',
      value: 1600,
    });
    expect(future.status).toBe(400);
    expect(future.body.errors[0].path).toBe('date');

    const notANumber = await call(AMARA, 'put', `/indicators/${id}/values`, {
      date: '2026-12-17',
      value: 'high',
    });
    expect(notANumber.status).toBe(400);
    expect(notANumber.body.errors[0].path).toBe('value');

    expect(
      (await call(HASSAN, 'put', `/indicators/${id}/values`, { date: '2026-12-17', value: 1 }))
        .status,
    ).toBe(403);

    const audit = await admin.query(
      `SELECT action FROM "AuditEvent" WHERE "entityId" = $1 ORDER BY "createdAt"`,
      [id],
    );
    expect(audit.rows.map((r) => r.action)).toEqual([
      'INDICATOR_VALUE_RECORDED',
      'INDICATOR_VALUE_RECORDED',
      'INDICATOR_VALUE_CORRECTED',
    ]);
  });

  it('adds a competitor figure, refuses a taken name, and deletes only while it has no values', async () => {
    const created = await call(AMARA, 'post', '/indicators', {
      name: 'Peer bank A: mobile app users',
      category: 'PEER',
      unit: 'million users',
      frequency: 'QUARTERLY',
      source: 'Peer bank A investor presentation',
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      category: 'PEER',
      sourceUrl: null,
      description: null,
      can: { delete: true },
    });

    const taken = await call(AMARA, 'post', '/indicators', {
      name: 'peer bank a: MOBILE app users',
      category: 'PEER',
      unit: 'million',
      frequency: 'QUARTERLY',
    });
    expect(taken.status).toBe(409);
    expect(taken.body.errors[0].path).toBe('name');

    const badLink = await call(AMARA, 'post', '/indicators', {
      name: 'Something',
      category: 'OTHER',
      unit: '%',
      frequency: 'MONTHLY',
      sourceUrl: 'not a link',
    });
    expect(badLink.status).toBe(400);
    expect(badLink.body.errors[0].path).toBe('sourceUrl');

    const id = created.body.id as string;
    await call(AMARA, 'put', `/indicators/${id}/values`, { date: '2026-09-30', value: 4.2 });
    const refused = await call(AMARA, 'delete', `/indicators/${id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('INDICATOR_HAS_VALUES');

    const valueId = (await call(AMARA, 'get', `/indicators/${id}`)).body.values[0].id;
    expect((await call(AMARA, 'delete', `/indicator-values/${valueId}`)).status).toBe(204);
    expect((await call(AMARA, 'delete', `/indicators/${id}`)).status).toBe(204);
    expect((await call(AMARA, 'get', `/indicators/${id}`)).status).toBe(404);
  });

  it('archives and restores an indicator, keeping its values', async () => {
    const id = await idOf('Food inflation (year on year)');
    await call(AMARA, 'put', `/indicators/${id}/values`, { date: '2026-11-30', value: 39.9 });

    const archived = await call(AMARA, 'patch', `/indicators/${id}`, { archived: true });
    expect(archived.body).toMatchObject({ archived: true, stale: false, valueCount: 1 });
    const live = (await call(AMARA, 'get', '/indicators')).body.items;
    expect(live.some((i: { id: string }) => i.id === id)).toBe(false);
    const old = (await call(AMARA, 'get', '/indicators?archived=true')).body.items;
    expect(old.map((i: { id: string }) => i.id)).toEqual([id]);

    const restored = await call(AMARA, 'patch', `/indicators/${id}`, { archived: false });
    expect(restored.body.archived).toBe(false);
  });

  it('uploads values from a sheet: preview first, then all or nothing', async () => {
    const template = await call(AMARA, 'get', '/indicators/import/template');
    expect(template.status).toBe(200);

    const broken = await sheetOf([
      [CPI, '30/11/2026', '34.6%', 'NBS November CPI'],
      ['Nothing by this name', '30/11/2026', 1, null],
    ]);
    const preview = await upload('/preview', broken);
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ create: 1, existing: 0, errors: 1 });
    const refused = await upload('', broken);
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('IMPORT_HAS_ERRORS');

    const good = await sheetOf([
      [CPI, '30/11/2026', '34.6%', 'NBS November CPI'],
      [CPI, '2026-10-31', 33.9, null],
      [FX, '2026-12-19', 1520.5, null],
    ]);
    const applied = await upload('', good);
    expect(applied.status).toBe(201);
    expect(applied.body).toEqual({ created: 2 });

    const cpi = await call(HASSAN, 'get', `/indicators/${await idOf(CPI)}`);
    expect(cpi.body).toMatchObject({
      latest: { date: '2026-11-30', value: 34.6 },
      previous: { date: '2026-10-31', value: 33.9 },
      change: 0.7,
      can: { manage: false, delete: false },
    });

    const notTemplate = await upload('/preview', await sheetOf([], 'Sheet1'));
    expect(notTemplate.status).toBe(400);
    expect(notTemplate.body.code).toBe('IMPORT_NOT_TEMPLATE');
  });
});
