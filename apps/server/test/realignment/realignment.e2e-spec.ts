import type { NestExpressApplication } from '@nestjs/platform-express';
import type {
  InitiativeDetail,
  RealignmentReview,
  RealignmentReviewList,
} from '@sims/contracts';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead'); // Strategy Office
const CEO = emailFor('ceo');
const BOARD = emailFor('boardChair');
const HEAD_INFRA = emailFor('headInfra'); // owns DIG-003

/** Quarterly realignment review (slice 51f, ADR-061). */
describe('Realignment reviews (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const ids = new Map<string, string>();
  let reviewId: string;

  const call = async (
    as: string,
    method: 'get' | 'post' | 'put' | 'delete',
    path: string,
    body?: object,
  ) => {
    const bearer = await token(as);
    const req = request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' });
    return body ? req.send(body) : req;
  };
  const inDelivery = async () =>
    (
      await admin.query(
        `SELECT i.code, i.status, i."isSensitive" FROM "Initiative" i
         WHERE i.status IN ('ACTIVE', 'ON_HOLD') ORDER BY i.code`,
      )
    ).rows as { code: string; status: string; isSensitive: boolean }[];

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [
        { provide: CLOCK, useValue: new FixedClock(new Date('2026-10-16T09:00:00Z')) },
      ],
    });
    token = signInAs(app);
    const rows = await admin.query(`SELECT id, code FROM "Initiative"`);
    for (const r of rows.rows) ids.set(r.code, r.id);
    await admin.query(`DELETE FROM "Alert"`);
    // One initiative paused, so the review can resume it.
    await admin.query(`UPDATE "Initiative" SET status = 'ON_HOLD' WHERE code = 'OPS-003'`);
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('opens one review of the work in delivery, what needs attention first', async () => {
    expect((await call(HEAD_INFRA, 'get', '/realignment-reviews')).status).toBe(403);
    expect((await call(BOARD, 'post', '/realignment-reviews', {})).status).toBe(403);

    const before = (await call(AMARA, 'get', '/realignment-reviews')).body as RealignmentReviewList;
    expect(before).toEqual({ reviews: [], suggestedTitle: 'Q4 2026 review', can: { open: true } });

    const opened = await call(AMARA, 'post', '/realignment-reviews', {});
    expect(opened.status).toBe(201);
    const review = opened.body as RealignmentReview;
    reviewId = review.id;
    expect(review).toMatchObject({
      title: 'Q4 2026 review',
      status: 'OPEN',
      openedBy: { name: 'Amara Bello' },
      can: { decide: true, close: true, remove: true },
    });
    const all = await inDelivery();
    expect(review.rows).toHaveLength(all.length);
    expect(review.counts).toMatchObject({ initiatives: all.length, decided: 0 });
    // Red first; the paused one is in, with its status.
    expect(review.rows[0]!.signals.health).toBe('RED');
    expect(review.rows.find((r) => r.initiative.code === 'OPS-003')!.initiative.status).toBe('ON_HOLD');
    const dig009 = review.rows.find((r) => r.initiative.code === 'DIG-009')!;
    expect(dig009.signals.earlyWarnings.map((w) => w.kind)).toContain('MILESTONE_SLIPPING');
    expect(dig009.initiative.pillar).toMatchObject({ code: expect.any(String) });

    const again = await call(CEO, 'post', '/realignment-reviews', { title: 'Another' });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('REVIEW_ALREADY_OPEN');

    // The Board reads it, without sensitive work, and cannot decide.
    const board = (await call(BOARD, 'get', `/realignment-reviews/${reviewId}`)).body as RealignmentReview;
    expect(board.rows).toHaveLength(all.filter((i) => !i.isSensitive).length);
    expect(board.can).toEqual({ decide: false, close: false, remove: false });
  });

  it('records decisions, needing a reason unless it continues, and every one before closing', async () => {
    const path = (code: string) => `/realignment-reviews/${reviewId}/initiatives/${ids.get(code)}`;
    const noReason = await call(AMARA, 'put', path('DIG-003'), { priority: 3, decision: 'PAUSE' });
    expect(noReason.status).toBe(400);
    expect(noReason.body.errors[0]).toMatchObject({ path: 'reason' });

    const draft = (
      await admin.query(`SELECT code FROM "Initiative" WHERE status = 'DRAFT' LIMIT 1`)
    ).rows[0].code as string;
    expect((await call(AMARA, 'put', path(draft), { priority: 2, decision: 'CONTINUE' })).status).toBe(404);

    const paused = await call(AMARA, 'put', path('DIG-003'), {
      priority: 3,
      decision: 'PAUSE',
      reason: 'Funding moved to the payment switch',
    });
    expect(paused.status).toBe(200);
    expect((paused.body as RealignmentReview).counts).toMatchObject({ decided: 1, PAUSE: 1 });

    const early = await call(AMARA, 'post', `/realignment-reviews/${reviewId}/close`, {});
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('DECISIONS_MISSING');

    // The MD/CEO decides too.
    await call(CEO, 'put', path('CX-004'), { priority: 4, decision: 'STOP', reason: 'Market moved on' });
    await call(CEO, 'put', path('DIG-009'), { priority: 1, decision: 'SPEED_UP', reason: 'Critical for the switch' });
    // The rest continue at their priority, in one go; those decided are kept.
    const rest = await call(AMARA, 'post', `/realignment-reviews/${reviewId}/continue-rest`);
    expect(rest.status).toBe(200);
    const all = await inDelivery();
    expect((rest.body as RealignmentReview).counts).toMatchObject({
      initiatives: all.length,
      decided: all.length,
      CONTINUE: all.length - 3,
      PAUSE: 1,
      STOP: 1,
      SPEED_UP: 1,
    });
  });

  it('closes the review and carries the decisions out', async () => {
    const closed = await call(AMARA, 'post', `/realignment-reviews/${reviewId}/close`, {
      summary: 'Focus on the payment switch',
    });
    expect(closed.status).toBe(200);
    const review = closed.body as RealignmentReview;
    expect(review).toMatchObject({
      status: 'CLOSED',
      summary: 'Focus on the payment switch',
      closedBy: { name: 'Amara Bello' },
      gaps: [],
      can: { decide: false, close: false, remove: false },
    });
    expect(review.counts).toMatchObject({ PAUSE: 1, STOP: 1, SPEED_UP: 1 });

    const status = async (code: string) =>
      (await admin.query(`SELECT status, priority FROM "Initiative" WHERE code = $1`, [code])).rows[0];
    expect(await status('DIG-003')).toEqual({ status: 'ON_HOLD', priority: 3 });
    expect(await status('CX-004')).toEqual({ status: 'CANCELLED', priority: 4 });
    expect(await status('DIG-009')).toMatchObject({ status: 'ACTIVE', priority: 1 });
    expect(await status('OPS-003')).toMatchObject({ status: 'ACTIVE' });

    // As it was when it closed.
    const row = review.rows.find((r) => r.initiative.code === 'DIG-003')!;
    expect(row.initiative.status).toBe('ACTIVE');
    expect(row.statusAfter).toBe('ON_HOLD');
    expect(row.signals.health).toBe('GREEN');
    expect(row.decision).toMatchObject({ decision: 'PAUSE', priority: 3, reason: 'Funding moved to the payment switch' });

    // The owner hears; the initiative shows the decision and its activity.
    const alerts = (
      await admin.query(
        `SELECT a.change FROM "Alert" a JOIN "Membership" m ON m.id = a."membershipId"
         JOIN "User" u ON u.id = m."userId" WHERE u.email = $1 AND a."subjectId" = $2`,
        [HEAD_INFRA, ids.get('DIG-003')],
      )
    ).rows.map((r) => r.change);
    expect(alerts).toContain(
      'Q4 2026 review decided to pause it (Funding moved to the payment switch); priority 2 → 3',
    );
    const dig003 = (await call(AMARA, 'get', `/initiatives/${ids.get('DIG-003')}`)).body as InitiativeDetail;
    expect(dig003.realignment).toMatchObject({
      reviewTitle: 'Q4 2026 review',
      decision: 'PAUSE',
      priority: 3,
    });
    expect(dig003.activity.map((a) => a.summary)).toContain('Q4 2026 review: Pause, priority 2 → 3');

    const late = await call(AMARA, 'put', `/realignment-reviews/${reviewId}/initiatives/${ids.get('DIG-003')}`, {
      priority: 1,
      decision: 'CONTINUE',
    });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('REVIEW_CLOSED');
    expect((await call(AMARA, 'delete', `/realignment-reviews/${reviewId}`)).status).toBe(409);
  });

  it('lists past reviews and discards an open one', async () => {
    const list = (await call(CEO, 'get', '/realignment-reviews')).body as RealignmentReviewList;
    expect(list.can.open).toBe(true);
    expect(list.reviews).toMatchObject([{ title: 'Q4 2026 review', status: 'CLOSED' }]);

    const extra = (await call(CEO, 'post', '/realignment-reviews', { title: 'Mid-quarter check' })).body as RealignmentReview;
    expect((await call(CEO, 'delete', `/realignment-reviews/${extra.id}`)).status).toBe(204);
    expect(((await call(CEO, 'get', '/realignment-reviews')).body as RealignmentReviewList).reviews).toHaveLength(1);
  });
});
