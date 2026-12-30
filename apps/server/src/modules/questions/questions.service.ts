import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type ConversationItem,
  type InitiativeConversation,
  mayIntervene,
  type OversightRules,
  type QuestionLog,
  type QuestionLogQuery,
  type QuestionSubject,
  type ReplyToThreadInput,
  type StartThreadInput,
  type ThreadKind,
  type ThreadList,
  type ThreadStatus,
  type ThreadSubject,
  type ThreadView,
} from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toNumber } from '../../common/data/numbers.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { canSeeInitiative } from '../../domain/access/initiative-visibility.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import { loadActiveRules } from '../delivery/element-rollups.js';
import { toPersonRef } from '../people/person.js';

/** The Comment.entityType each subject is stored under. */
const ENTITY: Record<QuestionSubject, string> = {
  PLAN: 'StrategicPlan',
  ELEMENT: 'StrategyElement',
  KPI: 'Kpi',
  INITIATIVE: 'Initiative',
  TASK: 'Task',
};
const SUBJECT_OF = Object.fromEntries(
  Object.entries(ENTITY).map(([subject, entity]) => [entity, subject]),
) as Record<string, QuestionSubject>;

const ASKED: readonly ThreadKind[] = ['QUESTION', 'INTERVENTION'];

/** A subject as the caller may see it: what to call it, where it is, who is on it. */
interface Subject extends ThreadSubject {
  /** Owner, sponsor and so on: told about new threads and replies. */
  people: (string | null)[];
}

const author = {
  select: {
    id: true,
    jobTitle: true,
    viaGroup: true,
    user: { select: { name: true } },
  },
} as const;

const threadInclude = {
  author,
  resolvedBy: author,
  replies: { include: { author }, orderBy: { createdAt: 'asc' } },
} as const satisfies Prisma.CommentInclude;
type ThreadRow = Prisma.CommentGetPayload<{ include: typeof threadInclude }>;

const subjectNotFound = () =>
  new NotFoundException({
    code: 'SUBJECT_NOT_FOUND',
    message:
      'That plan, strategy element, KPI, initiative or task was not found.',
  });
const threadNotFound = () =>
  new NotFoundException({
    code: 'THREAD_NOT_FOUND',
    message: 'That thread was not found.',
  });

const office = (caller: AuthContext) =>
  caller.roles.includes('STRATEGY_OFFICE') ||
  caller.roles.includes('SYSTEM_ADMIN');

const DAY_MS = 86_400_000;

/**
 * Sees every subject, for the daily sweep: the people it alerts (the MD/CEO
 * and the Strategy Office) see sensitive initiatives too.
 */
const SWEEPER: AuthContext = {
  userId: '',
  organisationId: '',
  membershipId: '',
  roles: ['STRATEGY_OFFICE'],
  sessionId: '',
};

/** When management should answer a question or intervention asked at `at`. */
const answerBy = (kind: ThreadKind, at: Date, rules: OversightRules) =>
  new Date(
    at.getTime() +
      (kind === 'INTERVENTION'
        ? rules.answerInterventionsWithinDays
        : rules.answerQuestionsWithinDays) *
        DAY_MS,
  );

const clip = (text: string, max = 120) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/**
 * Board oversight (slice 56b, ADR-070): comments, questions and
 * interventions on the strategic part: the plan, a strategy element, a KPI,
 * an initiative or one of its tasks.
 * They change nothing on the subject. Stored as comments: the thread is a
 * top-level comment of its kind, replies hang under it, and closing sets
 * resolvedAt.
 */
