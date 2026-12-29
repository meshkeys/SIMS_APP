import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead');
const NOW = new Date('2026-10-16T09:00:00Z');

/** Quarterly review decisions in the Board pack (slice 51h, ADR-078). */
describe('Quarterly review decisions in packs (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  let snapshotId = '';
  const ids = new Map<string, string>();

  const call = async (
    as: string,
    method: 'get' | 'post' | 'put',
    path: string,
    body?: object,
  ) => {
    const bearer = await token(as);
    const req = request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' });
    return body ? req.send(body) : req;
  };
  const preview = (audience: 'BOARD' | 'EXCO') =>
    call(AMARA, 'post', '/reports/preview', {
      snapshotId,
      template: 'QUARTERLY_BOARD',
      audience,
      sections: ['quarterly_review'],
    });

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [{ provide: CLOCK, useValue: new FixedClock(NOW) }],
    });
    token = signInAs(app);
    for (const r of (await admin.query(`SELECT id, code FROM "Initiative"`))
      .rows)
      ids.set(r.code, r.id);

    // A quarterly review: speed one up, pause a sensitive one, the rest continue.
    const opened = await call(AMARA, 'post', '/realignment-reviews', {});
    expect(opened.status).toBe(201);
    const review = opened.body.id as string;
    const decide = (code: string, body: object) =>
      call(
        AMARA,
        'put',
        `/realignment-reviews/${review}/initiatives/${ids.get(code)}`,
        body,
      );
    expect(
      (
        await decide('DIG-004', {
          priority: 1,
          decision: 'SPEED_UP',
          reason: 'The Board wants the platform before the year end',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await decide('OPS-004', {
          priority: 3,
          decision: 'PAUSE',
          reason: 'Waiting on the regulator',
        })
      ).status,
    ).toBe(200);
    await call(AMARA, 'post', `/realignment-reviews/${review}/continue-rest`);
    const closed = await call(
      AMARA,
      'post',
      `/realignment-reviews/${review}/close`,
      { summary: 'Speed up digital; hold the regulated work.' },
    );
    expect(closed.status).toBe(200);

    // Then October locks.
    const october = (
      await admin.query(
        `SELECT id FROM "ReportingPeriod" WHERE name = 'October 2026'`,
      )
    ).rows[0].id;
    const locked = await call(AMARA, 'post', `/periods/${october}/lock`, {
      lockUnfinished: true,
      approveAwaitingSponsor: true,
    });
    expect(locked.status).toBe(200);
    snapshotId = (
      await admin.query(
        `SELECT id FROM "ReportSnapshot" WHERE "periodId" = $1 AND kind = 'PERIOD_LOCK'`,
        [october],
      )
    ).rows[0].id;
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('freezes the review closed since the last quarter was locked', async () => {
    const { rows } = await admin.query(
      `SELECT data -> 'reviews' AS reviews FROM "ReportSnapshot" WHERE id = $1`,
      [snapshotId],
    );
    const [review] = rows[0].reviews;
    expect(rows[0].reviews).toHaveLength(1);
    expect(review).toMatchObject({
      title: 'Q4 2026 review',
      closedOn: '2026-10-16',
      summary: 'Speed up digital; hold the regulated work.',
      counts: { SPEED_UP: 1, PAUSE: 1, STOP: 0 },
    });
    expect(review.counts.CONTINUE).toBeGreaterThan(10);
    // Only what changed: plain continues at the same priority are left out.
    expect(
      review.changes.map((c: { code: string; decision: string }) => [
        c.code,
        c.decision,
      ]),
    ).toEqual([
      ['DIG-004', 'SPEED_UP'],
      ['OPS-004', 'PAUSE'],
    ]);
  });

  it('names sensitive decisions for EXCO only', async () => {
    const exco = await preview('EXCO');
    expect(exco.status).toBe(200);
    expect(exco.body.sections[0]).toMatchObject({
      key: 'quarterly_review',
      title: 'Quarterly review decisions',
      pages: 1,
      sensitiveLeftOut: 0,
    });
    expect(exco.body.sections[0].changes).toHaveLength(2);

    const board = await preview('BOARD');
    const section = board.body.sections[0];
    expect(section.changes).toEqual([
      {
        review: 'Q4 2026 review',
        code: 'DIG-004',
        title: expect.any(String),
        decision: 'SPEED_UP',
        priorityBefore: expect.any(Number),
        priority: 1,
        reason: 'The Board wants the platform before the year end',
      },
    ]);
    expect(section.sensitiveLeftOut).toBe(1);
    expect(section.reviews[0].counts.pause).toBe(1);
  });

  it('prints in every format, and older snapshots say no review closed', async () => {
    const pack = await call(AMARA, 'post', '/reports/packs', {
      snapshotId,
      template: 'QUARTERLY_BOARD',
      audience: 'BOARD',
      sections: ['quarterly_review'],
      formats: ['PDF', 'PPTX', 'XLSX'],
    });
    expect(pack.status).toBe(201);
    expect(pack.body).toMatchObject({
      status: 'READY',
      available: ['PDF', 'PPTX', 'XLSX'],
      error: null,
    });

    const september = (
      await call(AMARA, 'get', '/reports/snapshots')
    ).body.find((s: { period: string }) => s.period === 'September 2026');
    const older = await call(AMARA, 'post', '/reports/preview', {
      snapshotId: september.id,
      template: 'QUARTERLY_BOARD',
      audience: 'BOARD',
      sections: ['quarterly_review'],
    });
    expect(older.body.sections[0]).toMatchObject({
      reviews: [],
      changes: [],
      pages: 1,
    });
  }, 60_000);
});
