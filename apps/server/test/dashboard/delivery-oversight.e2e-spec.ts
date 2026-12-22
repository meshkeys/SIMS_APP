import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { MAILER } from '../../src/infrastructure/mail/index.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';
import { FakeMailer } from '../setup/fake-mailer.js';

const AMARA = emailFor('strategyHead'); // Strategy Office: everything
const CEO = emailFor('ceo'); // every project; only their own meetings
const BOARD = emailFor('boardChair'); // oversight, but on no project
const HASSAN = emailFor('headDigital'); // owns the project; not oversight
const FINANCE = emailFor('headFinance'); // leads the Finance part, calls meetings
const HR = emailFor('headHR'); // holds action items

/** Projects and meetings in Oversight, by department (slice 48b). */
describe('Oversight of projects and meetings (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const member: Record<string, string> = {};

  const call = async (
    as: string,
    method: 'get' | 'post' | 'patch',
    path: string,
    body?: object,
  ) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' })
      .send(body);
  };

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [
        { provide: MAILER, useValue: new FakeMailer() },
        {
          provide: CLOCK,
          useValue: new FixedClock(new Date('2026-12-22T09:00:00Z')),
        },
      ],
    });
    token = signInAs(app);
    const rows = await admin.query<{ email: string; id: string }>(
      `SELECT u.email, m.id FROM "Membership" m JOIN "User" u ON u.id = m."userId"`,
    );
    for (const row of rows.rows) member[row.email] = row.id;

    const departments = (await call(AMARA, 'get', '/departments')).body as {
      id: string;
      name: string;
    }[];
    const dept = (name: string) => departments.find((d) => d.name === name)!;
    const project = await call(AMARA, 'post', '/projects', {
      name: 'Lagos microfinance launch',
      ownerId: member[HASSAN],
    });
    const projectId = project.body.id;
    const finance = await call(
      AMARA,
      'post',
      `/projects/${projectId}/workstreams`,
      { departmentId: dept('Finance').id, leadId: member[FINANCE] },
    );
    await call(AMARA, 'post', `/projects/${projectId}/workstreams`, {
      departmentId: dept('Human Resources')?.id ?? departments[0]!.id,
    });
    const task = await call(AMARA, 'post', `/projects/${projectId}/tasks`, {
      workstreamId: finance.body.workstreams.find(
        (w: { name: string }) => w.name === 'Finance',
      ).id,
      title: 'Open the business bank accounts',
      assigneeId: member[FINANCE],
      dueDate: '2026-12-12',
      isMilestone: true,
    });
    expect(task.status).toBe(201);

    const committee = await call(FINANCE, 'post', '/meetings', {
      title: 'Year-end party committee',
      meetingDate: '2026-12-01',
      attendeeIds: [member[HR]],
    });
    await call(FINANCE, 'post', `/meetings/${committee.body.id}/actions`, {
      title: 'Get three venue quotes',
      assigneeId: member[HR],
      dueDate: '2026-12-18',
    });
    const panel = await call(FINANCE, 'post', '/meetings', {
      title: 'Staff welfare panel',
      meetingDate: '2026-12-02',
      confidential: true,
    });
    await call(FINANCE, 'post', `/meetings/${panel.body.id}/actions`, {
      title: 'Private follow-up',
      assigneeId: member[HR],
      dueDate: '2026-12-15',
    });
    await call(FINANCE, 'post', '/meetings', {
      title: 'January planning',
      meetingDate: '2027-01-02',
    });
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('shows the Strategy Office projects worst first, overdue work and departments', async () => {
    const res = await call(AMARA, 'get', '/oversight/delivery');
    expect(res.status).toBe(200);
    const body = res.body;
    expect(body.projects[0]).toMatchObject({
      name: 'Lagos microfinance launch',
      health: 'RED',
      overdueMilestones: 1,
      partsWithoutLead: 1,
      owner: { invited: false },
    });
    expect(body.counts).toMatchObject({
      offTrack: 1,
      overdueProjectWork: 1,
      overdueActions: 1,
    });
    expect(
      body.overdue.items.map((o: { title: string; detail: string }) => [
        o.title,
        o.detail,
      ]),
    ).toEqual([
      ['Open the business bank accounts', '10 days overdue'],
      ['Get three venue quotes', '4 days overdue'],
    ]);
    expect(body.overdue.items[0]).toMatchObject({
      kind: 'PROJECT_MILESTONE',
      department: 'Finance',
      from: { kind: 'PROJECT', label: expect.stringContaining('Lagos') },
    });
    const finance = body.departments.find(
      (d: { name: string }) => d.name === 'Finance',
    );
    expect(finance).toMatchObject({ parts: 1, overdueMilestones: 1 });
    // Confidential work is counted, never listed.
    expect(JSON.stringify(body)).not.toContain('Private follow-up');
    expect(body.meetings).toEqual({
      upcoming: 1,
      withoutMinutes: 2,
      confidentialOverdue: 1,
    });
    expect(body.people.map((p: { name: string }) => p.name)).toHaveLength(2);
  });

  it('gives others what they may see, and refuses those without oversight', async () => {
    const ceo = await call(CEO, 'get', '/oversight/delivery');
    expect(ceo.status).toBe(200);
    expect(ceo.body.projects).toHaveLength(1);
    // Not part of the meetings, and no register: no action items, no summary.
    expect(ceo.body.meetings).toBeNull();
    expect(ceo.body.counts.overdueActions).toBe(0);

    const board = await call(BOARD, 'get', '/oversight/delivery');
    expect(board.status).toBe(200);
    expect(board.body.projects).toEqual([]);

    expect((await call(HASSAN, 'get', '/oversight/delivery')).status).toBe(403);
  });
});
