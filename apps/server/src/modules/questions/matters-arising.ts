import { toIsoDate } from '../../common/data/numbers.js';
import type { SnapshotMatter } from '../../domain/reports/snapshot-data.js';
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * The board questions a locked cycle freezes for its packs, as "matters
 * arising" (slice 56b2, ADR-070): every question and intervention still
 * open or answered, and those closed since the period began. Each keeps the
 * initiative it sits under, so a pack for the Board can leave out sensitive
 * ones. Runs in the caller's transaction, one query at a time.
 */
export async function captureMatters(
  tx: Prisma.TransactionClient,
  organisationId: string,
  since: Date,
): Promise<SnapshotMatter[]> {
  const rows = await tx.comment.findMany({
    where: {
      organisationId,
      parentId: null,
      kind: { in: ['QUESTION', 'INTERVENTION'] },
      OR: [{ resolvedAt: null }, { resolvedAt: { gte: since } }],
    },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      kind: true,
      entityType: true,
      entityId: true,
      body: true,
      authorId: true,
      createdAt: true,
      resolvedAt: true,
      author: { select: { user: { select: { name: true } } } },
      replies: {
        orderBy: { createdAt: 'asc' },
        select: {
          authorId: true,
          body: true,
          author: { select: { user: { select: { name: true } } } },
        },
      },
    },
  });
  if (rows.length === 0) return [];

  const ids = (type: string) =>
    rows.filter((r) => r.entityType === type).map((r) => r.entityId);
  const subjects = new Map<
    string,
    { label: string; initiativeId: string | null }
  >();
  const plans = await tx.strategicPlan.findMany({
    where: { id: { in: ids('StrategicPlan') } },
    select: { id: true, name: true },
  });
  for (const p of plans) {
    subjects.set(p.id, { label: `Plan · ${p.name}`, initiativeId: null });
  }
  const elements = await tx.strategyElement.findMany({
    where: { id: { in: ids('StrategyElement') } },
    select: {
      id: true,
      code: true,
      title: true,
      level: { select: { label: true } },
    },
  });
  for (const e of elements) {
    subjects.set(e.id, {
      label: `${e.level.label} ${e.code} · ${e.title}`,
      initiativeId: null,
    });
  }
  const kpis = await tx.kpi.findMany({
    where: { id: { in: ids('Kpi') } },
    select: { id: true, code: true, name: true },
  });
  for (const k of kpis) {
    subjects.set(k.id, {
      label: `KPI ${k.code} · ${k.name}`,
      initiativeId: null,
    });
  }
  const initiatives = await tx.initiative.findMany({
    where: { id: { in: ids('Initiative') } },
    select: { id: true, code: true, title: true },
  });
  for (const i of initiatives) {
    subjects.set(i.id, { label: `${i.code} · ${i.title}`, initiativeId: i.id });
  }
  const tasks = await tx.task.findMany({
    where: { id: { in: ids('Task') } },
    select: {
      id: true,
      title: true,
      milestone: {
        select: { initiative: { select: { id: true, code: true } } },
      },
    },
  });
  for (const t of tasks) {
    const initiative = t.milestone.initiative;
    subjects.set(t.id, {
      label: `${initiative.code} · Task · ${t.title}`,
      initiativeId: initiative.id,
    });
  }

  return rows.flatMap((row) => {
    const subject = subjects.get(row.entityId);
    if (!subject) return [];
    const answers = row.replies.filter((r) => r.authorId !== row.authorId);
    const answer = answers.at(-1) ?? null;
    return [
      {
        kind: row.kind as SnapshotMatter['kind'],
        status: row.resolvedAt ? 'CLOSED' : answer ? 'ANSWERED' : 'OPEN',
        subject: subject.label,
        initiativeId: subject.initiativeId,
        askedBy: row.author.user.name,
        askedOn: toIsoDate(row.createdAt)!,
        question: row.body,
        answer: answer?.body ?? null,
        answeredBy: answer?.author.user.name ?? null,
        closedOn: toIsoDate(row.resolvedAt),
      },
    ];
  });
}
