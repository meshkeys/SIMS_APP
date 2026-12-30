import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const CHAIR = emailFor('boardChair'); // the Board
const CEO = emailFor('ceo');
const HASSAN = emailFor('headDigital'); // owner of DIG-004

/** An initiative's conversation: updates and threads in one stream (ADR-082). */
describe('Initiative conversation (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const ids: Record<string, string> = {};
  let sensitive = '';

  const call = async (
    as: string,
    method: 'get' | 'post',
    path: string,
    body?: object,
  ) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' })
      .send(body);
  };
  const conversation = (as: string, id: string) =>
    call(as, 'get', `/initiatives/${id}/conversation`);

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp();
    token = signInAs(app);
    for (const row of (
      await admin.query(`SELECT code, id, "isSensitive" FROM "Initiative"`)
    ).rows) {
      ids[row.code] = row.id;
      if (row.isSensitive && !sensitive) sensitive = row.id;
    }
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('shows the submitted updates with their review, oldest first', async () => {
    const res = await conversation(CHAIR, ids['DIG-004']!);
    expect(res.status).toBe(200);
    const updates = res.body.items.filter(
      (i: { type: string }) => i.type === 'UPDATE',
    );
    const submitted = (
      await admin.query(
        `SELECT id FROM "StatusUpdate"
         WHERE "initiativeId" = $1 AND status <> 'DRAFT' AND "submittedAt" IS NOT NULL`,
        [ids['DIG-004']],
      )
    ).rows;
    expect(updates).toHaveLength(submitted.length);
    expect(updates.map((u: { status: string }) => u.status)).not.toContain(
      'DRAFT',
    );

    const ats = res.body.items.map((i: { at: string }) => i.at);
    expect(ats).toEqual(
      [...ats].sort((a: string, b: string) => a.localeCompare(b)),
    );

    const challenged = updates.find(
      (u: { status: string }) => u.status === 'CHALLENGED',
    );
    expect(challenged).toMatchObject({
      period: { name: expect.any(String) },
      author: { name: expect.any(String) },
      steps: expect.arrayContaining([
        expect.objectContaining({ step: 'SUBMITTED' }),
      ]),
    });
    expect(challenged.comments.map((c: { kind: string }) => c.kind)).toContain(
      'CHALLENGE',
    );
    const approved = updates.find(
      (u: { status: string }) => u.status === 'APPROVED',
    );
    expect(approved.steps.map((s: { step: string }) => s.step)).toContain(
      'CONFIRMED',
    );
  });

  it('adds a Board comment to the end of the stream', async () => {
    const said = await call(CHAIR, 'post', '/threads', {
      subjectType: 'INITIATIVE',
      subjectId: ids['DIG-004'],
      kind: 'COMMENT',
      body: 'Good progress; keep the Board posted on the launch date.',
    });
    expect(said.status).toBe(201);
    expect(said.body.subject.link).toBe(
      `/initiatives/${ids['DIG-004']}?tab=conversation`,
    );

    for (const who of [CHAIR, HASSAN]) {
      const res = await conversation(who, ids['DIG-004']!);
      const last = res.body.items.at(-1);
      expect(last).toMatchObject({
        type: 'THREAD',
        thread: { id: said.body.id, kind: 'COMMENT' },
      });
    }
    const can = (await conversation(CHAIR, ids['DIG-004']!)).body.can;
    expect(can).toEqual({ comment: true, question: true, intervention: true });
  });

  it('is hidden where the initiative is', async () => {
    expect(sensitive).not.toBe('');
    expect((await conversation(CHAIR, sensitive)).status).toBe(404);
    expect((await conversation(CEO, sensitive)).status).toBe(200);
  });
});
