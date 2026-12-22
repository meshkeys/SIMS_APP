import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { MAILER } from '../../src/infrastructure/mail/index.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';
import { FakeMailer } from '../setup/fake-mailer.js';

const AMARA = emailFor('strategyHead'); // Strategy Office + System Admin
const HASSAN = emailFor('headDigital'); // owns DIG-002
const NGOZI = 'ngozi.eze@example.com';
const TUNDE = 'tunde.bakare@example.com';

/** Work given to people invited who have not joined yet (ADR-040). */
describe('Work for invitees (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const mailer = new FakeMailer();
  const ids: Record<string, string> = {};
  const elements: Record<string, string> = {};
  let milestoneId = '';
  let ngoziInvitation = '';
  let taskId = '';
  let initiativeId = '';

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
  type TaskView = {
    id: string;
    invitee?: { invitationId: string } | null;
  };
  const taskOf = (detail: { milestones: { tasks: TaskView[] }[] }) =>
    detail.milestones.flatMap((m) => m.tasks).find((t) => t.id === taskId);

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [{ provide: MAILER, useValue: mailer }],
    });
    token = signInAs(app);
    for (const row of (await admin.query(`SELECT code, id FROM "Initiative"`))
      .rows)
      ids[row.code] = row.id;
    for (const row of (
      await admin.query(`SELECT code, id FROM "StrategyElement"`)
    ).rows)
      elements[row.code] = row.id;
    const detail = await call(HASSAN, 'get', `/initiatives/${ids['DIG-002']}`);
    milestoneId = detail.body.milestones[0].id;
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('offers people invited, not joined yet, to pickers', async () => {
    const invited = await call(AMARA, 'post', '/invitations', {
      email: NGOZI,
      name: 'Ngozi Eze',
      roles: ['TASK_OWNER'],
      jobTitle: 'Product analyst',
    });
    expect(invited.status).toBe(201);
    expect(invited.body.name).toBe('Ngozi Eze');
    ngoziInvitation = invited.body.id;

    const found = await call(HASSAN, 'get', '/members/invited?q=ngozi');
    expect(found.status).toBe(200);
    expect(found.body).toEqual([
      {
        invitationId: ngoziInvitation,
        name: 'Ngozi Eze',
        email: NGOZI,
        jobTitle: 'Product analyst',
        roles: ['TASK_OWNER'],
      },
    ]);
  });

  it('gives a task to someone invited and emails them the request', async () => {
    const added = await call(
      HASSAN,
      'post',
      `/milestones/${milestoneId}/tasks`,
      {
        title: 'Map the onboarding journey',
        assigneeInvitationId: ngoziInvitation,
        dueDate: '2027-01-29',
      },
    );
    expect(added.status).toBe(201);
    const task = added.body.milestones
      .flatMap((m: { tasks: { title: string }[] }) => m.tasks)
      .find((t: { title: string }) => t.title === 'Map the onboarding journey');
    taskId = task.id;
    expect(task).toMatchObject({
      assignee: null,
      invitee: {
        invitationId: ngoziInvitation,
        name: 'Ngozi Eze',
        email: NGOZI,
        expired: false,
      },
    });

    const email = mailer.lastTo(NGOZI)!;
    expect(email.subject).toBe(
      'Hassan Danjuma has given you a task in Meridian Financial Group: Map the onboarding journey',
    );
    expect(email.text).toContain('Hello Ngozi Eze,');
    expect(email.text).toContain('Task: Map the onboarding journey');
    expect(email.text).toContain('Initiative: DIG-002 · Mobile Banking 2.0');
    expect(email.text).toContain('Due: 29 January 2027');
    expect(email.html).toContain('Join and accept');

    // The emailed link works and says what is waiting.
    const preview = await request(app.getHttpServer())
      .post('/api/v1/invitations/lookup')
      .send({ token: mailer.tokenSentTo(NGOZI) });
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({
      name: 'Ngozi Eze',
      waitingWork: { tasks: 1, initiatives: 0, projects: 0 },
    });
  });

  it('refuses unknown invitations, and a member and an invitee together', async () => {
    const unknown = await call(HASSAN, 'patch', `/tasks/${taskId}`, {
      assigneeInvitationId: '0192a1b2-c3d4-7e5f-8a9b-00000000dead',
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.errors).toEqual([
      expect.objectContaining({ path: 'assigneeInvitationId' }),
    ]);

    const both = await call(
      HASSAN,
      'post',
      `/milestones/${milestoneId}/tasks`,
      {
        title: 'Ambiguous',
        // Refused by the contract before any lookup.
        assigneeId: '0192a1b2-c3d4-7e5f-8a9b-00000000beef',
        assigneeInvitationId: ngoziInvitation,
      },
    );
    expect(both.status).toBe(400);
  });

  it('names someone invited as an initiative owner-to-be', async () => {
    const created = await call(AMARA, 'post', '/initiatives', {
      title: 'Self-service account opening',
      objectives: [
        { elementId: elements['O2.1'], weight: 10, isPrimary: true },
      ],
      ownerInvitationId: ngoziInvitation,
      baselineEnd: '2027-09-30',
    });
    expect(created.status).toBe(201);
    initiativeId = created.body.id;
    expect(created.body).toMatchObject({
      owner: null,
      ownerInvitee: { invitationId: ngoziInvitation, name: 'Ngozi Eze' },
    });
    const email = mailer.lastTo(NGOZI)!;
    expect(email.subject).toContain(
      'Amara Bello has given you an initiative in Meridian Financial Group',
    );
    expect(email.text).toContain('You would be its owner');

    // The register shows the owner-to-be too.
    const register = await call(
      AMARA,
      'get',
      '/initiatives?tab=pipeline&q=Self-service',
    );
    expect(register.body.items[0].ownerInvitee).toMatchObject({
      name: 'Ngozi Eze',
    });
  });

  it('keeps the work with the newest invitation when re-invited', async () => {
    const again = await call(AMARA, 'post', '/invitations', {
      email: NGOZI,
      name: 'Ngozi Eze',
      roles: ['TASK_OWNER', 'INITIATIVE_OWNER'],
    });
    expect(again.status).toBe(201);
    const detail = await call(HASSAN, 'get', `/initiatives/${ids['DIG-002']}`);
    expect(taskOf(detail.body)?.invitee?.invitationId).toBe(again.body.id);
    ngoziInvitation = again.body.id;
  });

  it('hands the work over when they join, and lists it under My work', async () => {
    const accepted = await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .send({
        token: mailer.tokenSentTo(NGOZI),
        name: 'Ngozi Eze',
        password: 'A-strong-passphrase-2027',
      });
    expect(accepted.status).toBe(200);
    const bearer = accepted.body.accessToken as string;

    const work = await request(app.getHttpServer())
      .get('/api/v1/me/work')
      .auth(bearer, { type: 'bearer' });
    expect(work.status).toBe(200);
    expect(work.body.tasks).toEqual([
      expect.objectContaining({
        id: taskId,
        title: 'Map the onboarding journey',
        dueDate: '2027-01-29',
        initiative: expect.objectContaining({ code: 'DIG-002' }),
      }),
    ]);
    expect(work.body.initiatives).toEqual([
      expect.objectContaining({
        id: initiativeId,
        title: 'Self-service account opening',
      }),
    ]);

    const detail = await call(HASSAN, 'get', `/initiatives/${ids['DIG-002']}`);
    expect(taskOf(detail.body)).toMatchObject({
      assignee: { name: 'Ngozi Eze' },
      invitee: null,
    });
    const owned = await call(AMARA, 'get', `/initiatives/${initiativeId}`);
    expect(owned.body).toMatchObject({
      owner: { name: 'Ngozi Eze' },
      ownerInvitee: null,
    });
  });

  it('frees the work when an invitation is revoked', async () => {
    const invited = await call(AMARA, 'post', '/invitations', {
      email: TUNDE,
      roles: ['TASK_OWNER'],
    });
    const added = await call(
      HASSAN,
      'post',
      `/milestones/${milestoneId}/tasks`,
      {
        title: 'Draft the FAQ',
        assigneeInvitationId: invited.body.id,
      },
    );
    const id = added.body.milestones
      .flatMap((m: { tasks: { id: string; title: string }[] }) => m.tasks)
      .find((t: { title: string }) => t.title === 'Draft the FAQ').id;
    // Without a name, the email still greets them.
    expect(mailer.lastTo(TUNDE)!.text).toContain('Hello,');

    const revoked = await call(
      AMARA,
      'delete',
      `/invitations/${invited.body.id}`,
    );
    expect(revoked.status).toBe(204);
    const detail = await call(HASSAN, 'get', `/initiatives/${ids['DIG-002']}`);
    const task = detail.body.milestones
      .flatMap((m: { tasks: { id: string }[] }) => m.tasks)
      .find((t: { id: string }) => t.id === id);
    expect(task).toMatchObject({ assignee: null, invitee: null });
  });
});
