import { z } from 'zod';
import { isoDateTime, personRefSchema } from './common.js';
import { CommentKind, Health, type Role, UpdateStatus } from './enums.js';

// ---------------------------------------------------------------------------
// Board oversight (slice 56b, ADR-070). Management alone sets a company's
// strategy and work; boards oversee the strategy. Anyone who can see the plan,
// a strategy element or an initiative may comment on it or ask a question, which
// management answers and the asker closes. The Board, and a group executive
// looking in from the group, may also raise an intervention: a concern that
// goes to the MD/CEO too. Nobody changes anything through a thread.
// ---------------------------------------------------------------------------

/**
 * What a thread is about: the strategic part only. Projects and meetings,
 * which management runs outside the strategy, have no threads.
 */
export const QUESTION_SUBJECTS = [
  'PLAN',
  'ELEMENT',
  'KPI',
  'INITIATIVE',
  /** A task under one of an initiative's milestones (slice 56b2). */
  'TASK',
] as const;
export const questionSubjectSchema = z.enum(QUESTION_SUBJECTS);
export type QuestionSubject = z.infer<typeof questionSubjectSchema>;

export const QUESTION_SUBJECT_LABELS: Record<QuestionSubject, string> = {
  PLAN: 'Strategic plan',
  ELEMENT: 'Strategy',
  KPI: 'KPI',
  INITIATIVE: 'Initiative',
  TASK: 'Task',
};

/** A remark, a question that needs an answer, or a call for the MD/CEO's attention. */
export const THREAD_KINDS = ['COMMENT', 'QUESTION', 'INTERVENTION'] as const;
export const threadKindSchema = z.enum(THREAD_KINDS);
export type ThreadKind = z.infer<typeof threadKindSchema>;

export const THREAD_KIND_LABELS: Record<ThreadKind, string> = {
  COMMENT: 'Comment',
  QUESTION: 'Question',
  INTERVENTION: 'Intervention',
};

/**
 * Where a question or intervention stands: nobody else has replied yet, it
 * has a reply, or its asker (or the Strategy Office) closed it.
 */
export const THREAD_STATUSES = ['OPEN', 'ANSWERED', 'CLOSED'] as const;
export const threadStatusSchema = z.enum(THREAD_STATUSES);
export type ThreadStatus = z.infer<typeof threadStatusSchema>;

export const THREAD_STATUS_LABELS: Record<ThreadStatus, string> = {
  OPEN: 'Waiting for an answer',
  ANSWERED: 'Answered',
  CLOSED: 'Closed',
};

/**
 * Who may raise an intervention: the Board (a company's own, or the group
 * board looking in) and, unless the company's rules say otherwise (slice
 * 56e), a group executive looking in from the group. The company's own
 * MD/CEO runs it, so asks questions instead.
 */
export function mayIntervene(
  roles: readonly Role[],
  groupView: boolean | undefined,
  groupExecutivesMayIntervene = true,
): boolean {
  return (
    roles.includes('BOARD') ||
    (groupExecutivesMayIntervene && !!groupView && roles.includes('CEO'))
  );
}

export const threadSubjectSchema = z.object({
  type: questionSubjectSchema,
  id: z.uuid(),
  /** "DIG-004 · Launch Digital Investment Platform", "Objective · Grow deposits". */
  label: z.string(),
  /** App path to open it, e.g. "/initiatives/…". */
  link: z.string(),
});
export type ThreadSubject = z.infer<typeof threadSubjectSchema>;

export const threadReplySchema = z.object({
  id: z.uuid(),
  body: z.string(),
  author: personRefSchema.nullable(),
  /** Written by someone looking in from the group. */
  fromGroup: z.boolean(),
  at: isoDateTime,
});
export type ThreadReply = z.infer<typeof threadReplySchema>;

export const threadViewSchema = z.object({
  id: z.uuid(),
  kind: threadKindSchema,
  /** Null for a comment, which needs no answer. */
  status: threadStatusSchema.nullable(),
  subject: threadSubjectSchema,
  body: z.string(),
  author: personRefSchema.nullable(),
  fromGroup: z.boolean(),
  at: isoDateTime,
  replies: z.array(threadReplySchema),
  closedAt: isoDateTime.nullable(),
  closedBy: personRefSchema.nullable(),
  /**
   * When management should have answered by, under the rules' answer times
   * (slice 56e); null for a comment.
   */
  answerBy: isoDateTime.nullable(),
  /** Still waiting for an answer after `answerBy`: the MD/CEO has been told. */
  overdue: z.boolean(),
  can: z.object({ reply: z.boolean(), close: z.boolean() }),
});
export type ThreadView = z.infer<typeof threadViewSchema>;

