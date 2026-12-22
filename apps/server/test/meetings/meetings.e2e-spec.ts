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

const AMARA = emailFor('strategyHead'); // Strategy Office: sees all projects, not meetings
const HASSAN = emailFor('headDigital'); // owns the project
const FINANCE = emailFor('headFinance'); // calls the party committee
const HR = emailFor('headHR'); // attends
const BOARD = emailFor('boardChair'); // given an action item later
const NGOZI = 'ngozi.meeting@example.com'; // invited to SIMS, not joined yet
const TOBI = 'tobi.meeting@example.com'; // invited too, for the sheet

async function sheetOf(rows: unknown[][], name = 'Meetings') {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(name);
  sheet.addRow(['header']);
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** Meetings anyone calls, seen only by their own people (ADR-049). */
describe('Meetings (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const mailer = new FakeMailer();
  const member: Record<string, string> = {};
  let projectId = '';
  let projectCode = '';
  let committeeId = '';
  let reviewId = '';
  let boardActionId = '';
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
  const upload = async (
    as: string,
    path: string,
    file: Buffer,
    name: string,
  ) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      .post(`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' })
      .attach('file', file, name);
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
    for (const [email, name] of [
      [NGOZI, 'Ngozi Eze'],
      [TOBI, 'Tobi Ade'],
    ]) {
      const invited = await call(AMARA, 'post', '/invitations', {
        email,
        name,
        roles: ['TASK_OWNER'],
      });
      expect(invited.status).toBe(201);
      if (email === NGOZI) ngoziInvitation = invited.body.id;
    }
    const created = await call(AMARA, 'post', '/projects', {
      name: 'Kano branch opening',
      ownerId: member[HASSAN],
    });
    projectId = created.body.id;
    projectCode = created.body.code;
  });

  afterAll(async () => {
    await app?.close();
    await admin?.end();
  });

  it('lets anyone schedule a meeting with the people they pick', async () => {
    const badTimes = await call(FINANCE, 'post', '/meetings', {
      title: 'Year-end party committee',
      meetingDate: '2027-03-20',
      startTime: '11:00',
      endTime: '10:00',
    });
    expect(badTimes.status).toBe(400);
    // A project they cannot see cannot be linked.
    const hidden = await call(FINANCE, 'post', '/meetings', {
      title: 'Year-end party committee',
      meetingDate: '2027-03-20',
      projectId,
    });
    expect(hidden.status).toBe(404);

    const created = await call(FINANCE, 'post', '/meetings', {
      title: 'Year-end party committee',
      meetingDate: '2027-03-20',
      startTime: '16:00',
      endTime: '17:00',
      location: 'Board room',
      agenda: 'Venue, budget and guest list',
      attendeeIds: [member[HR]],
    });
    expect(created.status).toBe(201);
    committeeId = created.body.id;
    expect(created.body).toMatchObject({
      status: 'SCHEDULED',
      chair: { membershipId: member[FINANCE] },
      chairedByMe: true,
      project: null,
      attendees: 1,
      hasMinutes: false,
      can: { edit: true, remove: true },
    });
  });

  it('shows a meeting to its own people, and the Strategy Office reads it', async () => {
    const hr = await call(HR, 'get', `/meetings/${committeeId}`);
    expect(hr.status).toBe(200);
    expect(hr.body).toMatchObject({
      chairedByMe: false,
      partOf: true,
      can: { edit: false, remove: false },
    });
    expect(
      (await call(HR, 'get', '/meetings')).body.items.map(
        (m: { id: string }) => m.id,
      ),
    ).toEqual([committeeId]);
    const work = await call(HR, 'get', '/me/work');
    expect(work.body.meetings).toEqual([
      expect.objectContaining({ id: committeeId, chair: false, project: null }),
    ]);
    expect((await call(BOARD, 'get', `/meetings/${committeeId}`)).status).toBe(
      404,
    );
    // The Strategy Office reads it, without running it or listing it as theirs.
    const office = await call(AMARA, 'get', `/meetings/${committeeId}`);
    expect(office.status).toBe(200);
    expect(office.body).toMatchObject({
      partOf: false,
      can: { edit: false, remove: false },
    });
    expect(
      (
        await call(AMARA, 'patch', `/meetings/${committeeId}`, {
          title: 'Mine now',
        })
      ).status,
    ).toBe(403);
    for (const outsider of [AMARA, BOARD])
      expect((await call(outsider, 'get', '/meetings')).body.items).toEqual([]);
    expect(
      (
        await call(HR, 'patch', `/meetings/${committeeId}`, {
          title: 'Mine now',
        })
      ).status,
    ).toBe(403);
  });

  it('keeps a register of every meeting, confidential ones closed to the Strategy Office', async () => {
    const panel = await call(HR, 'post', '/meetings', {
      title: 'Staff welfare panel',
      meetingDate: '2027-03-18',
      confidential: true,
      attendeeIds: [member[FINANCE]],
    });
    expect(panel.status).toBe(201);
    expect(panel.body.confidential).toBe(true);
    expect(
      (await call(AMARA, 'get', `/meetings/${panel.body.id}`)).status,
    ).toBe(404);
    expect(
      (await call(FINANCE, 'get', `/meetings/${panel.body.id}`)).status,
    ).toBe(200);

    expect((await call(HR, 'get', '/meetings/register')).status).toBe(403);
    const register = await call(AMARA, 'get', '/meetings/register');
    expect(register.status).toBe(200);
    expect(register.body.items).toEqual([
      expect.objectContaining({
        id: committeeId,
        createdBy: expect.objectContaining({ membershipId: member[FINANCE] }),
        confidential: false,
        canOpen: true,
        overdueActions: 0,
      }),
      expect.objectContaining({
        id: panel.body.id,
        title: 'Staff welfare panel',
        confidential: true,
        canOpen: false,
      }),
    ]);
    await call(HR, 'delete', `/meetings/${panel.body.id}`);
  });

  it('links a meeting to a project without opening it to the project’s team', async () => {
    const review = await call(HASSAN, 'post', '/meetings', {
      title: 'Branch launch review',
      meetingDate: '2027-03-22',
      projectId,
      attendeeIds: [member[HR]],
    });
    expect(review.status).toBe(201);
    reviewId = review.body.id;
    expect(review.body.project).toEqual({
      id: projectId,
      code: projectCode,
      name: 'Kano branch opening',
      canOpen: true,
    });
    // HR attends but is not on the project.
    expect(
      (await call(HR, 'get', `/meetings/${reviewId}`)).body.project.canOpen,
    ).toBe(false);
    const forProject = `/meetings?projectId=${projectId}`;
    expect(
      (await call(HASSAN, 'get', forProject)).body.items.map(
        (m: { id: string }) => m.id,
      ),
    ).toEqual([reviewId]);
    expect((await call(AMARA, 'get', forProject)).body.items).toEqual([]);
  });

  it('records minutes, attendance and action items followed up in My work', async () => {
    const held = await call(FINANCE, 'patch', `/meetings/${committeeId}`, {
      minutes: 'Agreed the venue shortlist. Budget to follow.',
    });
    expect(held.status).toBe(200);
    expect(held.body).toMatchObject({ status: 'HELD', hasMinutes: true });

    const attendance = await call(
      FINANCE,
      'put',
      `/meetings/${committeeId}/attendees`,
      { attendees: [{ membershipId: member[HR], attended: true }] },
    );
    expect(attendance.status).toBe(200);
    expect(attendance.body.attendeeList).toEqual([
      expect.objectContaining({ attended: true }),
    ]);

    // Someone not at the meeting can be given an action from it.
    const action = await call(
      FINANCE,
      'post',
      `/meetings/${committeeId}/actions`,
      {
        title: 'Approve the party budget',
        assigneeId: member[BOARD],
        dueDate: '2027-03-10',
      },
    );
    expect(action.status).toBe(201);
    const [item] = action.body.actionItems;
    boardActionId = item.id;
    expect(item).toMatchObject({
      title: 'Approve the party budget',
      assignee: { membershipId: member[BOARD] },
      overdue: true,
      can: { edit: true, status: true },
    });

    // Holding an action lets them see where it came from.
    const board = await call(BOARD, 'get', `/meetings/${committeeId}`);
    expect(board.status).toBe(200);
    expect(board.body.actionItems[0].can).toEqual({
      edit: false,
      status: true,
    });
    const work = await call(BOARD, 'get', '/me/work');
    expect(work.body.meetingActions).toEqual([
      expect.objectContaining({
        id: boardActionId,
        status: 'TODO',
        dueDate: '2027-03-10',
        meeting: {
          id: committeeId,
          title: 'Year-end party committee',
          meetingDate: '2027-03-20',
        },
      }),
    ]);
    expect(
      (
        await call(BOARD, 'patch', `/meeting-actions/${boardActionId}`, {
          title: 'Something else',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(HR, 'patch', `/meeting-actions/${boardActionId}`, {
          status: 'DONE',
        })
      ).status,
    ).toBe(403);
    const done = await call(
      BOARD,
      'patch',
      `/meeting-actions/${boardActionId}`,
      { status: 'DONE' },
    );
    expect(done.status).toBe(200);
    expect(done.body.actionItems[0]).toMatchObject({
      status: 'DONE',
      overdue: false,
    });
    expect(done.body.actionItems[0].completedAt).not.toBeNull();
    expect((await call(BOARD, 'get', '/me/work')).body.meetingActions).toEqual(
      [],
    );

    const invitee = await call(
      FINANCE,
      'post',
      `/meetings/${committeeId}/actions`,
      {
        title: 'Book the caterer',
        assigneeInvitationId: ngoziInvitation,
      },
    );
    expect(invitee.status).toBe(201);
    expect(mailer.lastTo(NGOZI)?.subject).toMatch(
      /given you an action item .*: Book the caterer/,
    );

    const spare = await call(
      FINANCE,
      'post',
      `/meetings/${committeeId}/actions`,
      { title: 'Spare item' },
    );
    const spareId = spare.body.actionItems[2].id;
    const removed = await call(
      FINANCE,
      'delete',
      `/meeting-actions/${spareId}`,
    );
    expect(removed.status).toBe(200);
    expect(removed.body.actions).toEqual({ total: 2, open: 1 });
  });

  it('hands an action item to the invitee when they join', async () => {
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
        jobTitle: 'Events officer',
      });
    expect(accepted.status).toBe(200);
    const bearer = accepted.body.accessToken as string;
    const work = await request(app.getHttpServer())
      .get('/api/v1/me/work')
      .auth(bearer, { type: 'bearer' });
    expect(work.body.meetingActions).toEqual([
      expect.objectContaining({ title: 'Book the caterer' }),
    ]);
    const meeting = await request(app.getHttpServer())
      .get(`/api/v1/meetings/${committeeId}`)
      .auth(bearer, { type: 'bearer' });
    expect(meeting.status).toBe(200);
    // The designation they gave on joining shows beside their name.
    const caterer = meeting.body.actionItems.find(
      (a: { title: string }) => a.title === 'Book the caterer',
    );
    expect(caterer.assignee).toMatchObject({
      name: 'Ngozi Eze',
      jobTitle: 'Events officer',
    });
  });

  it('lets each member set their own designation', async () => {
    const set = await call(HR, 'put', '/me/designation', {
      jobTitle: 'Head, People and Culture',
    });
    expect(set.status).toBe(200);
    expect(set.body).toEqual({ jobTitle: 'Head, People and Culture' });
    const meeting = await call(FINANCE, 'get', `/meetings/${committeeId}`);
    expect(meeting.body.attendeeList[0].person).toMatchObject({
      membershipId: member[HR],
      jobTitle: 'Head, People and Culture',
    });
    expect(
      (await call(HR, 'put', '/me/designation', { jobTitle: '' })).body,
    ).toEqual({ jobTitle: null });
  });

  it('keeps minutes files for the meeting’s people only', async () => {
    const pdf = Buffer.from(
      '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n',
    );
    expect(
      (await upload(HR, `/meetings/${committeeId}/files`, pdf, 'minutes.pdf'))
        .status,
    ).toBe(403);
    const uploaded = await upload(
      FINANCE,
      `/meetings/${committeeId}/files`,
      pdf,
      'minutes.pdf',
    );
    expect(uploaded.status).toBe(201);
    const [file] = uploaded.body.files;
    expect(file).toMatchObject({
      fileName: 'minutes.pdf',
      can: { delete: true },
    });
    const download = (as: string) =>
      token(as).then((bearer) =>
        request(app.getHttpServer())
          .get(`/api/v1/meeting-files/${file.id}/download`)
          .auth(bearer, { type: 'bearer' }),
      );
    expect((await download(HR)).status).toBe(200);
    expect((await download(AMARA)).status).toBe(200);
    expect((await download(HASSAN)).status).toBe(404);
    const removed = await call(FINANCE, 'delete', `/meeting-files/${file.id}`);
    expect(removed.status).toBe(200);
    expect(removed.body.files).toEqual([]);
  });

  it('uploads meetings and action items from one sheet, all or nothing', async () => {
    const template = await request(app.getHttpServer())
      .get('/api/v1/meetings/import/template')
      .auth(await token(BOARD), { type: 'bearer' });
    expect(template.status).toBe(200);

    const bad = await sheetOf([
      ['Launch rehearsal', 'soon'],
      ['Supplier day', '2027-04-02', null, null, null, null, TOBI],
      // Board cannot see the project.
      ['Site visit', '2027-04-03', null, null, null, null, null, projectCode],
    ]);
    const preview = await upload(
      BOARD,
      '/meetings/import/preview',
      bad,
      'm.xlsx',
    );
    expect(preview.status).toBe(200);
    expect(preview.body.errors).toBe(3);
    expect(preview.body.rows[1].problems.join(' ')).toMatch(
      /has not joined yet/,
    );
    expect(preview.body.rows[2].problems.join(' ')).toMatch(
      /no project .* that you can see/,
    );
    expect(
      (await upload(BOARD, '/meetings/import', bad, 'm.xlsx')).status,
    ).toBe(422);

    const good = await sheetOf([
      [
        'Launch rehearsal',
        '2027-04-01',
        '14:00',
        '15:30',
        'Branch',
        FINANCE,
        HR,
        projectCode,
        null,
        null,
        null,
        'Walk through opening day',
      ],
      [
        'Launch rehearsal',
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        'Book the security firm',
        HR,
        '2027-03-28',
      ],
      // A meeting Hassan already runs: only action items may be added.
      [
        'Branch launch review',
        '2027-03-22',
        null,
        null,
        null,
        null,
        null,
        null,
        'Confirm the rent',
        TOBI,
      ],
    ]);
    const ok = await upload(HASSAN, '/meetings/import/preview', good, 'm.xlsx');
    expect(ok.body).toMatchObject({
      errors: 0,
      create: { meetings: 1, actions: 2 },
      existing: { meetings: 0, actions: 0 },
    });
    const sentBefore = mailer.sent.length;
    const applied = await upload(HASSAN, '/meetings/import', good, 'm.xlsx');
    expect(applied.status).toBe(201);
    expect(applied.body).toEqual({
      created: { meetings: 1, actions: 2 },
      emailed: 1,
    });
    expect(mailer.sent.length).toBe(sentBefore + 1);
    expect(mailer.lastTo(TOBI)?.text).toMatch(/Action item: Confirm the rent/);

    const list = await call(HASSAN, 'get', `/meetings?projectId=${projectId}`);
    expect(list.body.items).toEqual([
      expect.objectContaining({
        title: 'Launch rehearsal',
        startTime: '14:00',
        endTime: '15:30',
        chair: expect.objectContaining({ membershipId: member[FINANCE] }),
        chairedByMe: false,
        attendees: 1,
        actions: { total: 1, open: 1 },
      }),
      expect.objectContaining({
        id: reviewId,
        actions: { total: 1, open: 1 },
      }),
    ]);
  });

  it('deletes a meeting with its action items, with an audit trail', async () => {
    expect((await call(HR, 'delete', `/meetings/${committeeId}`)).status).toBe(
      403,
    );
    expect(
      (await call(FINANCE, 'delete', `/meetings/${committeeId}`)).status,
    ).toBe(204);
    expect(
      (await call(FINANCE, 'get', `/meetings/${committeeId}`)).status,
    ).toBe(404);
    expect(
      (
        await call(BOARD, 'patch', `/meeting-actions/${boardActionId}`, {
          status: 'TODO',
        })
      ).status,
    ).toBe(404);

    const audit = await admin.query<{ action: string }>(
      `SELECT action FROM "AuditEvent" WHERE action LIKE 'MEETING%' OR action LIKE 'MEMBER_DESIGNATION%' ORDER BY "createdAt"`,
    );
    expect(audit.rows.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        'MEETING_SCHEDULED',
        'MEETING_HELD',
        'MEETING_ATTENDEES_SET',
        'MEETING_ACTION_ADDED',
        'MEETING_ACTION_STATUS_CHANGED',
        'MEETING_ACTION_REMOVED',
        'MEETING_FILE_UPLOADED',
        'MEETING_FILE_REMOVED',
        'MEETINGS_IMPORTED',
        'MEETING_DELETED',
        'MEMBER_DESIGNATION_CHANGED',
      ]),
    );
  });
});
