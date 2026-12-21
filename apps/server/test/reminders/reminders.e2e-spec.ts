import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { MAILER } from '../../src/infrastructure/mail/index.js';
import { RemindersService } from '../../src/modules/reminders/reminders.service.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';
import { FakeMailer } from '../setup/fake-mailer.js';

const AMARA = emailFor('strategyHead'); // Strategy Office: gets the plan at a glance
const HASSAN = emailFor('headDigital'); // owns DIG-002
const CEO = emailFor('ceo'); // turns reminder emails off
const INVITEE = 'waiting.invitee@example.com';

/** Monday 19 October 2026, 09:30 in Lagos: past the default hour (08:00). */
const MONDAY = new Date('2026-10-19T08:30:00Z');

/** Reminder emails on a timer (ADR-043). */
describe('Reminders (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const mailer = new FakeMailer();
  let organisationId = '';

  const call = async (
    as: string,
    method: 'get' | 'post' | 'patch' | 'put',
    path: string,
    body?: object,
  ) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' })
      .send(body);
  };
  const tick = () => app.get(RemindersService).tick();
  const mailsTo = (email: string) => mailer.sent.filter((m) => m.to === email);

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [
        { provide: MAILER, useValue: mailer },
        { provide: CLOCK, useValue: new FixedClock(MONDAY) },
      ],
    });
    token = signInAs(app);
    organisationId = (
      await admin.query(`SELECT id FROM "Organisation" LIMIT 1`)
    ).rows[0].id;
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('lets the Strategy Office set the day, hour and due-soon window', async () => {
    const defaults = await call(AMARA, 'get', '/reminders/settings');
    expect(defaults.status).toBe(200);
    expect(defaults.body).toEqual({
      enabled: true,
      day: 1,
      hour: 8,
      dueSoonDays: 3,
      timezone: 'Africa/Lagos',
      lastDailyOn: null,
      lastWeeklyOn: null,
    });
    expect((await call(HASSAN, 'get', '/reminders/settings')).status).toBe(403);
    expect(
      (await call(AMARA, 'patch', '/reminders/settings', { hour: 24 })).status,
    ).toBe(400);
    const changed = await call(AMARA, 'patch', '/reminders/settings', {
      dueSoonDays: 4,
    });
    expect(changed.body.dueSoonDays).toBe(4);
  });

  it('lets anyone turn their own reminder emails off', async () => {
    const off = await call(CEO, 'put', '/me/email-preferences', {
      emailReminders: false,
    });
    expect(off.body).toEqual({ emailReminders: false });
    expect((await call(CEO, 'get', '/me/work')).body.emailReminders).toBe(
      false,
    );
    expect((await call(HASSAN, 'get', '/me/work')).body.emailReminders).toBe(
      true,
    );
  });

  it('sends the daily and weekly reminders once when the hour comes', async () => {
    // A task of Hassan's due in two days, and someone invited with work
    // waiting since last week.
    const { rows } = await admin.query(
      `SELECT m.id AS milestone, i."ownerId" AS owner FROM "Milestone" m
         JOIN "Initiative" i ON i.id = m."initiativeId"
        WHERE i.code = 'DIG-002' ORDER BY m."sortOrder" LIMIT 1`,
    );
    await admin.query(
      `INSERT INTO "Task" (id, "organisationId", "milestoneId", title, "assigneeId", "dueDate", "updatedAt")
       VALUES (gen_random_uuid(), $1, $2, 'Reminder probe task', $3, '2026-10-21', now())`,
      [organisationId, rows[0].milestone, rows[0].owner],
    );
    const invited = await call(AMARA, 'post', '/invitations', {
      email: INVITEE,
      name: 'Waiting Invitee',
      roles: ['TASK_OWNER'],
    });
    await admin.query(
      `INSERT INTO "Task" (id, "organisationId", "milestoneId", title, "assigneeInvitationId", "updatedAt")
       VALUES (gen_random_uuid(), $1, $2, 'Task waiting for the invitee', $3, now())`,
      [organisationId, rows[0].milestone, invited.body.id],
    );
    await admin.query(
      `UPDATE "Invitation" SET "createdAt" = '2026-10-10' WHERE id = $1`,
      [invited.body.id],
    );
    mailer.sent.length = 0;

    expect(await tick()).toBe(2); // daily and weekly
    expect(await tick()).toBe(0); // already taken

    // Daily: due soon.
    const dueSoon = mailsTo(HASSAN).find((m) =>
      m.subject.startsWith('Due soon'),
    );
    expect(dueSoon?.subject).toMatch(
      /^Due soon in Meridian Financial Group: \d+ items? in the next 4 days$/,
    );
    expect(dueSoon?.text).toContain('Task: Reminder probe task');
    expect(dueSoon?.text).toContain('Due 21 Oct 2026');

    // Daily: the invitee is nudged once, with a fresh link.
    const nudge = mailer.lastTo(INVITEE)!;
    expect(nudge.subject).toMatch(
      /^Reminder: Amara Bello has given you 1 piece of work/,
    );
    expect(nudge.text).toContain('Task waiting for the invitee');
    const reminded = await admin.query(
      `SELECT "remindedAt" FROM "Invitation" WHERE id = $1`,
      [invited.body.id],
    );
    expect(reminded.rows[0].remindedAt).not.toBeNull();

    // Weekly: Hassan's own work; Amara also sees the plan; the CEO opted out.
    const weekly = mailsTo(HASSAN).find((m) =>
      m.subject.startsWith('Your week'),
    )!;
    expect(weekly.subject).toBe(
      'Your week in Meridian Financial Group: 3 due this week',
    );
    expect(weekly.text).toContain('Off track (2)');
    expect(weekly.text).toContain('Nothing planned');
    expect(weekly.text).toContain('Due in the next 7 days (');
    expect(weekly.text).toContain('Task: Reminder probe task');
    expect(weekly.text).toContain('SIMS sends this every Monday');
    const amara = mailsTo(AMARA).find((m) =>
      m.subject.startsWith('Your week'),
    )!;
    expect(amara.text).toContain('Across the plan');
    expect(amara.text).toMatch(/Missing \d+ · Overdue \d+ · Off track \d+/);
    expect(mailsTo(CEO)).toEqual([]);

    const settings = await call(AMARA, 'get', '/reminders/settings');
    expect(settings.body.lastDailyOn).toBe('2026-10-19');
    expect(settings.body.lastWeeklyOn).toBe('2026-10-19');
  });

  it('never sends the same reminder twice, even when sent by hand', async () => {
    const before = mailer.sent.length;
    const weekly = await call(AMARA, 'post', '/reminders/run', {
      run: 'WEEKLY',
    });
    expect(weekly.status).toBe(200);
    expect(weekly.body.sent).toBe(0);
    const daily = await call(AMARA, 'post', '/reminders/run', { run: 'DAILY' });
    expect(daily.body.sent).toBe(0);
    expect(mailer.sent.length).toBe(before);
    expect(
      (await call(HASSAN, 'post', '/reminders/run', { run: 'DAILY' })).status,
    ).toBe(403);
  });

  it('sends nothing while reminders are off', async () => {
    await call(AMARA, 'patch', '/reminders/settings', { enabled: false });
    await admin.query(
      `UPDATE "Organisation" SET "remindersDailyOn" = NULL, "remindersWeeklyOn" = NULL`,
    );
    expect(await tick()).toBe(0);
  });
});
