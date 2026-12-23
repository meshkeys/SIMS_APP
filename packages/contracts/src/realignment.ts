import { z } from 'zod';
import {
  elementRefSchema,
  isoDateTime,
  personRefSchema,
} from './common.js';
import { earlyWarningSchema } from './early-warning.js';
import { Health, InitiativeStatus } from './enums.js';
import type { Role } from './enums.js';

// ---------------------------------------------------------------------------
// Quarterly realignment review (slice 51f, ADR-061): each quarter the
// portfolio in delivery is looked at against what has changed, and every
// initiative gets a priority and a decision: continue, speed up, pause or stop.
// ---------------------------------------------------------------------------

/** Who opens a review, decides and closes it. */
export const REALIGNMENT_DECIDER_ROLES = [
  'STRATEGY_OFFICE',
  'CEO',
] as const satisfies readonly Role[];

/** Who may read reviews: those who oversee the plan. */
export const REALIGNMENT_READER_ROLES = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
  'CEO',
  'BOARD',
] as const satisfies readonly Role[];

export const REALIGNMENT_DECISIONS = [
  'CONTINUE',
  'SPEED_UP',
  'PAUSE',
  'STOP',
] as const;
export type RealignmentDecisionKind = (typeof REALIGNMENT_DECISIONS)[number];

export const REALIGNMENT_DECISION_LABELS: Record<
  RealignmentDecisionKind,
  string
> = {
  CONTINUE: 'Continue',
  SPEED_UP: 'Speed up',
  PAUSE: 'Pause',
  STOP: 'Stop',
};

/** Highest first: 1 is the top priority. */
export const PRIORITY_MIN = 1;
export const PRIORITY_MAX = 5;

const HEALTH_VALUES = Object.values(Health) as [Health, ...Health[]];
const STATUS_VALUES = Object.values(InitiativeStatus) as [
  InitiativeStatus,
  ...InitiativeStatus[],
];

/** What the review looks at for one initiative, live while open, as at closing after. */
export const realignmentSignalsSchema = z.object({
  health: z.enum(HEALTH_VALUES),
  verifiedProgress: z.number(),
  plannedProgress: z.number(),
  earlyWarnings: z.array(earlyWarningSchema),
  /** Assumptions broken now, as sentences ("Naira per US dollar at 1,650 ₦ per $: needs at or below 1,600 ₦ per $"). */
  brokenAssumptions: z.array(z.string()),
});
export type RealignmentSignals = z.infer<typeof realignmentSignalsSchema>;

export const realignmentDecisionViewSchema = z.object({
  priority: z.int(),
  decision: z.enum(REALIGNMENT_DECISIONS),
  reason: z.string().nullable(),
  decidedBy: personRefSchema.nullable(),
  decidedAt: isoDateTime,
});

export const realignmentRowSchema = z.object({
  initiative: z.object({
    id: z.uuid(),
    code: z.string(),
    title: z.string(),
    /** Now while open; as at closing once closed. */
    status: z.enum(STATUS_VALUES),
    /** Its priority before this review's decision. */
    priority: z.int(),
    pillar: elementRefSchema.nullable(),
    owner: personRefSchema.nullable(),
  }),
  signals: realignmentSignalsSchema,
  /** The status it moved to when the review closed (null: unchanged or still open). */
  statusAfter: z.enum(STATUS_VALUES).nullable(),
  decision: realignmentDecisionViewSchema.nullable(),
});
export type RealignmentRow = z.infer<typeof realignmentRowSchema>;

export const realignmentCountsSchema = z.object({
  initiatives: z.int(),
  decided: z.int(),
  CONTINUE: z.int(),
  SPEED_UP: z.int(),
  PAUSE: z.int(),
  STOP: z.int(),
});

export const realignmentReviewSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: z.enum(['OPEN', 'CLOSED']),
  plan: z.object({ id: z.uuid(), name: z.string() }),
  openedBy: personRefSchema.nullable(),
  openedAt: isoDateTime,
  closedBy: personRefSchema.nullable(),
  closedAt: isoDateTime.nullable(),
  /** What the review concluded, in the words of whoever closed it. */
  summary: z.string().nullable(),
  counts: realignmentCountsSchema,
  /** Initiatives in delivery, those needing attention first. */
  rows: z.array(realignmentRowSchema),
  /** Objectives with nothing in delivery (while open). */
  gaps: z.array(
    elementRefSchema.extend({ pillar: elementRefSchema.nullable() }),
  ),
  can: z.object({ decide: z.boolean(), close: z.boolean(), remove: z.boolean() }),
});
export type RealignmentReview = z.infer<typeof realignmentReviewSchema>;

export const realignmentReviewListSchema = z.object({
  reviews: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      status: z.enum(['OPEN', 'CLOSED']),
      openedAt: isoDateTime,
      closedAt: isoDateTime.nullable(),
      counts: realignmentCountsSchema,
    }),
  ),
  /** The name a new review gets unless another is given, e.g. "Q1 2027 review". */
  suggestedTitle: z.string(),
  can: z.object({ open: z.boolean() }),
});
export type RealignmentReviewList = z.infer<typeof realignmentReviewListSchema>;

export const openRealignmentReviewSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Give the review a name')
    .max(120, 'Keep the name to 120 characters')
    .optional(),
});
export type OpenRealignmentReviewInput = z.infer<
  typeof openRealignmentReviewSchema
>;

export const decideRealignmentSchema = z
  .object({
    priority: z
      .int('Choose a priority')
      .min(PRIORITY_MIN, `Choose a priority from ${PRIORITY_MIN} to ${PRIORITY_MAX}`)
      .max(PRIORITY_MAX, `Choose a priority from ${PRIORITY_MIN} to ${PRIORITY_MAX}`),
    decision: z.enum(REALIGNMENT_DECISIONS, 'Choose continue, speed up, pause or stop'),
    reason: z
      .string()
      .trim()
      .max(2000, 'Keep the reason to 2,000 characters')
      .nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.decision !== 'CONTINUE' && !value.reason)
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'Say why: the owner and sponsor are told',
      });
  });
export type DecideRealignmentInput = z.infer<typeof decideRealignmentSchema>;

export const closeRealignmentReviewSchema = z.object({
  summary: z
    .string()
    .trim()
    .max(4000, 'Keep the summary to 4,000 characters')
    .nullish(),
});
export type CloseRealignmentReviewInput = z.infer<
  typeof closeRealignmentReviewSchema
>;

/** On the initiative: the decision of the latest closed review that included it. */
export const initiativeRealignmentSchema = z.object({
  reviewId: z.uuid(),
  reviewTitle: z.string(),
  priority: z.int(),
  decision: z.enum(REALIGNMENT_DECISIONS),
  reason: z.string().nullable(),
  decidedAt: isoDateTime,
});
export type InitiativeRealignment = z.infer<typeof initiativeRealignmentSchema>;
