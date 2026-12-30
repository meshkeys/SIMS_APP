import type { NestExpressApplication } from '@nestjs/platform-express';
import type pg from 'pg';
import request from 'supertest';
import { emailFor } from '../../prisma/seed/demo/people.js';
import { captureMatters } from '../../src/modules/questions/matters-arising.js';
import { QuestionsService } from '../../src/modules/questions/questions.service.js';
import {
  TenantContext,
  TenantPrismaService,
} from '../../src/infrastructure/database/index.js';
import { createAdminPool } from '../setup/admin-db.js';
import { createTestApp } from '../setup/create-app.js';
import { loadDemo, signInAs } from '../setup/demo.js';

const CHAIR = emailFor('boardChair'); // the Board
const CEO = emailFor('ceo');
const HASSAN = emailFor('headDigital'); // owner of DIG-004
const ED_BUSINESS = emailFor('edBusiness'); // sponsor of DIG-004
const ANALYST = emailFor('strategyAnalyst'); // Strategy Office

describe('Board oversight (e2e)', () => {
  let app: NestExpressApplication;
  let admin: pg.Pool;
  let token: ReturnType<typeof signInAs>;
  const ids: Record<string, string> = {};
  let sensitive = '';
  let element = '';
  let plan = '';
  let kpi = { id: '', elementId: '' };
  let task = '';
  let sensitiveTask = '';
  let organisationId = '';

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
  const threads = (as: string, type: string, id: string) =>
    call(as, 'get', `/threads?subjectType=${type}&subjectId=${id}`);
  const start = (
    as: string,
    subjectType: string,
    subjectId: string,
    kind: string,
    body: string,
  ) => call(as, 'post', '/threads', { subjectType, subjectId, kind, body });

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
    element = (
      await admin.query(
        `SELECT e.id FROM "StrategyElement" e
         JOIN "FrameworkLevel" l ON l.id = e."levelId"
         WHERE l.depth = 2 ORDER BY e.code LIMIT 1`,
      )
    ).rows[0].id;
    plan = (await admin.query(`SELECT id FROM "StrategicPlan" LIMIT 1`)).rows[0]
      .id;
    kpi = (
      await admin.query(
        `SELECT id, "elementId" FROM "Kpi" ORDER BY code LIMIT 1`,
      )
    ).rows[0];
    const taskOf = async (sensitiveOnly: boolean) =>
      (
        await admin.query(
          `SELECT t.id FROM "Task" t
           JOIN "Milestone" m ON m.id = t."milestoneId"
           JOIN "Initiative" i ON i.id = m."initiativeId"
           WHERE i."isSensitive" = $1 AND t."assigneeId" IS NOT NULL
           ORDER BY t."createdAt" LIMIT 1`,
          [sensitiveOnly],
        )
      ).rows[0]?.id as string | undefined;
    task = (await taskOf(false))!;
    sensitiveTask = (await taskOf(true)) ?? '';
    organisationId = (
      await admin.query(`SELECT "organisationId" FROM "StrategicPlan" LIMIT 1`)
    ).rows[0].organisationId;
  });

  afterAll(async () => {
    await app.close();
    await admin.end();
  });

  describe('a question from the Board', () => {
    let thread = '';

    it('is asked on an initiative, and its people hear', async () => {
      const list = await threads(CHAIR, 'INITIATIVE', ids['DIG-004']!);
      expect(list.status).toBe(200);
      expect(list.body.can).toEqual({
        comment: true,
        question: true,
        intervention: true,
      });

      const asked = await start(
        CHAIR,
        'INITIATIVE',
        ids['DIG-004']!,
        'QUESTION',
        'What is holding back the platform launch, and when will it be ready?',
      );
      expect(asked.status).toBe(201);
      expect(asked.body).toMatchObject({
        kind: 'QUESTION',
        status: 'OPEN',
        fromGroup: false,
        subject: {
          type: 'INITIATIVE',
          link: `/initiatives/${ids['DIG-004']}?tab=conversation`,
        },
        can: { reply: true, close: true },
      });
      thread = asked.body.id;

      for (const who of [HASSAN, ED_BUSINESS]) {
        const alerts = await call(who, 'get', '/alerts');
        expect(
          alerts.body.items.some(
            (a: { subject: string; link: string }) =>
              a.subject === 'QUESTION' &&
              a.link === `/initiatives/${ids['DIG-004']}?tab=conversation`,
          ),
        ).toBe(true);
      }
    });

    it('is answered by management', async () => {
      const answered = await call(
        HASSAN,
        'post',
        `/threads/${thread}/replies`,
        {
          body: 'Vendor integration slipped two weeks; launch is now set for December.',
        },
      );
      expect(answered.status).toBe(200);
      expect(answered.body).toMatchObject({
        status: 'ANSWERED',
        replies: [{ fromGroup: false }],
        can: { reply: true, close: false },
      });

      const log = await call(CHAIR, 'get', '/questions?status=ANSWERED');
      expect(log.status).toBe(200);
      expect(log.body.items.map((t: { id: string }) => t.id)).toContain(thread);
      expect(log.body.counts.ANSWERED).toBeGreaterThan(0);
    });

    it('is closed by whoever asked it, and then takes no more replies', async () => {
      const notMine = await call(HASSAN, 'post', `/threads/${thread}/close`);
      expect(notMine.status).toBe(403);
      expect(notMine.body.code).toBe('NOT_ASKER');

      const closed = await call(CHAIR, 'post', `/threads/${thread}/close`);
      expect(closed.status).toBe(200);
      expect(closed.body).toMatchObject({
        status: 'CLOSED',
        closedBy: { name: expect.any(String) },
        can: { reply: false, close: false },
      });

      const late = await call(HASSAN, 'post', `/threads/${thread}/replies`, {
        body: 'One more thing.',
      });
      expect(late.status).toBe(409);
      expect(late.body.code).toBe('THREAD_CLOSED');
    });
  });

  describe('interventions', () => {
    it('are raised by the Board and reach the MD/CEO', async () => {
      const raised = await start(
        CHAIR,
        'ELEMENT',
        element,
        'INTERVENTION',
        'This objective has been behind for two quarters. Management should present a recovery plan.',
      );
      expect(raised.status).toBe(201);
      expect(raised.body.subject.link).toBe(`/strategy?element=${element}`);

      const alerts = await call(CEO, 'get', '/alerts');
      expect(
        alerts.body.items.some(
          (a: { subject: string; link: string; change: string }) =>
            a.subject === 'QUESTION' &&
            a.link === `/strategy?element=${element}` &&
            a.change.startsWith('raised an intervention'),
        ),
      ).toBe(true);

      const log = await call(CEO, 'get', '/questions');
      expect(log.body.counts.interventions).toBeGreaterThan(0);
    });

    it('are not for management, who ask questions instead', async () => {
      for (const who of [HASSAN, CEO]) {
        const list = await threads(who, 'INITIATIVE', ids['DIG-004']!);
        expect(list.body.can.intervention).toBe(false);
        const refused = await start(
          who,
          'INITIATIVE',
          ids['DIG-004']!,
          'INTERVENTION',
          'Please intervene.',
        );
        expect(refused.status).toBe(403);
        expect(refused.body.code).toBe('CANNOT_INTERVENE');
      }
    });
  });

  describe('comments', () => {
    it('can be left on the plan by anyone who sees it, and are not closed', async () => {
      const said = await start(
        ANALYST,
        'PLAN',
        plan,
        'COMMENT',
        'The 2027 refresh should revisit the customer pillar.',
      );
      expect(said.status).toBe(201);
      expect(said.body).toMatchObject({
        status: null,
        subject: { link: '/plan?tab=questions' },
      });

      const close = await call(
        ANALYST,
        'post',
        `/threads/${said.body.id}/close`,
      );
      expect(close.status).toBe(409);
      expect(close.body.code).toBe('NOT_A_QUESTION');
    });
  });

  describe('what the Board sees', () => {
    it('has no threads on projects, which are outside the strategy', async () => {
      const refused = await start(
        CEO,
        'PROJECT',
        plan,
        'QUESTION',
        'Is the branch refit still on budget?',
      );
      expect(refused.status).toBe(400);
    });

    it('leaves out sensitive initiatives and their threads', async () => {
      const asked = await start(
        CEO,
        'INITIATIVE',
        sensitive,
        'QUESTION',
        'Where are we on the confidential acquisition review?',
      );
      expect(asked.status).toBe(201);

      expect((await threads(CHAIR, 'INITIATIVE', sensitive)).status).toBe(404);
      const log = await call(CHAIR, 'get', '/questions?status=ALL');
      expect(log.body.items.map((t: { id: string }) => t.id)).not.toContain(
        asked.body.id,
      );
      const thread = await call(
        CHAIR,
        'post',
        `/threads/${asked.body.id}/replies`,
        {
          body: 'Can the Board see this?',
        },
      );
      expect(thread.status).toBe(404);
    });
  });

  describe('KPIs and tasks', () => {
    it('take questions on a KPI, opened from its objective', async () => {
      const asked = await start(
        CHAIR,
        'KPI',
        kpi.id,
        'QUESTION',
        'Why has this measure not moved since June?',
      );
      expect(asked.status).toBe(201);
      expect(asked.body.subject).toMatchObject({
        type: 'KPI',
        label: expect.stringMatching(/^KPI /),
        link: `/strategy?element=${kpi.elementId}`,
      });
    });

    it('take questions on a task, which its holder hears', async () => {
      const asked = await start(
        CHAIR,
        'TASK',
        task,
        'QUESTION',
        'Is this task blocked by the vendor?',
      );
      expect(asked.status).toBe(201);
      expect(asked.body.subject.label).toMatch(/ · Task · /);
      expect(asked.body.subject.link).toMatch(/\?tab=milestones$/);
      const holder = (
        await admin.query(
          `SELECT u.email FROM "Task" t
           JOIN "Membership" m ON m.id = t."assigneeId"
           JOIN "User" u ON u.id = m."userId" WHERE t.id = $1`,
          [task],
        )
      ).rows[0].email as string;
      const alerts = await call(holder, 'get', '/alerts');
      expect(
        alerts.body.items.some(
          (a: { subject: string; title: string }) =>
            a.subject === 'QUESTION' && a.title === asked.body.subject.label,
        ),
      ).toBe(true);
    });

    it('hide a sensitive initiative’s tasks from the Board', async () => {
      if (!sensitiveTask) return;
      expect((await threads(CHAIR, 'TASK', sensitiveTask)).status).toBe(404);
      expect((await threads(CEO, 'TASK', sensitiveTask)).status).toBe(200);
    });
  });

  describe('matters arising', () => {
    it('are frozen when a cycle locks: open, answered and lately closed questions', async () => {
      const db = app.get(TenantPrismaService);
      const matters = await TenantContext.run({ organisationId }, () =>
        db.transaction((tx) =>
          captureMatters(tx, organisationId, new Date('2000-01-01')),
        ),
      );
      const kinds = new Set(matters.map((m) => m.kind));
      expect(kinds).toEqual(new Set(['QUESTION', 'INTERVENTION']));
      const statuses = new Set(matters.map((m) => m.status));
      expect(statuses.has('CLOSED')).toBe(true);
      expect(statuses.has('OPEN')).toBe(true);
      const closed = matters.find((m) => m.status === 'CLOSED')!;
      expect(closed).toMatchObject({
        askedBy: expect.any(String),
        answer: expect.any(String),
        closedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      });
      expect(matters.find((m) => m.initiativeId === sensitive)).toBeDefined();

      // Questions closed before the period began are not matters arising.
      const later = await TenantContext.run({ organisationId }, () =>
        db.transaction((tx) =>
          captureMatters(tx, organisationId, new Date('2999-01-01')),
        ),
      );
      expect(later.some((m) => m.status === 'CLOSED')).toBe(false);
    });
  });

  describe('answer times (slice 56e)', () => {
    it('mark a question overdue once its answer time passes, and tell the MD/CEO once', async () => {
      const asked = await start(
        CHAIR,
        'PLAN',
        plan,
        'QUESTION',
        'When will the revised capital plan be ready?',
      );
      expect(asked.status).toBe(201);
      expect(asked.body.overdue).toBe(false);
      expect(
        new Date(asked.body.answerBy).getTime() -
          new Date(asked.body.at).getTime(),
      ).toBe(14 * 86_400_000);

      await admin.query(
        `UPDATE "Comment" SET "createdAt" = now() - interval '20 days' WHERE id = $1`,
        [asked.body.id],
      );
      const log = await call(CHAIR, 'get', '/questions');
      expect(log.body.answerWithinDays).toEqual({
        question: 14,
        intervention: 7,
      });
      const item = log.body.items.find(
        (t: { id: string }) => t.id === asked.body.id,
      );
      expect(item).toMatchObject({ status: 'OPEN', overdue: true });
      expect(log.body.counts.overdue).toBeGreaterThanOrEqual(1);

      const questions = app.get(QuestionsService);
      const sweep = () =>
        TenantContext.run({ organisationId }, () =>
          questions.escalateOverdue(),
        );
      expect(await sweep()).toBeGreaterThanOrEqual(1);
      expect(await sweep()).toBe(0);

      const alerts = await call(CEO, 'get', '/alerts');
      const told = alerts.body.items.filter(
        (a: { subject: string; change: string }) =>
          a.subject === 'QUESTION' &&
          a.change.includes('When will the revised capital plan be ready?') &&
          a.change.includes('has waited 20 days'),
      );
      expect(told).toHaveLength(1);
      const own = await call(CHAIR, 'get', '/alerts');
      expect(
        own.body.items.some((a: { change: string }) =>
          a.change.includes('has waited 20 days'),
        ),
      ).toBe(false);
    });

    it('stop counting once management answers', async () => {
      const asked = await start(
        CHAIR,
        'PLAN',
        plan,
        'QUESTION',
        'Is the branch closure list final?',
      );
      await admin.query(
        `UPDATE "Comment" SET "createdAt" = now() - interval '30 days' WHERE id = $1`,
        [asked.body.id],
      );
      await call(ANALYST, 'post', `/threads/${asked.body.id}/replies`, {
        body: 'Final list goes to the Board in January.',
      });
      const log = await call(CHAIR, 'get', '/questions?status=ANSWERED');
      expect(
        log.body.items.find((t: { id: string }) => t.id === asked.body.id),
      ).toMatchObject({ status: 'ANSWERED', overdue: false });
    });
  });
});
