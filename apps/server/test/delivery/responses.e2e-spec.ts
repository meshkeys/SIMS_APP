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
const NKECHI = emailFor('productManager'); // holds the task
const COO = emailFor('coo'); // not on any of it
const DEMO_NOW = new Date('2026-10-16T09:00:00Z');

/** The latest response on a task, project task, action item or initiative (slice 49a). */
describe('Latest responses (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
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
  const lastAudit = async (action: string) =>
    (
      await admin.query(
        `SELECT before, after FROM "AuditEvent" WHERE action = $1 ORDER BY "createdAt" DESC LIMIT 1`,
        [action],
      )
    ).rows[0];

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [{ provide: CLOCK, useValue: new FixedClock(DEMO_NOW) }],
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
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('lets the holder of a plan task write, replace and clear its response', async () => {
    const initiative = await call(HASSAN, 'get', `/initiatives/${dig004}`);
    const added = await call(
      HASSAN,
      'post',
      `/milestones/${initiative.body.milestones[0].id}/tasks`,
      { title: 'Collect vendor quotes', assigneeId: people[NKECHI] },
    );
    expect(added.status).toBe(201);
    const task = added.body.milestones[0].tasks.find(
      (t: { title: string }) => t.title === 'Collect vendor quotes',
    );
    expect(task).toMatchObject({ response: null, canRespond: true });

    const first = await call(NKECHI, 'put', `/tasks/${task.id}/response`, {
      response: '  Two of three quotes are in.  ',
    });
    expect(first.status).toBe(200);
    const written = first.body.milestones[0].tasks.find(
      (t: { id: string }) => t.id === task.id,
    );
    expect(written.response).toMatchObject({
      text: 'Two of three quotes are in.',
      by: { name: 'Nkechi Ibe' },
    });

    const second = await call(NKECHI, 'put', `/tasks/${task.id}/response`, {
      response: 'All three quotes are in.',
    });
    expect(second.status).toBe(200);
    expect(await lastAudit('TASK_RESPONSE_WRITTEN')).toMatchObject({
      before: { response: 'Two of three quotes are in.' },
      after: { response: 'All three quotes are in.' },
    });

    expect(
      (
        await call(COO, 'put', `/tasks/${task.id}/response`, {
          response: 'Not mine to say',
        })
      ).status,
    ).toBeGreaterThanOrEqual(403);
    expect(
      (
        await call(NKECHI, 'put', `/tasks/${task.id}/response`, {
          response: 'x'.repeat(2001),
        })
      ).status,
    ).toBe(400);

    const cleared = await call(HASSAN, 'put', `/tasks/${task.id}/response`, {
      response: '',
    });
    expect(
      cleared.body.milestones[0].tasks.find(
        (t: { id: string }) => t.id === task.id,
      ).response,
    ).toBeNull();
  });

  it('lets those running an initiative write its response', async () => {
    const written = await call(
      HASSAN,
      'put',
      `/initiatives/${dig004}/response`,
      { response: 'Vendor shortlist agreed; contract next week.' },
    );
    expect(written.status).toBe(200);
    expect(written.body.can.respond).toBe(true);
    expect(written.body.response).toMatchObject({
      text: 'Vendor shortlist agreed; contract next week.',
      by: { name: 'Hassan Danjuma' },
    });
    expect(
      (
        await call(COO, 'put', `/initiatives/${dig004}/response`, {
          response: 'No',
        })
      ).status,
    ).toBeGreaterThanOrEqual(403);
  });

  it('lets the holder of a project task or action item respond, shown in My work', async () => {
    const departments = await call(AMARA, 'get', '/departments');
    const finance = departments.body.find(
      (d: { name: string }) => d.name === 'Finance',
    );
    const project = await call(AMARA, 'post', '/projects', {
      name: 'Response probe project',
      ownerId: people[AMARA],
    });
    const withPart = await call(
      AMARA,
      'post',
      `/projects/${project.body.id}/workstreams`,
      { departmentId: finance.id },
    );
    const added = await call(
      AMARA,
      'post',
      `/projects/${project.body.id}/tasks`,
      {
        workstreamId: withPart.body.workstreams[0].id,
        title: 'Book the hall',
        assigneeId: people[HASSAN],
      },
    );
    expect(added.status).toBe(201);
    const taskId = added.body.workstreams[0].tasks[0].id;
    const answered = await call(
      HASSAN,
      'put',
      `/project-tasks/${taskId}/response`,
      { response: 'Hall booked, deposit paid.' },
    );
    expect(answered.status).toBe(200);
    expect(answered.body.workstreams[0].tasks[0].response).toMatchObject({
      text: 'Hall booked, deposit paid.',
    });
    expect(
      (
        await call(COO, 'put', `/project-tasks/${taskId}/response`, {
          response: 'No',
        })
      ).status,
    ).toBeGreaterThanOrEqual(403);

    const meeting = await call(AMARA, 'post', '/meetings', {
      title: 'Response probe meeting',
      meetingDate: '2026-10-12',
    });
    const action = await call(
      AMARA,
      'post',
      `/meetings/${meeting.body.id}/actions`,
      { title: 'Send the minutes', assigneeId: people[HASSAN] },
    );
    const actionId = action.body.actionItems[0].id;
    const replied = await call(
      HASSAN,
      'put',
      `/meeting-actions/${actionId}/response`,
      { response: 'Drafted; with the chair to check.' },
    );
    expect(replied.status).toBe(200);
    expect(replied.body.actionItems[0].response).toMatchObject({
      text: 'Drafted; with the chair to check.',
      by: { name: 'Hassan Danjuma' },
    });
    expect(
      (
        await call(COO, 'put', `/meeting-actions/${actionId}/response`, {
          response: 'No',
        })
      ).status,
    ).toBeGreaterThanOrEqual(403);

    const work = await call(HASSAN, 'get', '/me/work');
    expect(
      work.body.projectTasks.find((t: { id: string }) => t.id === taskId)
        .response.text,
    ).toBe('Hall booked, deposit paid.');
    expect(
      work.body.meetingActions.find((a: { id: string }) => a.id === actionId)
        .response.text,
    ).toBe('Drafted; with the chair to check.');
  });
});
