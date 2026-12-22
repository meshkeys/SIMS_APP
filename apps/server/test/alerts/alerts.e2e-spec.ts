import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { MAILER } from '../../src/infrastructure/mail/index.js';
import { AlertsService } from '../../src/modules/alerts/alerts.service.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';
import { FakeMailer } from '../setup/fake-mailer.js';

const AMARA = emailFor('strategyHead'); // Strategy Office
const HASSAN = emailFor('headDigital'); // owns DIG-004
const ED_BUSINESS = emailFor('edBusiness'); // sponsors DIG-004
const NKECHI = emailFor('productManager'); // holds the task
const DEMO_NOW = new Date('2026-10-16T09:00:00Z');

/** Alerts when someone changes your work (slice 49b). */
describe('Alerts (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const mailer = new FakeMailer();
  const people: Record<string, string> = {};
  let dig004 = '';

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
  const alertsOf = async (as: string) =>
    (await call(as, 'get', '/alerts')).body;
  const mailsTo = (email: string) => mailer.sent.filter((m) => m.to === email);

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [
        { provide: MAILER, useValue: mailer },
        { provide: CLOCK, useValue: new FixedClock(DEMO_NOW) },
      ],
    });
    token = signInAs(app);
    dig004 = (
      await admin.query(`SELECT id FROM "Initiative" WHERE code = 'DIG-004'`)
    ).rows[0].id;
    for (const row of (
      await admin.query(
        `SELECT u.email, m.id FROM "Membership" m JOIN "User" u ON u.id = m."userId"`,
      )
    ).rows)
      people[row.email] = row.id;
    // Alerts are stamped by the database clock; keep them inside the
    // email window of the fixed clock.
    await admin.query(`DELETE FROM "Alert"`);
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  const restamp = () =>
    admin.query(`UPDATE "Alert" SET "createdAt" = $1`, [DEMO_NOW]);

  it('tells everyone on a task what changed, but not whoever changed it', async () => {
    const initiative = await call(HASSAN, 'get', `/initiatives/${dig004}`);
    const added = await call(
      HASSAN,
      'post',
      `/milestones/${initiative.body.milestones[0].id}/tasks`,
      { title: 'Draft the vendor contract', assigneeId: people[NKECHI] },
    );
    expect(added.status).toBe(201);
    const task = added.body.milestones[0].tasks.find(
      (t: { title: string }) => t.title === 'Draft the vendor contract',
    );

    const nkechi = await alertsOf(NKECHI);
    expect(nkechi.unread).toBe(1);
    expect(nkechi.items[0]).toMatchObject({
      subject: 'TASK',
      title: 'Draft the vendor contract',
      context: expect.stringContaining('DIG-004'),
      change: 'added it',
      link: `/initiatives/${dig004}?tab=milestones`,
      actor: { name: 'Hassan Danjuma' },
      read: false,
    });
    expect((await alertsOf(ED_BUSINESS)).unread).toBe(1); // the sponsor
    expect((await alertsOf(HASSAN)).unread).toBe(0); // made the change

    const done = await call(NKECHI, 'patch', `/tasks/${task.id}`, {
      status: 'DONE',
    });
    expect(done.status).toBe(200);
    const hassan = await alertsOf(HASSAN);
    expect(hassan.items[0]).toMatchObject({
      change: 'marked it Done',
      actor: { name: 'Nkechi Ibe' },
    });
    expect((await alertsOf(NKECHI)).unread).toBe(1);

    await call(NKECHI, 'put', `/tasks/${task.id}/response`, {
      response: 'Sent to Legal for review.',
    });
    expect((await alertsOf(HASSAN)).items[0].change).toBe(
      'wrote a response: “Sent to Legal for review.”',
    );

    // Saving without a real change says nothing.
    const before = (await alertsOf(HASSAN)).unread;
    await call(NKECHI, 'patch', `/tasks/${task.id}`, { status: 'DONE' });
    expect((await alertsOf(HASSAN)).unread).toBe(before);
  });

  it('marks alerts read, some or all, for that person only', async () => {
    const hassan = await alertsOf(HASSAN);
    const one = await call(HASSAN, 'post', '/alerts/read', {
      ids: [hassan.items[0].id],
    });
    expect(one.body.unread).toBe(hassan.unread - 1);
    expect((await call(HASSAN, 'post', '/alerts/read', {})).body.unread).toBe(
      0,
    );
    expect((await call(HASSAN, 'get', '/alerts/count')).body.unread).toBe(0);
    expect((await alertsOf(ED_BUSINESS)).unread).toBeGreaterThan(0);
  });

  it('tells the initiative’s people when its status or response changes', async () => {
    await call(AMARA, 'put', `/initiatives/${dig004}/response`, {
      response: 'Board asked for a revised timeline.',
    });
    const hassan = await alertsOf(HASSAN);
    expect(hassan.items[0]).toMatchObject({
      subject: 'INITIATIVE',
      title: 'Launch Digital Investment Platform',
      change: 'wrote a response: “Board asked for a revised timeline.”',
    });
  });

  it('tells the holder, chair and scheduler about an action item, and a project task’s people', async () => {
    const meeting = await call(AMARA, 'post', '/meetings', {
      title: 'Alert probe meeting',
      meetingDate: '2026-10-12',
    });
    const action = await call(
      AMARA,
      'post',
      `/meetings/${meeting.body.id}/actions`,
      { title: 'Circulate the minutes', assigneeId: people[HASSAN] },
    );
    const actionId = action.body.actionItems[0].id;
    expect((await alertsOf(HASSAN)).items[0]).toMatchObject({
      subject: 'MEETING_ACTION',
      title: 'Circulate the minutes',
      context: 'From Alert probe meeting',
      change: 'added it',
    });
    const started = await call(
      HASSAN,
      'patch',
      `/meeting-actions/${actionId}`,
      { status: 'IN_PROGRESS' },
    );
    expect(started.status).toBe(200);
    expect((await alertsOf(AMARA)).items[0].change).toBe(
      'marked it In progress',
    );
    await call(AMARA, 'patch', `/meeting-actions/${actionId}`, {
      dueDate: '2026-10-30',
      dueDateReason: 'Waiting for the chair',
    });
    expect((await alertsOf(HASSAN)).items[0].change).toBe(
      'moved the due date to 30 Oct 2026 (Waiting for the chair)',
    );

    const project = await call(AMARA, 'post', '/projects', {
      name: 'Alert probe project',
      ownerId: people[ED_BUSINESS],
    });
    const departments = await call(AMARA, 'get', '/departments');
    const part = await call(
      AMARA,
      'post',
      `/projects/${project.body.id}/workstreams`,
      { departmentId: departments.body[0].id },
    );
    const added = await call(
      AMARA,
      'post',
      `/projects/${project.body.id}/tasks`,
      {
        workstreamId: part.body.workstreams[0].id,
        title: 'Book the hall',
        assigneeId: people[HASSAN],
      },
    );
    const taskId = added.body.workstreams[0].tasks[0].id;
    await call(HASSAN, 'patch', `/project-tasks/${taskId}`, {
      status: 'IN_PROGRESS',
    });
    const owner = await alertsOf(ED_BUSINESS);
    expect(owner.items[0]).toMatchObject({
      subject: 'PROJECT_TASK',
      title: 'Book the hall',
      change: 'marked it In progress',
      link: `/projects/${project.body.id}`,
    });
  });

  it('emails at once, once a day, or never, as each person chose', async () => {
    expect(
      (await call(NKECHI, 'put', '/me/alert-emails', { alertEmails: 'DAILY' }))
        .body,
    ).toEqual({ alertEmails: 'DAILY' });
    await call(ED_BUSINESS, 'put', '/me/alert-emails', { alertEmails: 'OFF' });
    expect(
      (await call(HASSAN, 'put', '/me/alert-emails', { alertEmails: 'SOON' }))
        .status,
    ).toBe(400);
    await restamp();
    mailer.sent.length = 0;

    const service = app.get(AlertsService);
    expect(await service.tick()).toBeGreaterThan(0);
    const hassan = mailsTo(HASSAN);
    expect(hassan).toHaveLength(1); // a burst comes as one email
    expect(hassan[0]!.subject).toMatch(/changes to your work/);
    expect(hassan[0]!.text).toContain('Nkechi Ibe marked it Done');
    expect(hassan[0]!.text).toContain('/alerts');
    expect(mailsTo(NKECHI)).toEqual([]); // once a day
    expect(mailsTo(ED_BUSINESS)).toEqual([]); // never

    // Each alert goes out once.
    expect(await service.tick()).toBe(0);

    await call(AMARA, 'post', '/reminders/run', { run: 'DAILY' });
    const daily = mailsTo(NKECHI);
    expect(daily).toHaveLength(1);
    expect(daily[0]!.subject).toMatch(
      /^Today in .*: \d+ changes? to your work$/,
    );
    expect(mailsTo(ED_BUSINESS)).toEqual([]);
    // The bell still has them.
    expect((await alertsOf(ED_BUSINESS)).unread).toBeGreaterThan(0);
  });
});
