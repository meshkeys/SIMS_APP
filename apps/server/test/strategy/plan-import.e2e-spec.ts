import type { NestExpressApplication } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { MAILER } from '../../src/infrastructure/mail/index.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';
import { FakeMailer } from '../setup/fake-mailer.js';

const AMARA = emailFor('strategyHead'); // Strategy Office + System Admin
const HASSAN = emailFor('headDigital'); // head of unit, not the Strategy Office
const NGOZI = 'ngozi.import@example.com';

/** Reads a binary response body into a Buffer. */
const binary = (
  res: NodeJS.ReadableStream & { setEncoding(e: string): void },
  done: (error: Error | null, body: Buffer) => void,
) => {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

type Rows = Partial<Record<string, unknown[][]>>;
async function workbookOf(rows: Rows): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  for (const name of ['Pillars', 'Objectives', 'Initiatives', 'Tasks']) {
    const sheet = workbook.addWorksheet(name);
    sheet.addRow(['header']);
    for (const row of rows[name] ?? []) sheet.addRow(row);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** Bulk set-up from a spreadsheet (ADR-041). */
describe('Plan import (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const mailer = new FakeMailer();
  let pillar = { code: '', title: '' };
  let rows: Rows = {};

  const upload = async (as: string, path: string, file: Buffer) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      .post(`/api/v1/plans/current/import${path}`)
      .auth(bearer, { type: 'bearer' })
      .attach('file', file, 'plan.xlsx');
  };

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [{ provide: MAILER, useValue: mailer }],
    });
    token = signInAs(app);
    pillar = (
      await admin.query(
        `SELECT code, title FROM "StrategyElement" WHERE "parentId" IS NULL ORDER BY "sortOrder" LIMIT 1`,
      )
    ).rows[0];
    const bearer = await token(AMARA);
    const invited = await request(app.getHttpServer())
      .post('/api/v1/invitations')
      .auth(bearer, { type: 'bearer' })
      .send({ email: NGOZI, name: 'Ngozi Import', roles: ['TASK_OWNER'] });
    expect(invited.status).toBe(201);
    rows = {
      Pillars: [
        [pillar.title], // already there
        ['Sustainable Finance', 'Green lending and reporting'],
      ],
      Objectives: [
        ['Sustainable Finance', 'Grow green lending', null, AMARA],
        [pillar.code, 'Imported objective under an old pillar'],
      ],
      Initiatives: [
        [
          'Grow green lending',
          'Green SME loans',
          NGOZI,
          new Date(Date.UTC(2027, 0, 1)),
          new Date(Date.UTC(2027, 5, 30)),
          25_000_000,
        ],
        ['Imported objective under an old pillar', 'Imported delivery', HASSAN],
      ],
      Tasks: [
        ['Green SME loans', 'Write the lending policy', NGOZI, '15/02/2027'],
        ['DIG-002', 'Imported task on DIG-002', HASSAN],
      ],
    };
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('gives the Strategy Office a template with the pillars filled in', async () => {
    const bearer = await token(AMARA);
    const response = await request(app.getHttpServer())
      .get('/api/v1/plans/current/import/template')
      .auth(bearer, { type: 'bearer' })
      .buffer(true)
      .parse(binary as never);
    expect(response.status).toBe(200);
    expect(response.headers['content-disposition']).toContain(
      'SIMS bulk set-up template.xlsx',
    );
    const workbook = new ExcelJS.Workbook();
    const bytes = response.body as Buffer;
    await workbook.xlsx.load(
      bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer,
    );
    expect(workbook.worksheets.map((s) => s.name)).toEqual([
      'How to fill',
      'Pillars',
      'Objectives',
      'Initiatives',
      'Tasks',
    ]);
    expect(workbook.getWorksheet('Pillars')!.getCell('A2').value).toBe(
      pillar.title,
    );
    expect(workbook.getWorksheet('Objectives')!.rowCount).toBe(1);
  });

  it('keeps bulk set-up to the Strategy Office and administrators', async () => {
    const response = await upload(HASSAN, '/preview', await workbookOf(rows));
    expect(response.status).toBe(403);
  });

  it('refuses files that are not the template', async () => {
    const notExcel = await upload(AMARA, '/preview', Buffer.from('hello'));
    expect(notExcel.status).toBe(400);
    expect(notExcel.body.code).toBe('IMPORT_UNREADABLE');

    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Budget');
    const other = await upload(
      AMARA,
      '/preview',
      Buffer.from(await workbook.xlsx.writeBuffer()),
    );
    expect(other.status).toBe(400);
    expect(other.body.code).toBe('IMPORT_NOT_TEMPLATE');
  });

  it('previews row by row without changing anything', async () => {
    const before = await admin.query(`SELECT count(*) FROM "StrategyElement"`);
    const response = await upload(AMARA, '/preview', await workbookOf(rows));
    expect(response.status).toBe(200);
    expect(response.body.errors).toBe(0);
    expect(response.body.create).toEqual({
      Pillars: 1,
      Objectives: 2,
      Initiatives: 2,
      Tasks: 2,
    });
    expect(response.body.existing.Pillars).toBe(1);
    const initiatives = response.body.sheets.find(
      (s: { name: string }) => s.name === 'Initiatives',
    ).rows;
    expect(initiatives[0]).toMatchObject({
      row: 2,
      status: 'CREATE',
      owner: 'Ngozi Import (invited)',
    });
    const after = await admin.query(`SELECT count(*) FROM "StrategyElement"`);
    expect(after.rows[0].count).toBe(before.rows[0].count);
  });

  it('adds nothing while any row is wrong', async () => {
    const bad = await workbookOf({
      ...rows,
      Tasks: [...rows.Tasks!, ['No such initiative', 'Lost task']],
    });
    const preview = await upload(AMARA, '/preview', bad);
    expect(preview.body.errors).toBe(1);
    const tasks = preview.body.sheets.find(
      (s: { name: string }) => s.name === 'Tasks',
    ).rows;
    expect(tasks[2].problems[0]).toContain(
      'No initiative called “No such initiative”',
    );

    const applied = await upload(AMARA, '', bad);
    expect(applied.status).toBe(422);
    expect(applied.body.code).toBe('IMPORT_HAS_ERRORS');
    const found = await admin.query(
      `SELECT 1 FROM "StrategyElement" WHERE title = 'Sustainable Finance'`,
    );
    expect(found.rowCount).toBe(0);
  });

  it('adds everything at once, and emails each invitee once', async () => {
    const response = await upload(AMARA, '', await workbookOf(rows));
    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      created: { Pillars: 1, Objectives: 2, Initiatives: 2, Tasks: 2 },
      emailed: 1,
    });

    const green = (
      await admin.query(
        `SELECT e.code, e."sortOrder", o.code AS "objectiveCode", o."ownerId"
           FROM "StrategyElement" e JOIN "StrategyElement" o ON o."parentId" = e.id
          WHERE e.title = 'Sustainable Finance'`,
      )
    ).rows[0];
    expect(green.code).toMatch(/^P\d+$/);
    expect(green.objectiveCode).toBe(`${green.code.replace('P', 'O')}.1`);
    expect(green.ownerId).not.toBeNull();

    const loans = (
      await admin.query(
        `SELECT i.code, i.status, i."ownerId", i."ownerInvitationId", i."reviewedAt",
                i."baselineBudget", m.title AS milestone, t."assigneeInvitationId", t."dueDate"
           FROM "Initiative" i
           JOIN "Milestone" m ON m."initiativeId" = i.id
           JOIN "Task" t ON t."milestoneId" = m.id
          WHERE i.title = 'Green SME loans'`,
      )
    ).rows[0];
    expect(loans).toMatchObject({
      code: 'SUS-001',
      status: 'DRAFT',
      ownerId: null,
      milestone: 'Delivery',
      baselineBudget: '25000000.00',
    });
    expect(loans.ownerInvitationId).toBe(loans.assigneeInvitationId);
    expect(loans.reviewedAt).not.toBeNull();

    // The task on DIG-002 joined its existing first milestone.
    const onDig = await admin.query(
      `SELECT m.title FROM "Task" t JOIN "Milestone" m ON m.id = t."milestoneId"
        WHERE t.title = 'Imported task on DIG-002'`,
    );
    expect(onDig.rows[0].title).not.toBe('Delivery');

    const mail = mailer.lastTo(NGOZI)!;
    expect(mail.subject).toContain('2 pieces of work');
    expect(mail.text).toContain('Initiative: SUS-001 · Green SME loans');
    expect(mail.text).toContain('Task: Write the lending policy (SUS-001');
    expect(mailer.sent.filter((m) => m.to === NGOZI)).toHaveLength(2); // invite + one request

    const audit = await admin.query(
      `SELECT after FROM "AuditEvent" WHERE action = 'PLAN_IMPORTED'`,
    );
    expect(audit.rows[0].after.created.Tasks).toBe(2);
  });

  it('skips what is already there when the same file comes again', async () => {
    const preview = await upload(AMARA, '/preview', await workbookOf(rows));
    expect(preview.body.create).toEqual({
      Pillars: 0,
      Objectives: 0,
      Initiatives: 0,
      Tasks: 0,
    });
    expect(preview.body.existing).toEqual({
      Pillars: 2,
      Objectives: 2,
      Initiatives: 2,
      Tasks: 2,
    });
  });
});
