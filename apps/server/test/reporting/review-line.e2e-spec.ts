import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead'); // Strategy Office
const HASSAN = emailFor('headDigital'); // owner of DIG-004
const COO = emailFor('coo'); // made Hassan's line manager here
const CHAIR = emailFor('boardChair');

const DEMO_NOW = new Date('2026-10-16T09:00:00Z');

interface Line {
  milestoneId: string;
  title: string;
  claimed: number | null;
  locked: boolean;
}

/**
 * The reporting line (slice 56e2, ADR-072): with the line manager step on,
 * a submitted update waits for the owner's line manager before the Strategy
 * Office may verify it; with the sponsor step off, verifying approves it.
 */
describe('The reporting line (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const clock = new FixedClock(DEMO_NOW);
  let october: string;
  let dig004: string;
  let cooId: string;

  const call = async (
    as: string,
    method: 'get' | 'post' | 'put',
    path: string,
    body?: object,
  ) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' })
      .send(body);
  };
  const path = (action = '') =>
    `/periods/${october}/updates/${dig004}${action}`;

  /** Hassan sends DIG-004 in again, with evidence for the raised claim. */
  const resubmit = async () => {
    const { body } = await call(HASSAN, 'get', path());
    const testing = (body.lines as Line[]).find(
      (l) => l.title === 'Testing and deployment',
    )!;
    const bearer = await token(HASSAN);
    await request(app.getHttpServer())
      .post(`/api/v1/milestones/${testing.milestoneId}/documents`)
      .auth(bearer, { type: 'bearer' })
      .attach('file', Buffer.from('%PDF-1.7\n%%EOF\n'), 'UAT log.pdf');
    const lines = (body.lines as Line[])
      .filter((l) => !l.locked)
      .map((l) => ({
        milestoneId: l.milestoneId,
        claimedCompletion:
          l.title === 'Technology development'
            ? 85
            : l.title === 'Testing and deployment'
              ? 44
              : (l.claimed ?? 0),
      }));
    return call(HASSAN, 'post', path('/submit'), { lines });
  };

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [{ provide: CLOCK, useValue: clock }],
    });
    token = signInAs(app);
    dig004 = (
      await admin.query(`SELECT id FROM "Initiative" WHERE code = 'DIG-004'`)
    ).rows[0].id;
    october = (
      await admin.query(
        `SELECT id FROM "ReportingPeriod" WHERE name = 'October 2026'`,
      )
    ).rows[0].id;
    // The cycle opened with both choices changed; Hassan reports to the COO.
    await admin.query(
      `UPDATE "ReportingPeriod" SET "lineManagerFirst" = true, "sponsorConfirms" = false WHERE id = $1`,
      [october],
    );
    cooId = (
      await admin.query(
        `SELECT m.id FROM "Membership" m JOIN "User" u ON u.id = m."userId" WHERE u.email = $1`,
        [COO],
      )
    ).rows[0].id;
    await admin.query(
      `UPDATE "Membership" m SET "managerId" = $1 FROM "User" u WHERE u.id = m."userId" AND u.email = $2`,
      [cooId, HASSAN],
    );
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('sends a submitted update to the owner’s line manager first, and tells them', async () => {
    const response = await resubmit();
    expect(response.status).toBe(200);
    expect(response.body.period.reviewLine).toEqual({
      lineManagerFirst: true,
      sponsorConfirms: false,
    });
    expect(response.body.update).toMatchObject({
      status: 'SUBMITTED',
      awaitingLineManager: true,
      endorsedAt: null,
      lineManager: { membershipId: cooId, name: 'Ibrahim Musa' },
    });

    const alerts = await admin.query(
      `SELECT change, link FROM "Alert" WHERE "membershipId" = $1 AND "subjectId" = $2`,
      [cooId, dig004],
    );
    expect(alerts.rows).toEqual([
      expect.objectContaining({
        change: 'resubmitted the monthly update for you to check',
        link: `/reviews?stage=with-line-manager&initiative=${dig004}`,
      }),
    ]);

    const mine = await call(COO, 'get', '/my-updates');
    expect(mine.body.toCheck).toBe(1);
    const tracker = await call(AMARA, 'get', `/periods/${october}`);
    expect(tracker.body.counts.awaitingLineManager).toBe(1);
  });

  it('lets the line manager see it in their queue, with the actions they have', async () => {
    const queue = await call(COO, 'get', `/periods/${october}/updates`);
    expect(
      queue.body.find((u: { code: string }) => u.code === 'DIG-004'),
    ).toMatchObject({ awaitingLineManager: true, status: 'SUBMITTED' });

    const form = await call(COO, 'get', path());
    expect(form.status).toBe(200);
    expect(form.body.can).toMatchObject({
      endorse: true,
      challenge: true,
      verify: false,
      approve: false,
      comment: true,
    });
  });

  it('keeps the Strategy Office from verifying until the line manager has checked', async () => {
    const office = await call(AMARA, 'get', path());
    expect(office.body.can).toMatchObject({ verify: false, endorse: true });
    const verify = await call(AMARA, 'post', path('/verify'), {
      lines: (office.body.lines as Line[]).map((l) => ({
        milestoneId: l.milestoneId,
        verifiedCompletion: l.claimed ?? 0,
      })),
    });
    expect(verify.status).toBe(409);
    expect(verify.body.code).toBe('AWAITING_LINE_MANAGER');
  });

  it('lets no one else check it', async () => {
    const response = await call(CHAIR, 'post', path('/endorse'), {});
    expect(response.status).toBe(403);
    expect(response.body.code).toBe('LINE_MANAGER_ONLY');
  });

  it('lets the line manager send it back; a resubmission waits for them again', async () => {
    const challenge = await call(COO, 'post', path('/challenge'), {
      comment: 'The testing figure needs the UAT sign-off attached.',
    });
    expect(challenge.status).toBe(200);
    expect(challenge.body.update.status).toBe('CHALLENGED');

    const again = await resubmit();
    expect(again.body.update).toMatchObject({
      status: 'SUBMITTED',
      awaitingLineManager: true,
    });
  });

  it('passes it to the Strategy Office once the line manager checks it', async () => {
    const response = await call(COO, 'post', path('/endorse'), {
      comment: 'Looks right; UAT log attached.',
    });
    expect(response.status).toBe(200);
    expect(response.body.update.awaitingLineManager).toBe(false);
    expect(response.body.update.endorsedAt).not.toBeNull();
    expect(response.body.can.endorse).toBe(false);
    expect((await call(COO, 'post', path('/endorse'), {})).status).toBe(409);

    const audit = await admin.query(
      `SELECT after FROM "AuditEvent" WHERE action = 'UPDATE_ENDORSED' AND "entityId" = $1`,
      [dig004],
    );
    expect(audit.rows).toEqual([{ after: { onBehalfOfLineManager: false } }]);
  });

  it('approves the update on verification when the cycle has no sponsor step', async () => {
    const office = await call(AMARA, 'get', path());
    expect(office.body.can.verify).toBe(true);
    const verified = await call(AMARA, 'post', path('/verify'), {
      lines: (office.body.lines as Line[]).map((l) => ({
        milestoneId: l.milestoneId,
        verifiedCompletion: l.claimed ?? 0,
      })),
    });
    expect(verified.status).toBe(200);
    expect(verified.body.update).toMatchObject({
      status: 'APPROVED',
      verifiedProgress: 65,
    });
    expect(verified.body.update.approvedAt).not.toBeNull();
    const initiative = await admin.query(
      `SELECT "lastVerifiedUpdateAt" FROM "Initiative" WHERE id = $1`,
      [dig004],
    );
    expect(initiative.rows[0].lastVerifiedUpdateAt).not.toBeNull();
  });

  it('copies the rules’ reporting line and cadence onto the next cycle when it opens', async () => {
    await admin.query(
      `UPDATE "Ruleset" SET config = jsonb_set(jsonb_set(config::jsonb, '{reviewLine}', '{"lineManagerFirst": true, "sponsorConfirms": false}'), '{reportingCycle,cadence}', '"FORTNIGHTLY"')
         WHERE status = 'ACTIVE' AND "organisationId" = (SELECT "organisationId" FROM "ReportingPeriod" WHERE id = $1)`,
      [october],
    );
    await admin.query(
      `UPDATE "ReportingPeriod" SET status = 'LOCKED', "lockedAt" = now() WHERE id = $1`,
      [october],
    );
    // Every two weeks (slice 56f): the fortnight after October.
    const next = await call(AMARA, 'get', '/periods/next');
    expect(next.body).toEqual({
      cadence: 'FORTNIGHTLY',
      name: '1–14 Nov 2026',
      startDate: '2026-11-01',
      endDate: '2026-11-14',
      opensOn: '2026-11-08',
    });
    const { cadence: _cadence, ...suggested } = next.body;
    const opened = await call(AMARA, 'post', '/periods', suggested);
    expect(opened.status).toBe(201);
    expect(opened.body).toMatchObject({
      name: '1–14 Nov 2026',
      cadence: 'FORTNIGHTLY',
    });
    expect(opened.body.reviewLine).toEqual({
      lineManagerFirst: true,
      sponsorConfirms: false,
    });
  });

  it('opens another cycle while one runs, and locks at any stage (slice 56g)', async () => {
    const first = (await call(AMARA, 'get', '/periods/current')).body;
    expect(first.name).toBe('1–14 Nov 2026');
    const next = await call(AMARA, 'get', '/periods/next');
    expect(next.body.name).toBe('15–28 Nov 2026');
    const { cadence: _cadence, ...suggested } = next.body;
    const second = await call(AMARA, 'post', '/periods', suggested);
    expect(second.status).toBe(201);

    // Owners see both open cycles and can switch between them.
    const mine = await call(HASSAN, 'get', '/my-updates');
    expect(mine.body.openPeriods.map((p: { name: string }) => p.name)).toEqual([
      '1–14 Nov 2026',
      '15–28 Nov 2026',
    ]);
    expect(mine.body.period.name).toBe('1–14 Nov 2026');
    const later = await call(
      HASSAN,
      'get',
      `/my-updates?periodId=${second.body.id}`,
    );
    expect(later.body.period.name).toBe('15–28 Nov 2026');

    // Locked straight from owner submission, with nothing submitted.
    const locked = await call(AMARA, 'post', `/periods/${first.id}/lock`, {});
    expect(locked.status).toBe(200);
    expect(locked.body.status).toBe('LOCKED');
  });
});
