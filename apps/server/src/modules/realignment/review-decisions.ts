import {
  REALIGNMENT_DECISIONS,
  type RealignmentDecisionKind,
} from '@sims/contracts';
import { toIsoDate } from '../../common/data/numbers.js';
import type { SnapshotReview } from '../../domain/reports/snapshot-data.js';
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * The quarterly reviews a locked cycle freezes for its packs (slice 51h,
 * ADR-078): every review closed after `since` and up to now, with how many
 * initiatives got each decision, and the decisions that changed something
 * (anything but a plain continue at the same priority). Each change keeps
 * whether its initiative is sensitive, so a Board pack can leave it out.
 * Runs in the caller's transaction, one query at a time.
 */
export async function captureReviews(
  tx: Prisma.TransactionClient,
  organisationId: string,
  since: Date,
  now: Date,
): Promise<SnapshotReview[]> {
  const reviews = await tx.realignmentReview.findMany({
    where: {
      organisationId,
      status: 'CLOSED',
      closedAt: { gt: since, lte: now },
    },
    orderBy: { closedAt: 'asc' },
    select: {
      title: true,
      closedAt: true,
      summary: true,
      closedBy: {
        select: { jobTitle: true, user: { select: { name: true } } },
      },
      decisions: {
        select: {
          decision: true,
          priority: true,
          priorityBefore: true,
          reason: true,
          statusAfter: true,
          initiative: {
            select: { id: true, code: true, title: true, isSensitive: true },
          },
        },
      },
    },
  });
  return reviews.map((review) => {
    const counts = Object.fromEntries(
      REALIGNMENT_DECISIONS.map((k) => [
        k,
        review.decisions.filter((d) => d.decision === k).length,
      ]),
    ) as Record<RealignmentDecisionKind, number>;
    const changes = review.decisions
      .filter(
        (d) =>
          d.decision !== 'CONTINUE' ||
          (d.priorityBefore !== null && d.priorityBefore !== d.priority),
      )
      .map((d) => ({
        initiativeId: d.initiative.id,
        code: d.initiative.code,
        title: d.initiative.title,
        isSensitive: d.initiative.isSensitive,
        decision: d.decision as RealignmentDecisionKind,
        priorityBefore: d.priorityBefore,
        priority: d.priority,
        reason: d.reason,
      }))
      .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
    return {
      title: review.title,
      closedOn: toIsoDate(review.closedAt!),
      closedBy: review.closedBy
        ? (review.closedBy.user.name ?? review.closedBy.jobTitle)
        : null,
      summary: review.summary,
      counts,
      changes,
    };
  });
}
