import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { FEEDS } from '../../src/domain/indicators/feeds.js';
import { FEED_DOWNLOAD } from '../../src/modules/indicators/indicator-feeds.service.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead'); // Strategy Office
const HASSAN = emailFor('headDigital'); // owns DIG-004

/** The publishers' answers, by address; anything missing is offline. */
const answers = new Map<string, string>();
const usd = (rows: [string, number][]) =>
  JSON.stringify(
    rows.map(([ratedate, rate], i) => ({
      id: 100 + i,
      currency: 'US DOLLAR',
      ratedate,
      buyingrate: String(rate - 0.5),
      centralrate: String(rate),
      sellingrate: String(rate + 0.5),
    })),
  );

/** Values fetched from official feeds (slice 51d, ADR-059). */
describe('Indicator feeds (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const ids = new Map<string, string>();

  const call = async (
    as: string,
    method: 'get' | 'post' | 'put' | 'patch',
    path: string,
    body?: object,
  ) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' })
      .send(body);
  };
  const id = (name: string) => ids.get(name)!;

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [
        {
          provide: CLOCK,
          useValue: new FixedClock(new Date('2026-12-22T09:00:00Z')),
        },
        {
          provide: FEED_DOWNLOAD,
          useValue: (url: string) => {
            const answer = answers.get(url);
            return answer === undefined
              ? Promise.reject(new Error('offline'))
              : Promise.resolve(answer);
          },
        },
      ],
    });
    token = signInAs(app);
    expect((await call(AMARA, 'post', '/indicators/starter-set')).status).toBe(200);
    const list = await call(AMARA, 'get', '/indicators');
    for (const item of list.body.items) ids.set(item.name, item.id);
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('adds new dates from the Central Bank, keeps what is recorded, and is for the Strategy Office', async () => {
    const fx = id('Exchange rate, naira per US dollar (official market)');
    const detail = (await call(AMARA, 'get', `/indicators/${fx}`)).body;
    expect(detail).toMatchObject({
      feed: 'CBN_USD_OFFICIAL',
      feedCheckedAt: null,
      feedProblem: null,
      sourceUrl: 'https://www.cbn.gov.ng/rates/ExchRateByCurrency.html',
    });
    // Recorded by hand before: a different figure for one date.
    await call(AMARA, 'put', `/indicators/${fx}/values`, {
      date: '2026-12-18',
      value: 1400,
      note: null,
    });

    answers.set(
      FEEDS.CBN_USD_OFFICIAL.sources[0]!.url,
      usd([
        ['2026-12-19', 1398.0854],
        ['2026-12-18', 1396.4884],
        ['2026-12-17', 1395.1],
        ['2023-12-29', 900.5], // before the two years fetched
      ]),
    );
    expect((await call(HASSAN, 'post', `/indicators/${fx}/fetch`)).status).toBe(403);
    const fetched = await call(AMARA, 'post', `/indicators/${fx}/fetch`);
    expect(fetched.status).toBe(200);
    expect(fetched.body).toEqual({
      added: 2,
      alreadyRecorded: 0,
      keptYours: 1,
      latest: { date: '2026-12-19', value: 1398.0854 },
      problem: null,
    });

    const after = (await call(AMARA, 'get', `/indicators/${fx}`)).body;
    expect(after.values.map((v: { date: string; value: number }) => [v.date, v.value])).toEqual([
      ['2026-12-19', 1398.0854],
      ['2026-12-18', 1400],
      ['2026-12-17', 1395.1],
    ]);
    expect(after.values[0]).toMatchObject({
      recordedBy: null,
      note: 'From Central Bank of Nigeria, fetched automatically',
    });
    expect(after.feedCheckedAt).toBe('2026-12-22T09:00:00.000Z');

    const again = await call(AMARA, 'post', `/indicators/${fx}/fetch`);
    expect(again.body).toMatchObject({ added: 0, alreadyRecorded: 2, keptYours: 1 });
    const audit = await admin.query(
      `SELECT after FROM "AuditEvent" WHERE action = 'INDICATOR_VALUES_FETCHED' AND "entityId" = $1`,
      [fx],
    );
    expect(audit.rows).toEqual([
      {
        after: {
          feed: 'CBN_USD_OFFICIAL',
          added: 2,
          from: '2026-12-17',
          to: '2026-12-19',
          keptYours: 1,
        },
      },
    ]);
  });

  it('fetches every feed, naming the ones that fail, and keeps the problem until one works', async () => {
    answers.set(
      FEEDS.CBN_HEADLINE_INFLATION.sources[0]!.url,
      JSON.stringify([
        { tyear: 2026, tmonth: 11, allItemsYearOn: '13.92', foodYearOn: '17.94' },
        { tyear: 2026, tmonth: 10, allItemsYearOn: '14.06', foodYearOn: '18.10' },
      ]),
    );
    answers.set(
      FEEDS.CBN_POLICY_RATE.sources[0]!.url,
      JSON.stringify([
        { tyear: 2026, tmonth: 11, mpr: '23.00' },
        { tyear: 2026, tmonth: 10, mpr: '23.00' },
        { tyear: 2026, tmonth: 9, mpr: '24.50' },
      ]),
    );
    answers.set(
      FEEDS.WORLD_BANK_NGA_GDP_GROWTH.sources[0]!.url,
      '<html>Maintenance</html>',
    );
    // The crude oil price is offline.

    const all = await call(AMARA, 'post', '/indicators/fetch');
    expect(all.status).toBe(200);
    const by = (name: string) =>
      all.body.items.find((i: { name: string }) => i.name === name);
    expect(all.body.items).toHaveLength(6);
    expect(by('Headline inflation (year on year)')).toMatchObject({
      added: 2,
      latest: { date: '2026-11-30', value: 13.92 },
      problem: null,
    });
    expect(by('Food inflation (year on year)').latest).toEqual({
      date: '2026-11-30',
      value: 17.94,
    });
    // Only the change: 24.5 from September, 23 from October.
    expect(by('Monetary Policy Rate')).toMatchObject({ added: 2, problem: null });
    expect(by('Real GDP growth (annual)').problem).toMatch(
      /^World Bank sent figures SIMS could not read, so nothing was recorded/,
    );
    expect(by('Crude oil price (Bonny Light)').problem).toMatch(
      /^Central Bank of Nigeria did not answer/,
    );

    const crude = id('Crude oil price (Bonny Light)');
    expect((await call(AMARA, 'get', `/indicators/${crude}`)).body.feedProblem).toMatch(
      /did not answer/,
    );
    answers.set(
      FEEDS.CBN_CRUDE_OIL.sources[0]!.url,
      JSON.stringify([
        { id: 2, postDate: '11/12/2026', crudeOilPrice: '90.44' },
        { id: 1, postDate: '10/12/2026', crudeOilPrice: '100.34' },
      ]),
    );
    const fixed = await call(AMARA, 'post', `/indicators/${crude}/fetch`);
    expect(fixed.body).toMatchObject({
      added: 2,
      latest: { date: '2026-12-11', value: 90.44 },
      problem: null,
    });
    expect((await call(AMARA, 'get', `/indicators/${crude}`)).body.feedProblem).toBeNull();
  });

  it('checks assumptions on fetched values, and keeps the feed to its unit', async () => {
    const fx = id('Exchange rate, naira per US dollar (official market)');
    const dig004 = (
      await admin.query(`SELECT id FROM "Initiative" WHERE code = 'DIG-004'`)
    ).rows[0].id;
    const stated = await call(HASSAN, 'post', `/initiatives/${dig004}/assumptions`, {
      indicatorId: fx,
      direction: 'AT_MOST',
      threshold: 1400,
      impact: 'Imported servers are priced in dollars',
    });
    expect(stated.body.state).toBe('HOLDS');

    answers.set(
      FEEDS.CBN_USD_OFFICIAL.sources[0]!.url,
      usd([
        ['2026-12-22', 1410.25],
        ['2026-12-19', 1398.0854],
      ]),
    );
    expect((await call(AMARA, 'post', `/indicators/${fx}/fetch`)).body.added).toBe(1);
    const after = (await call(HASSAN, 'get', `/initiatives/${dig004}/assumptions`)).body
      .items[0];
    expect(after).toMatchObject({
      state: 'BROKEN',
      broken: { date: '2026-12-22', value: 1410.25 },
      escalation: { status: 'OPEN' },
    });

    const wrongUnit = await call(AMARA, 'patch', `/indicators/${fx}`, {
      feed: 'CBN_HEADLINE_INFLATION',
    });
    expect(wrongUnit.status).toBe(400);
    expect(wrongUnit.body.errors[0]).toMatchObject({
      path: 'feed',
      message: 'This source gives values in %. Change the unit to % first',
    });
    const unitAway = await call(AMARA, 'patch', `/indicators/${fx}`, { unit: '₦' });
    expect(unitAway.body.errors[0].path).toBe('unit');

    const byHand = await call(AMARA, 'post', '/indicators', {
      name: 'Peer bank A: mobile app users',
      category: 'PEER',
      unit: 'million users',
      frequency: 'QUARTERLY',
    });
    expect(byHand.body.feed).toBeNull();
    const none = await call(AMARA, 'post', `/indicators/${byHand.body.id}/fetch`);
    expect(none.status).toBe(409);
    expect(none.body.code).toBe('INDICATOR_HAS_NO_FEED');
  });
});
