import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead'); // Strategy Office: sees, no longer decides
const CEO = emailFor('ceo');
const TUNDE = emailFor('edBusiness'); // ED, Business: the project's approver
const HASSAN = emailFor('headDigital'); // owns the project and asks

/** Resource requests go to the project's approver, or the MD/CEO (ADR-079). */
describe('Project approvers (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const member: Record<string, string> = {};
  let projectId = '';
  let small = '';
  let large = '';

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
  const budget = () => call(AMARA, 'get', `/projects/${projectId}/budget`);
  const resource = async (id: string) =>
    (await budget()).body.resources.find((r: { id: string }) => r.id === id);
  const alertsFor = async (email: string) =>
    (
      await admin.query<{ change: string; title: string }>(
        `SELECT change, title FROM "Alert" WHERE "membershipId" = $1 AND subject = 'PROJECT_RESOURCE' ORDER BY "createdAt"`,
        [member[email]],
      )
    ).rows;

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
      name: 'Kano branch opening',
      ownerId: member[HASSAN],
      approverId: member[TUNDE],
    });
    expect(created.status).toBe(201);
    expect(created.body.approver).toMatchObject({
      membershipId: member[TUNDE],
      name: 'Tunde Bakare',
    });
    projectId = created.body.id;
    expect(
      (
        await call(HASSAN, 'post', `/projects/${projectId}/budget-lines`, {
          category: 'Premises',
          budgeted: 50_000_000,
        })
      ).status,
    ).toBe(201);
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('sends a request within the limit to the approver, who sees the project', async () => {
    const asked = await call(
      HASSAN,
      'post',
      `/projects/${projectId}/resources`,
      { name: 'Signage', type: 'EQUIPMENT', estimatedCost: 4_000_000 },
    );
    expect(asked.status).toBe(201);
    small = asked.body.resources[0].id;
    expect(asked.body.resources[0].decider).toEqual({
      level: 'APPROVER',
      label: 'Tunde Bakare (ED, Business)',
      reason:
        'It costs ₦4m (8% of the project’s budget), within the approver’s limit of 10%',
    });
    expect(await alertsFor(TUNDE)).toEqual([
      { title: 'Signage', change: 'asked for it; it is yours to decide' },
    ]);

    // Not otherwise on the project, the approver still finds it.
    const list = await call(TUNDE, 'get', '/projects');
    expect(list.body.items.map((p: { id: string }) => p.id)).toContain(
      projectId,
    );
    const mine = await call(TUNDE, 'get', `/projects/${projectId}/budget`);
    expect(mine.body.can.decide).toBe(true);

    for (const who of [AMARA, CEO, HASSAN]) {
      const refused = await call(
        who,
        'post',
        `/project-resources/${small}/decision`,
        { decision: 'APPROVED' },
      );
      expect(refused.status).toBe(403);
    }
  });

  it('sends a request above the limit to the MD/CEO, and tells the requester the decision', async () => {
    const asked = await call(
      HASSAN,
      'post',
      `/projects/${projectId}/resources`,
      { name: 'Generator', type: 'EQUIPMENT', estimatedCost: 9_000_000 },
    );
    large = asked.body.resources[1].id;
    expect(asked.body.resources[1].decider).toMatchObject({
      level: 'CEO',
      label: 'MD/CEO',
      reason:
        'It costs ₦9m (18% of the project’s budget), above the approver’s limit of 10%',
    });
    expect(
      (
        await call(TUNDE, 'post', `/project-resources/${large}/decision`, {
          decision: 'APPROVED',
        })
      ).status,
    ).toBe(403);
    const approved = await call(
      CEO,
      'post',
      `/project-resources/${large}/decision`,
      { decision: 'APPROVED' },
    );
    expect(approved.status).toBe(200);
    expect(await alertsFor(HASSAN)).toEqual([
      { title: 'Generator', change: 'approved it' },
    ]);
  });

  it('moves a waiting request when its cost or the budget changes', async () => {
    const cheaper = await call(
      HASSAN,
      'post',
      `/projects/${projectId}/resources`,
      {
        name: 'Furniture',
        type: 'EQUIPMENT',
        estimatedCost: 12_000_000,
      },
    );
    const id = cheaper.body.resources[2].id;
    expect(cheaper.body.resources[2].decider.level).toBe('CEO');
    await call(HASSAN, 'patch', `/project-resources/${id}`, {
      estimatedCost: 3_000_000,
    });
    expect((await resource(id)).decider.level).toBe('APPROVER');
    expect((await alertsFor(TUNDE)).map((a) => a.change).at(-1)).toBe(
      'sent it on; it is yours to decide',
    );

    // A smaller budget makes the same cost a bigger share.
    const line = (await budget()).body.lines[0].id;
    await call(HASSAN, 'patch', `/budget-lines/${line}`, {
      budgeted: 20_000_000,
    });
    expect((await resource(id)).decider.level).toBe('CEO');
    await call(HASSAN, 'patch', `/budget-lines/${line}`, {
      budgeted: 50_000_000,
    });
    expect((await resource(id)).decider.level).toBe('APPROVER');
    const audit = await admin.query(
      `SELECT 1 FROM "AuditEvent" WHERE action = 'RESOURCE_REROUTED' AND "entityId" = $1`,
      [id],
    );
    expect(audit.rowCount).toBe(3);
  });

  it('lets only the Strategy Office pick the approver, and moves waiting requests with it', async () => {
    expect(
      (
        await call(HASSAN, 'patch', `/projects/${projectId}`, {
          approverId: member[HASSAN],
        })
      ).status,
    ).toBe(403);
    // The owner becomes the approver: their own requests go to the MD/CEO.
    const changed = await call(AMARA, 'patch', `/projects/${projectId}`, {
      approverId: member[HASSAN],
    });
    expect(changed.status).toBe(200);
    expect(changed.body.approver.membershipId).toBe(member[HASSAN]);
    expect(await resource(small)).toMatchObject({
      decider: {
        level: 'CEO',
        reason:
          'It costs ₦4m (8% of the project’s budget), within the approver’s limit of 10%. The project’s approver asked for it, so the MD/CEO decides',
      },
    });

    // Back to Tunde, who then leaves: the MD/CEO decides.
    await call(AMARA, 'patch', `/projects/${projectId}`, {
      approverId: member[TUNDE],
    });
    expect((await resource(small)).decider.level).toBe('APPROVER');
    expect(
      (await call(AMARA, 'post', `/admin/members/${member[TUNDE]}/deactivate`))
        .status,
    ).toBe(200);
    expect((await resource(small)).decider).toMatchObject({
      level: 'CEO',
      reason: expect.stringContaining(
        'The project’s approver has left, so the MD/CEO decides',
      ),
    });
    const decided = await call(
      CEO,
      'post',
      `/project-resources/${small}/decision`,
      { decision: 'DECLINED', note: 'Use the old signage.' },
    );
    expect(decided.status).toBe(200);
    expect((await alertsFor(HASSAN)).at(-1)).toEqual({
      title: 'Signage',
      change: 'declined it (Use the old signage.)',
    });
  });
});
