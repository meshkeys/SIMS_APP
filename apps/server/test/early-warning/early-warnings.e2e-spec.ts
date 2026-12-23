import type { NestExpressApplication } from '@nestjs/platform-express';
import type { InitiativeDetail, Oversight } from '@sims/contracts';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { CLOCK, FixedClock } from '../../src/common/clock/clock.js';
import { TenantContext } from '../../src/infrastructure/database/index.js';
import { OversightService } from '../../src/modules/dashboard/oversight.service.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const AMARA = emailFor('strategyHead'); // Strategy Office
const HEAD_INFRA = emailFor('headInfra'); // owns DIG-003

/** Early warning of slipping work (slice 51e, ADR-060). */
describe('Early warnings (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const ids = new Map<string, string>();
  let organisationId: string;

  const get = async (as: string, path: string) => {
    const bearer = await token(as);
    return request(app.getHttpServer())
      .get(`/api/v1${path}`)
      .auth(bearer, { type: 'bearer' });
  };
  const detail = async (code: string) =>
    (await get(AMARA, `/initiatives/${ids.get(code)}`)).body as InitiativeDetail;
  const alertRun = () =>
    TenantContext.run({ organisationId }, () =>
      app.get(OversightService).alertEarlyWarnings(),
    );
  const alertsAbout = async (code: string) =>
    (
      await admin.query(
        `SELECT m."id", a.change FROM "Alert" a JOIN "Membership" m ON m.id = a."membershipId"
         WHERE a."subjectId" = $1 ORDER BY a."createdAt"`,
        [ids.get(code)],
      )
    ).rows as { id: string; change: string }[];

  beforeAll(async () => {
    admin = createAdminPool();
    await loadDemo(admin);
    app = await createTestApp({
      overrides: [
        { provide: CLOCK, useValue: new FixedClock(new Date('2026-10-16T09:00:00Z')) },
      ],
    });
    token = signInAs(app);
    const rows = await admin.query(`SELECT id, code, "organisationId" FROM "Initiative"`);
    for (const r of rows.rows) ids.set(r.code, r.id);
    organisationId = rows.rows[0].organisationId;
    // DIG-003 (green, 3.14 pp behind today) was 7 pp ahead a month ago.
    await admin.query(`DELETE FROM "ProgressSnapshot" WHERE "initiativeId" = $1`, [ids.get('DIG-003')]);
    await admin.query(
      `INSERT INTO "ProgressSnapshot" (id, "organisationId", "initiativeId", "asOf", "plannedProgress", "verifiedProgress", health)
       VALUES (gen_random_uuid(), $1, $2, '2026-09-16', 45, 52, 'GREEN')`,
      [organisationId, ids.get('DIG-003')],
    );
    await admin.query(`DELETE FROM "Alert"`);
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  it('warns on the initiative when the gap behind plan is heading for red', async () => {
    const dig003 = await detail('DIG-003');
    expect(dig003.health.effective).toBe('GREEN');
    expect(dig003.earlyWarnings[0]).toEqual({
      kind: 'HEADING_FOR_RED',
      detail:
        'Falling further behind plan by about 10.1 pp a month: at this pace it turns Red around 21 Nov 2026',
      date: '2026-11-21',
    });

    // A milestone the owner forecasts late.
    const dig009 = await detail('DIG-009');
    expect(dig009.earlyWarnings.map((w) => w.kind)).toContain('MILESTONE_SLIPPING');
    expect(dig009.earlyWarnings.find((w) => w.kind === 'MILESTONE_SLIPPING')!.detail).toBe(
      'Milestone “Pilot and testing” is forecast 2 weeks late (due 7 Dec 2026) (and 1 more milestone)',
    );
    // Red work is acted on as red; on-course work has none.
    expect((await detail('CX-004')).earlyWarnings).toEqual([]);
    expect((await detail('OPS-003')).earlyWarnings).toEqual([]);
  });

  it('lists slipping initiatives on Oversight, heading for red first', async () => {
    const body = (await get(AMARA, '/oversight')).body as Oversight;
    const slipping = body.checks.find((c) => c.key === 'INITIATIVE_SLIPPING')!;
    expect(slipping.group).toBe('OFF_TRACK');
    expect(slipping.items[0]).toMatchObject({
      code: 'DIG-003',
      kind: 'INITIATIVE',
      dueDate: '2026-11-21',
      detail: expect.stringMatching(/^Falling further behind plan/),
    });
    expect(slipping.items.map((i) => i.code)).toContain('DIG-009');
    expect(slipping.items.map((i) => i.code)).not.toContain('CX-004');
  });

  it('alerts the owner and sponsor once when a warning first appears', async () => {
    expect(await alertRun()).toBeGreaterThan(0);
    const first = await alertsAbout('DIG-003');
    expect(first.length).toBeGreaterThan(0);
    expect(first[0]!.change).toMatch(/^Early warning: Falling further behind plan/);
    const owner = (
      await admin.query(`SELECT "ownerId", "sponsorId" FROM "Initiative" WHERE code = 'DIG-003'`)
    ).rows[0];
    const byId = (x: string, y: string) => x.localeCompare(y);
    expect(first.map((a) => a.id).sort(byId)).toEqual(
      [owner.ownerId, owner.sponsorId].filter(Boolean).sort(byId),
    );
    const alerted = await admin.query(
      `SELECT "earlyWarningsAlerted" FROM "Initiative" WHERE code = 'DIG-003'`,
    );
    expect(alerted.rows[0].earlyWarningsAlerted).toContain('HEADING_FOR_RED');

    // The next day: nothing new, nothing told.
    expect(await alertRun()).toBe(0);
    expect(await alertsAbout('DIG-003')).toHaveLength(first.length);

    // The owner sees it in their alerts.
    const mine = await get(HEAD_INFRA, '/alerts');
    expect(JSON.stringify(mine.body)).toContain('Early warning: Falling further behind plan');
  });
});