/** The threads on one subject, newest first, and what the caller may start. */
export const threadListSchema = z.object({
  threads: z.array(threadViewSchema),
  can: z.object({
    comment: z.boolean(),
    question: z.boolean(),
    intervention: z.boolean(),
  }),
});
export type ThreadList = z.infer<typeof threadListSchema>;

// ---------------------------------------------------------------------------
// An initiative's conversation (slice 59, ADR-082): its monthly updates, with
// the review between the owner, the Strategy Office and the sponsor, and the
// comments, questions and interventions on it, in one stream, oldest first.
// ---------------------------------------------------------------------------

/** A step an update went through, after it was submitted. */
export const UPDATE_STEPS = [
  'SUBMITTED',
  'CHECKED',
  'VERIFIED',
  'CONFIRMED',
] as const;
export const UPDATE_STEP_LABELS: Record<(typeof UPDATE_STEPS)[number], string> =
  {
    SUBMITTED: 'Submitted',
    CHECKED: 'Checked by the line manager',
    VERIFIED: 'Verified by the Strategy Office',
    CONFIRMED: 'Confirmed by the sponsor',
  };

export const conversationUpdateSchema = z.object({
  type: z.literal('UPDATE'),
  id: z.uuid(),
  /** When it was (last) submitted: where it sits in the stream. */
  at: isoDateTime,
  period: z.object({ id: z.uuid(), name: z.string() }),
  author: personRefSchema.nullable(),
  status: z.enum(UpdateStatus),
  claimedProgress: z.number(),
  verifiedProgress: z.number().nullable(),
  health: z.enum(Health),
  narrative: z.string().nullable(),
  nextSteps: z.string().nullable(),
  needsDecision: z.boolean(),
  steps: z.array(z.object({ step: z.enum(UPDATE_STEPS), at: isoDateTime })),
  /** Challenges, responses and comments on the update, oldest first. */
  comments: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(CommentKind),
      body: z.string(),
      author: personRefSchema.nullable(),
      at: isoDateTime,
    }),
  ),
});
export type ConversationUpdate = z.infer<typeof conversationUpdateSchema>;

export const conversationItemSchema = z.discriminatedUnion('type', [
  conversationUpdateSchema,
  z.object({
    type: z.literal('THREAD'),
    at: isoDateTime,
    thread: threadViewSchema,
  }),
]);
export type ConversationItem = z.infer<typeof conversationItemSchema>;

export const initiativeConversationSchema = z.object({
  /** Oldest first. Drafts are left out until they are submitted. */
  items: z.array(conversationItemSchema),
  /** What the caller may start, as on threads. */
  can: threadListSchema.shape.can,
});
export type InitiativeConversation = z.infer<
  typeof initiativeConversationSchema
>;

export const threadListQuerySchema = z.object({
  subjectType: questionSubjectSchema,
  subjectId: z.uuid(),
});
export type ThreadListQuery = z.output<typeof threadListQuerySchema>;

/** Board questions: every question and intervention the caller can see. */
export const questionLogQuerySchema = z.object({
  status: z.enum([...THREAD_STATUSES, 'ALL']).default('OPEN'),
});
export type QuestionLogQuery = z.output<typeof questionLogQuerySchema>;

export const questionLogSchema = z.object({
  items: z.array(threadViewSchema),
  counts: z.object({
    OPEN: z.int().min(0),
    ANSWERED: z.int().min(0),
    CLOSED: z.int().min(0),
    /** Open or answered interventions: the ones still in front of the MD/CEO. */
    interventions: z.int().min(0),
    /** Waiting past their answer time. */
    overdue: z.int().min(0),
  }),
  /** The rules' answer times, in days, to say what is expected. */
  answerWithinDays: z.object({
    question: z.int().min(1),
    intervention: z.int().min(1),
  }),
});
export type QuestionLog = z.infer<typeof questionLogSchema>;

const body = z.string().trim().min(1).max(4000);

export const startThreadSchema = z.object({
  subjectType: questionSubjectSchema,
  subjectId: z.uuid(),
  kind: threadKindSchema,
  body,
});
export type StartThreadInput = z.output<typeof startThreadSchema>;

export const replyToThreadSchema = z.object({ body });
export type ReplyToThreadInput = z.output<typeof replyToThreadSchema>;
