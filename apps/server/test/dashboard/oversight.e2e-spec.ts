import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Oversight } from '@sims/contracts';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead'); // Strategy Office: sees everything
const CHAIR = emailFor('boardChair'); // Board: no sensitive initiatives
const HASSAN = emailFor('headDigital'); // head of unit

/** What is missing, overdue or off track (ADR-042). */
describe('Oversight (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;

  const get = async (as: string, query = '') => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      .get(`/api/v1/oversight${query}`)
      .auth(bearer, { type: 'bearer' });
  };
  const check = (body: Oversight, key: string) =>
    body.checks.find((c) => c.key === key)!;

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [
        {
          provide: CLOCK,
          useValue: new FixedClock(new Date('2026-10-16T09:00:00Z')),
        },
      ],
    });
    token = signInAs(app);
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('is for the Strategy Office, MD/CEO and Board only', async () => {
    expect((await get(HASSAN)).status).toBe(403);
    expect((await get(CHAIR)).status).toBe(200);
  });

  it('runs every check over the current plan, totals adding up', async () => {
    const response = await get(AMARA);
    expect(response.status).toBe(200);
    const body = response.body as Oversight;
    expect(body.checks).toHaveLength(16);
    for (const group of ['MISSING', 'OVERDUE', 'OFF_TRACK'] as const) {
      expect(body.counts[group]).toBe(
        body.checks
          .filter((c) => c.group === group)
          .reduce((sum, c) => sum + c.total, 0),
      );
    }
    // The demo plan has delayed work and milestones past their dates.
    const delayed = check(body, 'INITIATIVE_DELAYED');
    expect(delayed.total).toBeGreaterThan(0);
    expect(delayed.items[0]).toMatchObject({
      kind: 'INITIATIVE',
      detail: 'Delayed',
    });
    expect(delayed.items[0]!.responsible?.name).toBeTruthy();
    const overdue = check(body, 'MILESTONE_OVERDUE').items;
    expect(overdue.length).toBeGreaterThan(0);
    const days = overdue.map((m) => Number(m.detail!.split(' ')[0]));
    expect(days).toEqual([...days].sort((a, b) => b - a));
    expect(body.people.length).toBeGreaterThan(0);
  });

  it('sees a task without an owner or date as soon as it exists', async () => {
    const { rows } = await admin.query(
      `SELECT m.id, m."organisationId" FROM "Milestone" m
         JOIN "Initiative" i ON i.id = m."initiativeId"
        WHERE i.code = 'DIG-002' LIMIT 1`,
    );
    await admin.query(
      `INSERT INTO "Task" (id, "organisationId", "milestoneId", title, "updatedAt")
       VALUES (gen_random_uuid(), $1, $2, 'Oversight probe task', now())`,
      [rows[0].organisationId, rows[0].id],
    );
    const body = (await get(AMARA)).body as Oversight;
    for (const key of ['TASK_NO_OWNER', 'TASK_NO_DUE_DATE']) {
      expect(check(body, key).items).toContainEqual(
        expect.objectContaining({
          kind: 'TASK',
          title: 'Oversight probe task',
          code: 'DIG-002',
        }),
      );
    }
  });

  it('never lists sensitive work to the Board', async () => {
    const sensitive = (
      await admin.query(`SELECT id FROM "Initiative" WHERE "isSensitive"`)
    ).rows.map((r) => r.id as string);
    expect(sensitive.length).toBeGreaterThan(0);
    const body = (await get(CHAIR)).body as Oversight;
    const listed = body.checks.flatMap((c) =>
      c.items.map((i) => i.initiativeId),
    );
    expect(listed.filter((id) => id && sensitive.includes(id))).toEqual([]);
  });

  it('narrows to one pillar', async () => {
    const all = (await get(AMARA)).body as Oversight;
    const pillar = all.pillars[0]!;
    const response = await get(AMARA, `?pillarId=${pillar.id}`);
    expect(response.status).toBe(200);
    const body = response.body as Oversight;
    expect(body.scope).toEqual(pillar);
    const pillars = new Set(
      body.checks.flatMap((c) =>
        c.items.filter((i) => i.pillar).map((i) => i.pillar!.code),
      ),
    );
    expect([...pillars]).toEqual([pillar.code]);
    expect(body.counts.OFF_TRACK).toBeLessThanOrEqual(all.counts.OFF_TRACK);

    const unknown = await get(
      AMARA,
      '?pillarId=0192a1b2-c3d4-7e5f-8a9b-000000000999',
    );
    expect(unknown.status).toBe(404);
  });
});
