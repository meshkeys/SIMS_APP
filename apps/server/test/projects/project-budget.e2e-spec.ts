import type { NestExpressApplication } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead'); // Strategy Office: sees requests
const CEO = emailFor('ceo'); // decides when the project has no approver
const HASSAN = emailFor('headDigital'); // owns the project, keeps the budget
const FINANCE = emailFor('headFinance'); // leads the Finance workstream
const HR = emailFor('headHR'); // leads the HR workstream
const BOARD = emailFor('boardChair'); // not on it

async function sheetOf(rows: unknown[][], name = 'Budget and resources') {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(name);
  sheet.addRow(['header']);
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** A project's budget and the resources it needs (ADR-048). */
describe('Project budget and resources (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const member: Record<string, string> = {};
  let projectId = '';
  let financeWs = '';
  let hrWs = '';
  let techLine = '';
  let laptops = '';
  let analysts = '';

  const call = async (
    as: string,
    method: 'get' | 'post' | 'patch' | 'delete',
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
      .post(`/api/v1/projects/${projectId}/budget/import${path}`)
      .auth(bearer, { type: 'bearer' })
      .attach('file', file, 'budget.xlsx');
  };

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [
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

    const created = await call(AMARA, 'post', '/projects', {
      name: 'Abuja branch opening',
      ownerId: member[HASSAN],
      startDate: '2027-01-01',
      endDate: '2027-12-31',
    });
    expect(created.status).toBe(201);
    projectId = created.body.id;
    const departments = await call(HASSAN, 'get', '/departments');
    const dept = (name: string) =>
      departments.body.find((d: { name: string }) => d.name === name).id;
    const finance = await call(
      HASSAN,
      'post',
      `/projects/${projectId}/workstreams`,
      { departmentId: dept('Finance'), leadId: member[FINANCE] },
    );
    const hr = await call(
      HASSAN,
      'post',
      `/projects/${projectId}/workstreams`,
      { departmentId: dept('Human Resources'), leadId: member[HR] },
    );
    financeWs = finance.body.workstreams[0].id;
    hrWs = hr.body.workstreams.find(
      (w: { name: string }) => w.name === 'Human Resources',
    ).id;
  });

  afterAll(async () => {
    await app?.close();
    await admin?.end();
  });

  it('lets the owner keep budget lines, and nobody else', async () => {
    const empty = await call(HASSAN, 'get', `/projects/${projectId}/budget`);
    expect(empty.status).toBe(200);
    expect(empty.body).toMatchObject({
      currency: 'NGN',
      totals: { budgeted: 0, spent: 0, remaining: 0 },
      lines: [],
      can: { editBudget: true, request: true, decide: false },
    });

    const refused = await call(
      FINANCE,
      'post',
      `/projects/${projectId}/budget-lines`,
      { category: 'Technology', budgeted: 1000 },
    );
    expect(refused.status).toBe(403);
    expect(
      (await call(BOARD, 'get', `/projects/${projectId}/budget`)).status,
    ).toBe(404);

    const added = await call(
      HASSAN,
      'post',
      `/projects/${projectId}/budget-lines`,
      { category: 'Technology', budgeted: 20_000_000, spent: 2_000_000 },
    );
    expect(added.status).toBe(201);
    techLine = added.body.lines[0].id;
    const twice = await call(
      HASSAN,
      'post',
      `/projects/${projectId}/budget-lines`,
      { category: 'Technology', budgeted: 1 },
    );
    expect(twice.status).toBe(409);
    expect(twice.body.code).toBe('BUDGET_LINE_EXISTS');

    const spent = await call(HASSAN, 'patch', `/budget-lines/${techLine}`, {
      spent: 5_000_000,
    });
    expect(spent.status).toBe(200);
    expect(spent.body.totals).toMatchObject({
      budgeted: 20_000_000,
      spent: 5_000_000,
      remaining: 15_000_000,
    });
  });

  it('lets leads request for their own workstream only', async () => {
    const lead = await call(FINANCE, 'get', `/projects/${projectId}/budget`);
    expect(lead.body.can).toMatchObject({ editBudget: false, request: true });
    expect(lead.body.workstreams).toEqual([{ id: financeWs, name: 'Finance' }]);

    const notTheirs = await call(
      FINANCE,
      'post',
      `/projects/${projectId}/resources`,
      { name: 'Recruiters', type: 'PEOPLE', workstreamId: hrWs },
    );
    expect(notTheirs.status).toBe(403);

    const asked = await call(
      FINANCE,
      'post',
      `/projects/${projectId}/resources`,
      {
        name: 'Laptops',
        type: 'EQUIPMENT',
        quantity: 10,
        estimatedCost: 8_000_000,
        neededBy: '2027-03-01',
        workstreamId: financeWs,
        budgetLineId: techLine,
        justification: 'For the branch tellers.',
      },
    );
    expect(asked.status).toBe(201);
    const [resource] = asked.body.resources;
    laptops = resource.id;
    expect(resource).toMatchObject({
      status: 'REQUESTED',
      late: true,
      requestedBy: { membershipId: member[FINANCE] },
      budgetLine: { id: techLine, category: 'Technology' },
      can: { edit: true, remove: true, decide: false, secure: false },
    });
    expect(asked.body.totals.awaitingDecision).toBe(8_000_000);

    const changed = await call(
      FINANCE,
      'patch',
      `/project-resources/${laptops}`,
      {
        quantity: 12,
        estimatedCost: 9_600_000,
      },
    );
    expect(changed.status).toBe(200);

    const list = await call(HASSAN, 'get', '/projects');
    expect(
      list.body.items.find((p: { id: string }) => p.id === projectId),
    ).toMatchObject({
      finance: { budgeted: 20_000_000, spent: 5_000_000, committed: 0 },
      resourcesWaiting: 1,
    });
  });

  it('sends a request with no project approver to the MD/CEO, then the requester secures it', async () => {
    const office = await call(AMARA, 'get', `/projects/${projectId}/budget`);
    expect(office.body.can.decide).toBe(false);
    expect(office.body.resources[0].decider).toMatchObject({
      level: 'CEO',
      label: 'MD/CEO',
    });
    expect(office.body.resources[0].decider.reason).toContain(
      'above the approver’s limit of 10%',
    );
    const ceo = await call(CEO, 'get', `/projects/${projectId}/budget`);
    expect(ceo.body.can.decide).toBe(true);
    expect(ceo.body.resources[0].can.decide).toBe(true);

    expect(
      (
        await call(HASSAN, 'post', `/project-resources/${laptops}/decision`, {
          decision: 'APPROVED',
        })
      ).status,
    ).toBe(403);
    expect(
      (await call(FINANCE, 'post', `/project-resources/${laptops}/secure`))
        .status,
    ).toBe(409);

    expect(
      (
        await call(AMARA, 'post', `/project-resources/${laptops}/decision`, {
          decision: 'APPROVED',
        })
      ).status,
    ).toBe(403);
    const approved = await call(
      CEO,
      'post',
      `/project-resources/${laptops}/decision`,
      { decision: 'APPROVED', note: 'Within the technology budget.' },
    );
    expect(approved.status).toBe(200);
    expect(approved.body.resources[0]).toMatchObject({
      status: 'APPROVED',
      decidedBy: { membershipId: member[CEO] },
      decisionNote: 'Within the technology budget.',
    });
    expect(approved.body.totals).toMatchObject({
      committed: 9_600_000,
      remaining: 5_400_000,
      awaitingDecision: 0,
    });

    const locked = await call(
      FINANCE,
      'patch',
      `/project-resources/${laptops}`,
      {
        quantity: 20,
      },
    );
    expect(locked.status).toBe(409);
    expect(locked.body.code).toBe('RESOURCE_DECIDED');
    expect(
      (await call(FINANCE, 'delete', `/project-resources/${laptops}`)).status,
    ).toBe(409);

    const secured = await call(
      FINANCE,
      'post',
      `/project-resources/${laptops}/secure`,
    );
    expect(secured.status).toBe(200);
    expect(secured.body.resources[0]).toMatchObject({
      status: 'SECURED',
      late: false,
    });
    expect(secured.body.totals.committed).toBe(0);
  });

  it('uploads budget lines and resources from one sheet, all or nothing', async () => {
    const template = await request(app.getHttpServer())
      .get(`/api/v1/projects/${projectId}/budget/import/template`)
      .auth(await token(HASSAN), { type: 'bearer' })
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
    expect(template.status).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(template.body as ArrayBuffer);
    const sheet = book.getWorksheet('Budget and resources')!;
    expect(sheet.getRow(2).getCell(2).value).toBe('Technology');

    expect((await upload(FINANCE, '/preview', await sheetOf([]))).status).toBe(
      403,
    );
    expect(
      (await upload(HASSAN, '/preview', await sheetOf([], 'Tasks'))).body.code,
    ).toBe('IMPORT_NOT_TEMPLATE');

    const bad = await sheetOf([
      ['Budget', 'Staffing', null, null, null, 'lots'],
      ['Resource', null, 'Desks', 'Furniture'],
    ]);
    const preview = await upload(HASSAN, '/preview', bad);
    expect(preview.status).toBe(200);
    expect(preview.body.errors).toBe(2);
    const refused = await upload(HASSAN, '', bad);
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe('IMPORT_HAS_ERRORS');

    const good = await sheetOf([
      [
        'Resource',
        'Staffing',
        'Branch analysts',
        'People',
        2,
        6_000_000,
        null,
        '2027-06-30',
        'Human Resources',
      ],
      ['Budget', 'Staffing', null, null, null, 30_000_000],
      ['Budget', 'Technology', null, null, null, 99],
      ['Resource', null, 'Laptops', 'Equipment'],
    ]);
    const ok = await upload(HASSAN, '/preview', good);
    expect(ok.body).toMatchObject({
      errors: 0,
      create: { lines: 1, resources: 1 },
      existing: { lines: 1, resources: 1 },
    });
    const applied = await upload(HASSAN, '', good);
    expect(applied.status).toBe(201);
    expect(applied.body.created).toEqual({ lines: 1, resources: 1 });

    const budget = await call(HASSAN, 'get', `/projects/${projectId}/budget`);
    expect(
      budget.body.lines.map((l: { category: string }) => l.category),
    ).toEqual(['Technology', 'Staffing']);
    const analyst = budget.body.resources.find(
      (r: { name: string }) => r.name === 'Branch analysts',
    );
    analysts = analyst.id;
    expect(analyst).toMatchObject({
      status: 'REQUESTED',
      workstream: { id: hrWs },
      budgetLine: { category: 'Staffing' },
    });
    expect(budget.body.totals.budgeted).toBe(50_000_000);
  });

  it('withdraws, removes lines, freezes when closed, and keeps an audit trail', async () => {
    const declined = await call(
      CEO,
      'post',
      `/project-resources/${analysts}/decision`,
      { decision: 'DECLINED', note: 'Hire after opening.' },
    );
    expect(declined.status).toBe(200);
    expect(
      (await call(HASSAN, 'delete', `/project-resources/${analysts}`)).status,
    ).toBe(200);

    const staffing = declined.body.lines.find(
      (l: { category: string }) => l.category === 'Staffing',
    ).id;
    const removed = await call(HASSAN, 'delete', `/budget-lines/${staffing}`);
    expect(removed.status).toBe(200);
    expect(removed.body.lines).toHaveLength(1);

    await call(AMARA, 'patch', `/projects/${projectId}`, {
      status: 'COMPLETED',
    });
    const closed = await call(HASSAN, 'patch', `/budget-lines/${techLine}`, {
      spent: 1,
    });
    expect(closed.status).toBe(409);
    expect(closed.body.code).toBe('PROJECT_CLOSED');

    const audit = await admin.query<{ action: string }>(
      `SELECT action FROM "AuditEvent" WHERE action LIKE 'BUDGET_%' OR action LIKE 'RESOURCE_%' ORDER BY "createdAt"`,
    );
    expect(audit.rows.map((r) => r.action)).toEqual(
      expect.arrayContaining([
        'BUDGET_LINE_ADDED',
        'BUDGET_SPEND_RECORDED',
        'RESOURCE_REQUESTED',
        'RESOURCE_CHANGED',
        'RESOURCE_APPROVED',
        'RESOURCE_SECURED',
        'BUDGET_IMPORTED',
        'RESOURCE_DECLINED',
        'RESOURCE_WITHDRAWN',
        'BUDGET_LINE_REMOVED',
      ]),
    );
  });
});
