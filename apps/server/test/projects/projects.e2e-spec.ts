import type { NestExpressApplication } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { MAILER } from '../../src/infrastructure/mail/index.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';
import { FakeMailer } from '../setup/fake-mailer.js';

const AMARA = emailFor('strategyHead'); // Strategy Office: creates projects
const HASSAN = emailFor('headDigital'); // will own the project
const FINANCE = emailFor('headFinance'); // leads the Finance workstream
const HR = emailFor('headHR'); // given a task
const CEO = emailFor('ceo'); // sees every project
const BOARD = emailFor('boardChair'); // not on it: sees nothing
const NGOZI = 'ngozi.project@example.com'; // invited, not joined yet

async function sheetOf(rows: unknown[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Tasks');
  sheet.addRow(['header']);
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** Projects outside the strategic plan (ADR-046). */
describe('Projects (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const mailer = new FakeMailer();
  const member: Record<string, string> = {};
  let projectId = '';
  let financeId = '';
  let taskId = '';
  let ngoziInvitation = '';

  const call = async (
    as: string,
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    body?: object,
  ) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' })
      .send(body);
  };
  const upload = async (as: string, path: string, file: Buffer) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      .post(`/api/v1/projects/${projectId}/import${path}`)
      .auth(bearer, { type: 'bearer' })
      .attach('file', file, 'plan.xlsx');
  };

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [
        { provide: MAILER, useValue: mailer },
        {
          provide: CLOCK,
          useValue: new FixedClock(new Date('2027-03-15T09:00:00Z')),
        },
      ],
    });
    token = signInAs(app);
    const rows = await admin.query<{ email: string; id: string }>(
      `SELECT u.email, m.id FROM "Membership" m JOIN "User" u ON u.id = m."userId"`,
    );
    for (const row of rows.rows) member[row.email] = row.id;
    const invited = await call(AMARA, 'post', '/invitations', {
      email: NGOZI,
      name: 'Ngozi Eze',
      roles: ['TASK_OWNER'],
    });
    expect(invited.status).toBe(201);
    ngoziInvitation = invited.body.id;
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('lets only the Strategy Office create a project and give it to an owner', async () => {
    const refused = await call(HASSAN, 'post', '/projects', {
      name: 'Lagos microfinance launch',
    });
    expect(refused.status).toBe(403);

    const created = await call(AMARA, 'post', '/projects', {
      name: 'Lagos microfinance launch',
      description: 'Stand up the new microfinance business.',
      ownerId: member[HASSAN],
      startDate: '2027-01-01',
      endDate: '2027-12-31',
    });
    expect(created.status).toBe(201);
    projectId = created.body.id;
    expect(created.body).toMatchObject({
      code: 'PRJ-001',
      status: 'PLANNING',
      health: 'UNKNOWN',
      progress: null,
      owner: { membershipId: member[HASSAN] },
      can: { edit: true, assign: true, plan: true, remove: true },
    });
  });

  it('lets the owner add workstreams by department and give tasks', async () => {
    const departments = await call(HASSAN, 'get', '/departments');
    const finance = departments.body.find(
      (d: { name: string }) => d.name === 'Finance',
    );
    expect(finance).toBeDefined();

    const added = await call(
      HASSAN,
      'post',
      `/projects/${projectId}/workstreams`,
      {
        departmentId: finance.id,
        leadId: member[FINANCE],
      },
    );
    expect(added.status).toBe(201);
    const [workstream] = added.body.workstreams;
    financeId = workstream.id;
    expect(workstream).toMatchObject({
      name: 'Finance',
      department: { id: finance.id, name: 'Finance' },
      lead: { membershipId: member[FINANCE] },
    });
    expect(added.body.can).toEqual({
      edit: true,
      assign: false,
      plan: true,
      remove: false,
    });

    const twice = await call(
      HASSAN,
      'post',
      `/projects/${projectId}/workstreams`,
      {
        name: 'finance',
      },
    );
    expect(twice.status).toBe(201); // case differs: a separate team name
    const sameName = await call(
      HASSAN,
      'post',
      `/projects/${projectId}/workstreams`,
      { name: 'Finance' },
    );
    expect(sameName.status).toBe(409);
    expect(sameName.body.code).toBe('WORKSTREAM_EXISTS');
    const spare = twice.body.workstreams.find(
      (w: { name: string }) => w.name === 'finance',
    );
    const removed = await call(HASSAN, 'delete', `/workstreams/${spare.id}`);
    expect(removed.status).toBe(200);
    expect(removed.body.workstreams).toHaveLength(1);

    // The lead manages their workstream's tasks.
    const task = await call(FINANCE, 'post', `/projects/${projectId}/tasks`, {
      workstreamId: financeId,
      title: 'Open the business bank accounts',
      assigneeId: member[HR],
      dueDate: '2027-03-01',
      isMilestone: true,
    });
    expect(task.status).toBe(201);
    taskId = task.body.workstreams[0].tasks[0].id;
    expect(task.body.workstreams[0].tasks[0]).toMatchObject({
      overdue: true,
      isMilestone: true,
      assignee: { membershipId: member[HR] },
    });
    // An overdue key milestone turns the project red.
    expect(task.body.health).toBe('RED');
    expect(task.body.nextMilestone).toEqual({
      title: 'Open the business bank accounts',
      dueDate: '2027-03-01',
    });

    const outsider = await call(HR, 'post', `/projects/${projectId}/tasks`, {
      workstreamId: financeId,
      title: 'Sneaky task',
    });
    expect(outsider.status).toBe(403);
  });

  it('lets the assignee move only their task’s status, and lists it in My work', async () => {
    const work = await call(HR, 'get', '/me/work');
    expect(work.body.projectTasks).toEqual([
      expect.objectContaining({
        id: taskId,
        workstream: 'Finance',
        project: expect.objectContaining({ code: 'PRJ-001' }),
      }),
    ]);
    const owned = await call(HASSAN, 'get', '/me/work');
    expect(owned.body.projects).toEqual([
      expect.objectContaining({ code: 'PRJ-001', dueDate: '2027-12-31' }),
    ]);

    const rename = await call(HR, 'patch', `/project-tasks/${taskId}`, {
      title: 'Renamed',
    });
    expect(rename.status).toBe(403);
    const done = await call(HR, 'patch', `/project-tasks/${taskId}`, {
      status: 'DONE',
    });
    expect(done.status).toBe(200);
    expect(done.body.workstreams[0].tasks[0].completedAt).not.toBeNull();
    expect(done.body.progress).toBe(100);
    expect(done.body.health).toBe('GREEN');
    expect((await call(HR, 'get', '/me/work')).body.projectTasks).toEqual([]);
  });

  it('shows projects only to the people on them, the Strategy Office and the MD', async () => {
    for (const who of [AMARA, CEO, HASSAN, FINANCE, HR]) {
      const list = await call(who, 'get', '/projects');
      expect(list.body.items.map((p: { code: string }) => p.code)).toEqual([
        'PRJ-001',
      ]);
    }
    const board = await call(BOARD, 'get', '/projects');
    expect(board.body).toEqual({ items: [], can: { create: false } });
    const hidden = await call(BOARD, 'get', `/projects/${projectId}`);
    expect(hidden.status).toBe(404);
    expect((await call(AMARA, 'get', '/projects')).body.can.create).toBe(true);
  });

  it('keeps the owner and sponsor for the Strategy Office to change', async () => {
    const owner = await call(HASSAN, 'patch', `/projects/${projectId}`, {
      sponsorId: member[CEO],
    });
    expect(owner.status).toBe(403);
    const status = await call(HASSAN, 'patch', `/projects/${projectId}`, {
      status: 'ACTIVE',
    });
    expect(status.status).toBe(200);
    expect(status.body.status).toBe('ACTIVE');
    const sponsor = await call(AMARA, 'patch', `/projects/${projectId}`, {
      sponsorId: member[CEO],
    });
    expect(sponsor.body.sponsor.membershipId).toBe(member[CEO]);
  });

  it('uploads workstreams and tasks from one sheet, all or nothing', async () => {
    const template = await call(
      HASSAN,
      'get',
      `/projects/${projectId}/import/template`,
    );
    expect(template.status).toBe(200);
    expect(template.headers['content-disposition']).toContain('PRJ-001');

    const bad = await upload(
      HASSAN,
      '/preview',
      await sheetOf([['IT', null, 'Buy laptops', 'nobody@example.com']]),
    );
    expect(bad.status).toBe(200);
    expect(bad.body.errors).toBe(1);
    const refused = await upload(
      HASSAN,
      '',
      await sheetOf([['IT', null, 'Buy laptops', 'nobody@example.com']]),
    );
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('IMPORT_HAS_ERRORS');

    const file = await sheetOf([
      ['Finance', FINANCE],
      ['Finance', null, 'Open the business bank accounts'],
      ['Finance', null, 'Set up payroll', HR, '2027-04-01', '2027-04-30'],
      [
        'Launch team',
        null,
        'Hire branch staff',
        NGOZI,
        null,
        '2027-05-30',
        'yes',
      ],
    ]);
    const preview = await upload(HASSAN, '/preview', file);
    expect(preview.body).toMatchObject({
      errors: 0,
      create: { workstreams: 1, tasks: 2 },
      existing: { workstreams: 1, tasks: 1 },
    });
    expect(await upload(FINANCE, '/preview', file).then((r) => r.status)).toBe(
      403,
    );

    const applied = await upload(HASSAN, '', file);
    expect(applied.status).toBe(201);
    expect(applied.body).toEqual({
      created: { workstreams: 1, tasks: 2 },
      emailed: 1,
    });
    const email = mailer.lastTo(NGOZI)!;
    expect(email.text).toContain(
      'Hire branch staff (PRJ-001 · Lagos microfinance launch)',
    );

    const detail = await call(HASSAN, 'get', `/projects/${projectId}`);
    expect(
      detail.body.workstreams.map((w: { name: string; tasks: unknown[] }) => [
        w.name,
        w.tasks.length,
      ]),
    ).toEqual([
      ['Finance', 2],
      ['Launch team', 1],
    ]);
  });

  it('hands a project task to the invitee when they join', async () => {
    const preview = await request(app.getHttpServer())
      .post('/api/v1/invitations/lookup')
      .send({ token: mailer.tokenSentTo(NGOZI) });
    expect(preview.body.waitingWork).toEqual({
      tasks: 1,
      initiatives: 0,
      projects: 0,
    });
    const accepted = await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .send({
        token: mailer.tokenSentTo(NGOZI),
        name: 'Ngozi Eze',
        password: 'A-strong-passphrase-2027',
      });
    expect(accepted.status).toBe(200);
    const work = await request(app.getHttpServer())
      .get('/api/v1/me/work')
      .auth(accepted.body.accessToken as string, { type: 'bearer' });
    expect(work.body.projectTasks).toEqual([
      expect.objectContaining({
        title: 'Hire branch staff',
        isMilestone: true,
      }),
    ]);
    expect(ngoziInvitation).not.toBe('');
  });

  it('lets the Strategy Office choose who else creates projects, and see theirs', async () => {
    // Heads of unit hold INITIATIVE_OWNER in the demo.
    expect((await call(FINANCE, 'get', '/projects')).body.can.create).toBe(
      false,
    );
    expect((await call(FINANCE, 'get', '/project-settings')).status).toBe(403);
    const before = await call(AMARA, 'get', '/project-settings');
    expect(before.body).toEqual({
      creatorRoles: ['STRATEGY_OFFICE', 'SYSTEM_ADMIN'],
      alwaysAllowed: ['STRATEGY_OFFICE', 'SYSTEM_ADMIN'],
    });

    // Unticking the Strategy Office does nothing: it always may.
    const saved = await call(AMARA, 'put', '/project-settings', {
      creatorRoles: ['INITIATIVE_OWNER'],
    });
    expect(saved.status).toBe(200);
    expect(saved.body.creatorRoles).toEqual([
      'STRATEGY_OFFICE',
      'SYSTEM_ADMIN',
      'INITIATIVE_OWNER',
    ]);

    expect((await call(FINANCE, 'get', '/projects')).body.can.create).toBe(
      true,
    );
    const created = await call(FINANCE, 'post', '/projects', {
      name: 'Finance shared services set-up',
    });
    expect(created.status).toBe(201);
    // They own what they create unless they name an owner.
    expect(created.body.owner.membershipId).toBe(member[FINANCE]);
    expect(created.body.createdBy.membershipId).toBe(member[FINANCE]);

    // The Strategy Office sees it straight away.
    const office = await call(AMARA, 'get', '/projects');
    expect(office.body.items.map((p: { name: string }) => p.name)).toContain(
      'Finance shared services set-up',
    );
    const asOffice = await call(AMARA, 'get', `/projects/${created.body.id}`);
    expect(asOffice.body.createdBy.membershipId).toBe(member[FINANCE]);

    // Someone without a ticked role still cannot.
    const hr = await call(BOARD, 'post', '/projects', {
      name: 'Not mine to start',
    });
    expect(hr.status).toBe(403);

    await call(AMARA, 'put', '/project-settings', { creatorRoles: [] });
    expect((await call(FINANCE, 'get', '/projects')).body.can.create).toBe(
      false,
    );
    await call(AMARA, 'delete', `/projects/${created.body.id}`);
    const audit = await admin.query(
      `SELECT 1 FROM "AuditEvent" WHERE action = 'PROJECT_SETTINGS_CHANGED'`,
    );
    expect(audit.rowCount).toBe(2);
  });

  it('stops planning once completed, and only the Strategy Office deletes', async () => {
    const closed = await call(HASSAN, 'patch', `/projects/${projectId}`, {
      status: 'COMPLETED',
    });
    expect(closed.body.can.plan).toBe(false);
    const late = await call(HASSAN, 'post', `/projects/${projectId}/tasks`, {
      workstreamId: financeId,
      title: 'One more thing',
    });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('PROJECT_CLOSED');

    expect(
      (await call(HASSAN, 'delete', `/projects/${projectId}`)).status,
    ).toBe(403);
    expect((await call(AMARA, 'delete', `/projects/${projectId}`)).status).toBe(
      204,
    );
    const audit = await admin.query<{ action: string }>(
      `SELECT action FROM "AuditEvent" WHERE "entityId" = $1 ORDER BY "createdAt"`,
      [projectId],
    );
    expect(audit.rows.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        'PROJECT_CREATED',
        'PROJECT_STATUS_CHANGED',
        'PROJECT_IMPORTED',
        'PROJECT_DELETED',
      ]),
    );
  });
});