@Injectable()
export class QuestionsService {
  constructor(
    private readonly db: TenantPrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(
    caller: AuthContext,
    type: QuestionSubject,
    id: string,
  ): Promise<ThreadList> {
    return this.db.transaction((tx) => this.threadsOn(tx, caller, type, id));
  }

  /**
   * An initiative's conversation (slice 59, ADR-082): its submitted monthly
   * updates, each with its review steps and the comments between the owner,
   * the Strategy Office and the sponsor, and the comments, questions and
   * interventions on it, in one stream, oldest first. Who sees it is who
   * sees the initiative; nothing new is shared.
   */
  async conversation(
    caller: AuthContext,
    initiativeId: string,
  ): Promise<InitiativeConversation> {
    return this.db.transaction(async (tx) => {
      const { threads, can } = await this.threadsOn(
        tx,
        caller,
        'INITIATIVE',
        initiativeId,
      );
      const updates = await tx.statusUpdate.findMany({
        where: {
          initiativeId,
          status: { not: 'DRAFT' },
          submittedAt: { not: null },
        },
        include: {
          period: { select: { id: true, name: true } },
          submittedBy: author,
        },
      });
      const comments = await tx.comment.findMany({
        where: {
          entityType: 'StatusUpdate',
          entityId: { in: updates.map((u) => u.id) },
        },
        include: { author },
        orderBy: { createdAt: 'asc' },
      });
      const items: ConversationItem[] = [
        ...updates.map((u): ConversationItem => {
          const steps = (
            [
              ['SUBMITTED', u.submittedAt],
              ['CHECKED', u.endorsedAt],
              ['VERIFIED', u.reviewedAt],
              ['CONFIRMED', u.approvedAt],
            ] as const
          ).flatMap(([step, at]) =>
            at ? [{ step, at: at.toISOString() }] : [],
          );
          return {
            type: 'UPDATE',
            id: u.id,
            at: u.submittedAt!.toISOString(),
            period: u.period,
            author: toPersonRef(u.submittedBy),
            status: u.status,
            claimedProgress: toNumber(u.claimedProgress),
            verifiedProgress:
              u.verifiedProgress === null ? null : toNumber(u.verifiedProgress),
            health: u.healthAtSubmission,
            narrative: u.progressNarrative,
            nextSteps: u.nextSteps,
            needsDecision: u.needsDecision,
            steps,
            comments: comments
              .filter((c) => c.entityId === u.id)
              .map((c) => ({
                id: c.id,
                kind: c.kind,
                body: c.body,
                author: toPersonRef(c.author),
                at: c.createdAt.toISOString(),
              })),
          };
        }),
        ...threads.map((thread): ConversationItem => ({
          type: 'THREAD',
          at: thread.at,
          thread,
        })),
      ].sort((a, b) => a.at.localeCompare(b.at));
      return { items, can };
    });
  }

  /** The threads on one subject, newest first, and what the caller may start. */
  private async threadsOn(
    tx: TenantTransactionClient,
    caller: AuthContext,
    type: QuestionSubject,
    id: string,
  ): Promise<ThreadList> {
    const subject = await this.subject(tx, caller, type, id);
    const rules = await this.rules(tx);
    const rows = await tx.comment.findMany({
      where: {
        entityType: ENTITY[type],
        entityId: id,
        parentId: null,
        kind: { in: ['COMMENT', ...ASKED] },
      },
      include: threadInclude,
      orderBy: { createdAt: 'desc' },
    });
    return {
      threads: rows.map((row) => this.toView(caller, row, subject, rules)),
      can: {
        comment: true,
        question: true,
        intervention: mayIntervene(
          caller.roles,
          caller.groupView,
          rules.groupExecutivesMayIntervene,
        ),
      },
    };
  }

  async start(
    caller: AuthContext,
    input: StartThreadInput,
  ): Promise<ThreadView> {
    const id = uuidv7();
    await this.db.transaction(async (tx) => {
      if (input.kind === 'INTERVENTION') {
        const rules = await this.rules(tx);
        if (
          !mayIntervene(
            caller.roles,
            caller.groupView,
            rules.groupExecutivesMayIntervene,
          )
        ) {
          throw new ForbiddenException({
            code: 'CANNOT_INTERVENE',
            message: rules.groupExecutivesMayIntervene
              ? 'Interventions are raised by the Board and by group executives. Ask a question instead.'
              : 'Interventions are raised by the Board. Ask a question instead.',
          });
        }
      }
      const subject = await this.subject(
        tx,
        caller,
        input.subjectType,
        input.subjectId,
      );
      await tx.comment.create({
        data: {
          id,
          organisationId: TenantContext.require().organisationId,
          entityType: ENTITY[input.subjectType],
          entityId: input.subjectId,
          authorId: caller.membershipId,
          kind: input.kind,
          body: input.body,
        },
      });
      const ceos =
        input.kind === 'INTERVENTION'
          ? await tx.membership.findMany({
              where: { roles: { has: 'CEO' }, status: 'ACTIVE' },
              select: { id: true },
            })
          : [];
      const words =
        input.kind === 'INTERVENTION'
          ? 'raised an intervention'
          : input.kind === 'QUESTION'
            ? 'asked a question'
            : 'commented';
      await this.alert(tx, id, subject, `${words}: “${clip(input.body)}”`, [
        ...subject.people,
        ...ceos.map((m) => m.id),
      ]);
      await recordAudit(tx, {
        action: 'THREAD_STARTED',
        entityType: ENTITY[input.subjectType],
        entityId: input.subjectId,
        after: { thread: id, kind: input.kind, body: input.body },
      });
    });
    return this.get(caller, id);
  }

  async reply(
    caller: AuthContext,
    threadId: string,
    input: ReplyToThreadInput,
  ): Promise<ThreadView> {
    await this.db.transaction(async (tx) => {
      const { row, subject } = await this.thread(tx, caller, threadId);
      if (row.resolvedAt) {
        throw new ConflictException({
          code: 'THREAD_CLOSED',
          message: 'This question was closed. Ask a new one to follow it up.',
        });
      }
      const replyId = uuidv7();
      await tx.comment.create({
        data: {
          id: replyId,
          organisationId: TenantContext.require().organisationId,
          entityType: row.entityType,
          entityId: row.entityId,
          parentId: row.id,
          authorId: caller.membershipId,
          kind: 'COMMENT',
          body: input.body,
        },
      });
      await this.alert(tx, row.id, subject, `replied: “${clip(input.body)}”`, [
        row.authorId,
        ...subject.people,
      ]);
      await recordAudit(tx, {
        action: 'THREAD_REPLIED',
        entityType: row.entityType,
        entityId: row.entityId,
        after: { thread: row.id, reply: replyId, body: input.body },
      });
    });
    return this.get(caller, threadId);
  }

  async close(caller: AuthContext, threadId: string): Promise<ThreadView> {
    await this.db.transaction(async (tx) => {
      const { row } = await this.thread(tx, caller, threadId);
      if (!ASKED.includes(row.kind as ThreadKind)) {
        throw new ConflictException({
          code: 'NOT_A_QUESTION',
          message: 'Only questions and interventions are closed.',
        });
      }
      if (row.authorId !== caller.membershipId && !office(caller)) {
        throw new ForbiddenException({
          code: 'NOT_ASKER',
          message: 'Only whoever asked it, or the Strategy Office, closes it.',
        });
      }
      if (row.resolvedAt) return;
      await tx.comment.update({
        where: { id: row.id },
        data: {
          resolvedAt: this.clock.now(),
          resolvedById: caller.membershipId,
        },
      });
      await recordAudit(tx, {
        action: 'THREAD_CLOSED',
        entityType: row.entityType,
        entityId: row.entityId,
        after: {
          thread: row.id,
          onBehalf: row.authorId !== caller.membershipId,
        },
      });
    });
    return this.get(caller, threadId);
  }

  /** Every question and intervention on something the caller can see. */
  async log(
    caller: AuthContext,
    query: QuestionLogQuery,
  ): Promise<QuestionLog> {
    return this.db.transaction(async (tx) => {
      const rows = await tx.comment.findMany({
        where: {
          parentId: null,
          kind: { in: [...ASKED] },
          entityType: { in: Object.values(ENTITY) },
        },
        include: threadInclude,
        orderBy: { createdAt: 'desc' },
      });
      const subjects = await this.subjects(tx, caller, rows);
      const rules = await this.rules(tx);
      const views = rows.flatMap((row) => {
        const subject = subjects.get(`${row.entityType}:${row.entityId}`);
        return subject ? [this.toView(caller, row, subject, rules)] : [];
      });
      const count = (status: ThreadStatus) =>
        views.filter((v) => v.status === status).length;
      return {
        items:
          query.status === 'ALL'
            ? views
            : views.filter((v) => v.status === query.status),
        counts: {
          OPEN: count('OPEN'),
          ANSWERED: count('ANSWERED'),
          CLOSED: count('CLOSED'),
          interventions: views.filter(
            (v) => v.kind === 'INTERVENTION' && v.status !== 'CLOSED',
          ).length,
          overdue: views.filter((v) => v.overdue).length,
        },
        answerWithinDays: {
          question: rules.answerQuestionsWithinDays,
          intervention: rules.answerInterventionsWithinDays,
        },
      };
    });
  }

  /**
   * The daily sweep (slice 56e): every question and intervention still
   * waiting for an answer past its answer time goes to the MD/CEO and the
   * Strategy Office, and back to the people on the subject, once. Runs in
   * the organisation's tenant context; returns how many were escalated.
   */
  async escalateOverdue(): Promise<number> {
    return this.db.transaction(async (tx) => {
      const rules = await this.rules(tx);
      const now = this.clock.now();
      const shortest = Math.min(
        rules.answerQuestionsWithinDays,
        rules.answerInterventionsWithinDays,
      );
      const rows = await tx.comment.findMany({
        where: {
          parentId: null,
          kind: { in: [...ASKED] },
          entityType: { in: Object.values(ENTITY) },
          resolvedAt: null,
          escalatedAt: null,
          createdAt: { lte: new Date(now.getTime() - shortest * DAY_MS) },
        },
        include: threadInclude,
      });
      const late = rows.filter(
        (row) =>
          !row.replies.some((r) => r.authorId !== row.authorId) &&
          answerBy(row.kind as ThreadKind, row.createdAt, rules) <= now,
      );
      if (late.length === 0) return 0;
      const subjects = await this.subjects(tx, SWEEPER, late);
      const leaders = await tx.membership.findMany({
        where: {
          status: 'ACTIVE',
          roles: { hasSome: ['CEO', 'STRATEGY_OFFICE'] },
        },
        select: { id: true },
      });
      let escalated = 0;
      for (const row of late) {
        const subject = subjects.get(`${row.entityType}:${row.entityId}`);
        if (!subject) continue;
        // Only from "not escalated", so two sweeps tell people once.
        const { count } = await tx.comment.updateMany({
          where: { id: row.id, escalatedAt: null },
          data: { escalatedAt: now },
        });
        if (count === 0) continue;
        const days = Math.floor(
          (now.getTime() - row.createdAt.getTime()) / DAY_MS,
        );
        const what =
          row.kind === 'INTERVENTION' ? 'An intervention' : 'A question';
        await this.alert(
          tx,
          row.id,
          subject,
          `${what} has waited ${days} days for an answer: “${clip(row.body)}”`,
          [...subject.people, ...leaders.map((m) => m.id)].filter(
            (id) => id !== row.authorId,
          ),
        );
        await recordAudit(tx, {
          action: 'THREAD_ESCALATED',
          entityType: row.entityType,
          entityId: row.entityId,
          after: { thread: row.id, days },
        });
        escalated++;
      }
      return escalated;
    });
  }

  // ---------------------------------------------------------------------------

  private async rules(tx: TenantTransactionClient): Promise<OversightRules> {
    return (await loadActiveRules(tx)).config.oversight;
  }

  private async get(
    caller: AuthContext,
    threadId: string,
  ): Promise<ThreadView> {
    return this.db.transaction(async (tx) => {
      const { row, subject } = await this.thread(tx, caller, threadId);
      return this.toView(caller, row, subject, await this.rules(tx));
    });
  }

  /** A thread, if the caller can see what it is about. */
  private async thread(
    tx: TenantTransactionClient,
    caller: AuthContext,
    threadId: string,
  ): Promise<{ row: ThreadRow; subject: Subject }> {
    const row = await tx.comment.findUnique({
      where: { id: threadId },
      include: threadInclude,
    });
    const type = row ? SUBJECT_OF[row.entityType] : undefined;
    if (!row || !type || row.parentId) throw threadNotFound();
    try {
      return {
        row,
        subject: await this.subject(tx, caller, type, row.entityId),
      };
    } catch (error) {
      if (error instanceof NotFoundException) throw threadNotFound();
      throw error;
    }
  }

  /** One subject, or 404 when it is not there or hidden from the caller. */
  private async subject(
    tx: TenantTransactionClient,
    caller: AuthContext,
    type: QuestionSubject,
    id: string,
  ): Promise<Subject> {
    const found = await this.load(tx, caller, type, [id]);
    const subject = found.get(id);
    if (!subject) throw subjectNotFound();
    return subject;
  }

  /** The subjects of many threads at once, keyed "entityType:id". */
  private async subjects(
    tx: TenantTransactionClient,
    caller: AuthContext,
    rows: ThreadRow[],
  ): Promise<Map<string, Subject>> {
    const result = new Map<string, Subject>();
    for (const type of Object.keys(ENTITY) as QuestionSubject[]) {
      const ids = rows
        .filter((r) => r.entityType === ENTITY[type])
        .map((r) => r.entityId);
      if (ids.length === 0) continue;
      const found = await this.load(tx, caller, type, ids);
      for (const [id, subject] of found) {
        result.set(`${ENTITY[type]}:${id}`, subject);
      }
    }
    return result;
  }

  private async load(
    tx: TenantTransactionClient,
    caller: AuthContext,
    type: QuestionSubject,
    ids: string[],
  ): Promise<Map<string, Subject>> {
    const unique = [...new Set(ids)];
    const result = new Map<string, Subject>();
    if (type === 'PLAN') {
      const plans = await tx.strategicPlan.findMany({
        where: { id: { in: unique } },
        select: { id: true, name: true },
      });
      const strategyOffice = await tx.membership.findMany({
        where: { roles: { has: 'STRATEGY_OFFICE' }, status: 'ACTIVE' },
        select: { id: true },
      });
      for (const plan of plans) {
        result.set(plan.id, {
          type,
          id: plan.id,
          label: plan.name,
          link: '/plan?tab=questions',
          people: strategyOffice.map((m) => m.id),
        });
      }
    } else if (type === 'ELEMENT') {
      const elements = await tx.strategyElement.findMany({
        where: { id: { in: unique } },
        select: {
          id: true,
          code: true,
          title: true,
          ownerId: true,
          sponsorId: true,
          level: { select: { label: true } },
        },
      });
      for (const e of elements) {
        result.set(e.id, {
          type,
          id: e.id,
          label: `${e.level.label} ${e.code} · ${e.title}`,
          link: `/strategy?element=${e.id}`,
          people: [e.ownerId, e.sponsorId],
        });
      }
    } else if (type === 'KPI') {
      const kpis = await tx.kpi.findMany({
        where: { id: { in: unique } },
        select: {
          id: true,
          code: true,
          name: true,
          ownerId: true,
          element: { select: { id: true, ownerId: true } },
        },
      });
      for (const k of kpis) {
        result.set(k.id, {
          type,
          id: k.id,
          label: `KPI ${k.code} · ${k.name}`,
          link: `/strategy?element=${k.element.id}`,
          people: [k.ownerId, k.element.ownerId],
        });
      }
    } else if (type === 'TASK') {
      const tasks = await tx.task.findMany({
        where: { id: { in: unique } },
        select: {
          id: true,
          title: true,
          assigneeId: true,
          milestone: {
            select: {
              initiative: {
                select: {
                  id: true,
                  code: true,
                  isSensitive: true,
                  ownerId: true,
                  sponsorId: true,
                  benefitsOwnerId: true,
                },
              },
            },
          },
        },
      });
      for (const t of tasks) {
        const initiative = t.milestone.initiative;
        if (!canSeeInitiative(caller, initiative)) continue;
        result.set(t.id, {
          type,
          id: t.id,
          label: `${initiative.code} · Task · ${t.title}`,
          link: `/initiatives/${initiative.id}?tab=milestones`,
          people: [t.assigneeId, initiative.ownerId],
        });
      }
    } else {
      const initiatives = await tx.initiative.findMany({
        where: { id: { in: unique } },
        select: {
          id: true,
          code: true,
          title: true,
          isSensitive: true,
          ownerId: true,
          sponsorId: true,
          benefitsOwnerId: true,
        },
      });
      for (const i of initiatives) {
        if (!canSeeInitiative(caller, i)) continue;
        result.set(i.id, {
          type,
          id: i.id,
          label: `${i.code} · ${i.title}`,
          link: `/initiatives/${i.id}?tab=conversation`,
          people: [i.ownerId, i.sponsorId],
        });
      }
    }
    return result;
  }

  /**
   * Tells the people on the subject (and anyone in `people`), except the
   * actor, in their alerts. Only active members of this company hear: people
   * looking in from the group follow it on the Board questions page.
   */
  private async alert(
    tx: TenantTransactionClient,
    threadId: string,
    subject: Subject,
    change: string,
    people: (string | null)[],
  ): Promise<void> {
    const context = TenantContext.require();
    const actor = context.membershipId ?? null;
    const wanted = [
      ...new Set(people.filter((id): id is string => !!id && id !== actor)),
    ];
    if (wanted.length === 0) return;
    const active = await tx.membership.findMany({
      where: { id: { in: wanted }, status: 'ACTIVE' },
      select: { id: true },
    });
    if (active.length === 0) return;
    await tx.alert.createMany({
      data: active.map(({ id }) => ({
        id: uuidv7(),
        organisationId: context.organisationId,
        membershipId: id,
        actorId: actor,
        subject: 'QUESTION',
        subjectId: threadId,
        title: subject.label,
        context: null,
        change,
        link: subject.link,
      })),
    });
  }

  private toView(
    caller: AuthContext,
    row: ThreadRow,
    subject: Subject,
    rules: OversightRules,
  ): ThreadView {
    const kind = row.kind as ThreadKind;
    const asked = ASKED.includes(kind);
    const status: ThreadStatus | null = !asked
      ? null
      : row.resolvedAt
        ? 'CLOSED'
        : row.replies.some((r) => r.authorId !== row.authorId)
          ? 'ANSWERED'
          : 'OPEN';
    const { people: _people, ...ref } = subject;
    const due = asked ? answerBy(kind, row.createdAt, rules) : null;
    return {
      id: row.id,
      kind,
      status,
      subject: ref,
      body: row.body,
      author: toPersonRef(row.author),
      fromGroup: row.author.viaGroup,
      at: row.createdAt.toISOString(),
      replies: row.replies.map((r) => ({
        id: r.id,
        body: r.body,
        author: toPersonRef(r.author),
        fromGroup: r.author.viaGroup,
        at: r.createdAt.toISOString(),
      })),
      closedAt: row.resolvedAt?.toISOString() ?? null,
      closedBy: toPersonRef(row.resolvedBy),
      answerBy: due?.toISOString() ?? null,
      overdue: status === 'OPEN' && due !== null && due <= this.clock.now(),
      can: {
        reply: !row.resolvedAt,
        close:
          asked &&
          !row.resolvedAt &&
          (row.authorId === caller.membershipId || office(caller)),
      },
    };
  }
}
