import { z } from 'zod';
import {
  clearableText,
  codeSchema,
  commaList,
  elementRefSchema,
  isoDate,
  isoDateTime,
  pageMeta,
  inviteeRefSchema,
  personRefSchema,
} from './common.js';
import {
  DependencyStatus,
  Health,
  InitiativeStatus,
  MeetingStatus,
  MilestoneStatus,
  ProjectStatus,
  RiskStatus,
  RiskType,
  Severity,
  TaskStatus,
  Trajectory,
} from './enums.js';
import { earlyWarningSchema } from './early-warning.js';
import { initiativeRealignmentSchema } from './realignment.js';
import { latestResponseSchema } from './responses.js';
import { healthCountsSchema } from './strategy.js';

const HEALTH_VALUES = Object.values(Health) as [Health, ...Health[]];

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------

/**
 * Initiatives are not approved before work starts: they go ahead, and the
 * Strategy Office or MD/CEO reviews them. `null` means "to be reviewed".
 */
export const initiativeReviewSchema = z
  .object({ reviewedAt: isoDateTime, reviewedBy: personRefSchema.nullable() })
  .nullable();
export type InitiativeReview = z.infer<typeof initiativeReviewSchema>;

// ---------------------------------------------------------------------------
// Register (read)
// ---------------------------------------------------------------------------

/** Register tabs, matching the screen: Active · Pipeline · Closed · Cancelled. */
export const REGISTER_TABS = {
  active: ['ACTIVE', 'ON_HOLD'],
  pipeline: ['DRAFT', 'PROPOSED', 'APPROVED'],
  closed: ['CLOSED'],
  cancelled: ['CANCELLED'],
} as const satisfies Record<string, readonly InitiativeStatus[]>;
export type RegisterTab = keyof typeof REGISTER_TABS;

export const registerQuerySchema = z.object({
  tab: z.enum(['active', 'pipeline', 'closed', 'cancelled']).default('active'),
  /** One or more effective health values, e.g. `health=RED,AMBER`. */
  health: commaList(HEALTH_VALUES).optional(),
  /** Any strategy element: initiatives whose home element is it or below it. */
  elementId: z.uuid().optional(),
  departmentId: z.uuid().optional(),
  /** `pending`: still to be reviewed; `done`: reviewed. */
  review: z.enum(['pending', 'done']).optional(),
  /** Matches code, title, owner name or owner job title. */
  q: z.string().trim().min(1).max(100).optional(),
  /** health (default: worst first, then due date) · due · -due · code · variance (furthest behind first). */
  sort: z.enum(['health', 'due', '-due', 'code', 'variance']).default('health'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  /** Plan to list; defaults to the current plan. */
  planId: z.uuid().optional(),
});
export type RegisterQuery = z.output<typeof registerQuerySchema>;

/** The register's filters and order, without paging: the export takes everything. */
export const registerExportQuerySchema = registerQuerySchema.omit({
  page: true,
  pageSize: true,
});
export type RegisterExportQuery = z.output<typeof registerExportQuerySchema>;

export const XLSX_MEDIA_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const registerItemSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  title: z.string(),
  status: z.enum(InitiativeStatus),
  /** Null until the Strategy Office or MD/CEO reviews it. */
  review: initiativeReviewSchema,
  priority: z.int().min(1).max(5),
  isSensitive: z.boolean(),
  /** The top-level element of its home objective (e.g. its pillar). */
  pillar: elementRefSchema.nullable(),
  owner: personRefSchema.nullable(),
  /** Owner-to-be, invited and not joined yet (ADR-040). */
  ownerInvitee: inviteeRefSchema.nullable(),
  sponsor: personRefSchema.nullable(),
  department: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  dueDate: isoDate.nullable(),
  forecastEnd: isoDate.nullable(),
  verifiedProgress: z.number(),
  plannedProgress: z.number(),
  /** Verified minus planned, in percentage points (negative = behind). */
  variancePp: z.number(),
  /** What to show: an unexpired override, otherwise the calculated status. */
  health: z.enum(Health),
  calculatedHealth: z.enum(Health),
  overridden: z.boolean(),
  impactScore: z.number().nullable(),
  impactSummary: z.string().nullable(),
  trajectory: z.enum(Trajectory),
  lastUpdateAt: isoDateTime.nullable(),
  /** Set when this period's update is past its deadline. */
  updateOverdue: z
    .object({ periodName: z.string(), detail: z.string() })
    .nullable(),
});
export type RegisterItem = z.infer<typeof registerItemSchema>;

export const registerPageSchema = z.object({
  items: z.array(registerItemSchema),
  ...pageMeta,
  totalPages: z.int().min(1),
  /** Counts for the tabs, under the current filters (health excluded). */
  tabCounts: z.object({
    active: z.int().min(0),
    pipeline: z.int().min(0),
    closed: z.int().min(0),
    cancelled: z.int().min(0),
  }),
  /** Counts for the health chips, within the current tab and filters. */
  healthCounts: healthCountsSchema,
});
export type RegisterPage = z.infer<typeof registerPageSchema>;

// ---------------------------------------------------------------------------
// Initiative detail (read)
// ---------------------------------------------------------------------------

export const HEALTH_RULES = [
  'PROGRESS_VS_PLAN',
  'OPEN_CRITICAL_ISSUE',
  'BLOCKED_DEPENDENCY',
  'OVERDUE_CRITICAL_MILESTONE',
  'MISSED_UPDATE',
  'UPDATE_OVERDUE',
] as const;

/** FLAG: shown to people, but does not change the status. */
export const HEALTH_EFFECTS = [
  'BASE',
  'CAP_AMBER',
  'FORCE_RED',
  'UNKNOWN',
  'FLAG',
] as const;

/** One line of the "Why this status?" panel. */
export const healthReasonSchema = z.object({
  rule: z.enum(HEALTH_RULES),
  effect: z.enum(HEALTH_EFFECTS),
  /** The status this rule points to on its own. */
  result: z.enum(Health),
  /** Plain-language explanation. */
  detail: z.string(),
});
export type HealthReason = z.infer<typeof healthReasonSchema>;

export const milestoneViewSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  weight: z.number(),
  isCritical: z.boolean(),
  status: z.enum(MilestoneStatus),
  baselineStartDate: isoDate.nullable(),
  baselineDate: isoDate,
  forecastDate: isoDate.nullable(),
  actualDate: isoDate.nullable(),
  claimedCompletion: z.number(),
  verifiedCompletion: z.number(),
  /** Percentage points this milestone adds to the initiative's completion. */
  contribution: z.number(),
  /** Days past the baseline date while incomplete; 0 otherwise. */
  overdueDays: z.int().min(0),
  evidenceCount: z.int().min(0),
  tasks: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      status: z.enum(TaskStatus),
      assignee: personRefSchema.nullable(),
      /** Given to someone invited who has not joined yet (ADR-040). */
      invitee: inviteeRefSchema.nullable(),
      /** When the work starts (slice 56g). */
      startDate: isoDate.nullable().default(null),
      dueDate: isoDate.nullable(),
      /** The due date first set, when it has since moved (slice 48c). */
      firstDueDate: isoDate.nullable(),
      dueDateMoves: z.int().min(0),
      completedAt: isoDateTime.nullable(),
      /** The latest response (slice 49a). */
      response: latestResponseSchema.nullable(),
      /** Write the response: its holder, and those working on the initiative. */
      canRespond: z.boolean(),
    }),
  ),
});
export type MilestoneView = z.infer<typeof milestoneViewSchema>;

export const dependencyViewSchema = z.object({
  /** The dependency itself (for PATCH/DELETE /dependencies/:id). */
  id: z.uuid(),
  /** The other initiative. */
  initiativeId: z.uuid(),
  code: z.string(),
  title: z.string(),
  status: z.enum(DependencyStatus),
  blockedSince: isoDate.nullable(),
  isCriticalPath: z.boolean(),
  /** What exactly is needed. */
  description: z.string().nullable(),
  /** When it is needed by. */
  neededBy: isoDate.nullable(),
});
export type DependencyView = z.infer<typeof dependencyViewSchema>;

/** Every field PATCH /initiatives/:id can change. */
export const INITIATIVE_FIELDS = [
  'title',
  'description',
  'businessCase',
  'scope',
  'ownerId',
  'ownerInvitationId',
  'sponsorId',
  'benefitsOwnerId',
  'departmentId',
  'priority',
  'isSensitive',
  'baselineStart',
  'baselineEnd',
  'baselineBudget',
  'forecastEnd',
  'spentToDate',
] as const;
export type InitiativeField = (typeof INITIATIVE_FIELDS)[number];

export const initiativeDetailSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  /** Why it is worth doing (from the proposal). */
  businessCase: z.string().nullable(),
  /** What is in and out. */
  scope: z.string().nullable(),
  status: z.enum(InitiativeStatus),
  /** Null until the Strategy Office or MD/CEO reviews it. */
  review: initiativeReviewSchema,
  priority: z.int().min(1).max(5),
  isSensitive: z.boolean(),
  plan: z.object({ id: z.uuid(), name: z.string() }),
  /** Every element it contributes to; `isPrimary` marks its home. */
  contributesTo: z.array(
    z.object({
      elementId: z.uuid(),
      code: z.string(),
      title: z.string(),
      weight: z.number(),
      isPrimary: z.boolean(),
    }),
  ),
  pillar: elementRefSchema.nullable(),
  owner: personRefSchema.nullable(),
  /** Owner-to-be, invited and not joined yet (ADR-040). */
  ownerInvitee: inviteeRefSchema.nullable(),
  sponsor: personRefSchema.nullable(),
  benefitsOwner: personRefSchema.nullable(),
  department: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  baseline: z.object({ start: isoDate.nullable(), end: isoDate.nullable() }),
  forecastEnd: isoDate.nullable(),
  actualEnd: isoDate.nullable(),
  budget: z.object({
    baseline: z.number().nullable(),
    spent: z.number().nullable(),
    spentPct: z.number().nullable(),
  }),
  lastVerifiedUpdateAt: isoDateTime.nullable(),
  execution: z.object({
    verified: z.number(),
    planned: z.number(),
    variancePp: z.number(),
  }),
  health: z.object({
    effective: z.enum(Health),
    calculated: z.enum(Health),
    reasons: z.array(healthReasonSchema),
    override: z
      .object({
        health: z.enum(Health),
        reason: z.string(),
        by: personRefSchema.nullable(),
        at: isoDateTime.nullable(),
        expiresAt: isoDateTime,
      })
      .nullable(),
    updateOverdue: z.object({ detail: z.string() }).nullable(),
  }),
  /** Signs of slipping before health turns Red (slice 51e), most serious first. */
  earlyWarnings: z.array(earlyWarningSchema),
  /** The latest quarterly review's decision on it (slice 51f), if any. */
  realignment: initiativeRealignmentSchema.nullable(),
  impact: z.object({
    score: z.number().nullable(),
    summary: z.string().nullable(),
    trajectory: z.enum(Trajectory),
  }),
  milestones: z.array(milestoneViewSchema),
  risks: z.array(
    z.object({
      id: z.uuid(),
      type: z.enum(RiskType),
      title: z.string(),
      severity: z.enum(Severity),
      status: z.enum(RiskStatus),
      owner: personRefSchema.nullable(),
      dueDate: isoDate.nullable(),
      escalationLevel: z.int().nullable(),
    }),
  ),
  dependencies: z.object({
    blockedBy: z.array(dependencyViewSchema),
    enables: z.array(dependencyViewSchema),
  }),
  kpis: z.array(z.object({ id: z.uuid(), code: z.string(), name: z.string() })),
  progressHistory: z.array(
    z.object({ asOf: isoDate, planned: z.number(), verified: z.number() }),
  ),
  activity: z.array(
    z.object({
      action: z.string(),
      summary: z.string(),
      at: isoDateTime,
      actor: personRefSchema.nullable(),
    }),
  ),
  /**
   * What the caller may do now, decided by the server with the same rules
   * that enforce each action — so the screen shows the right buttons.
   */
  can: z.object({
    /** Lifecycle moves the caller may make: any for the Strategy Office; starting delivery for its owner and sponsor. */
    changeStatus: z.array(z.enum(InitiativeStatus)),
    /** Mark it reviewed (Strategy Office, MD/CEO), while it is still to be reviewed. */
    review: z.boolean(),
    /** Set or clear a manual health override (the organisation's rule). */
    override: z.boolean(),
    /** Edit fields they are responsible for (owner, sponsor, Office). */
    edit: z.boolean(),
    /** Ask for a change to the locked baseline (active initiatives). */
    requestChange: z.boolean(),
    /** Detail fields the caller may change now (PATCH /initiatives/:id). */
    editFields: z.array(z.enum(INITIATIVE_FIELDS)),
    /** Replace the objectives it contributes to (Strategy Office). */
    changeObjectives: z.boolean(),
    /** Add or remove milestones, change weights and baseline dates (before activation). */
    planMilestones: z.boolean(),
    /** Move milestone start and due dates: as planMilestones, and the Strategy Office at any time (slice 56g). */
    moveMilestoneDates: z.boolean().default(false),
    /** Tasks, forecasts, milestone titles and dependencies. */
    manageWork: z.boolean(),
    /** Write its latest response (owner, sponsor, Strategy Office). */
    respond: z.boolean(),
  }),
  /** The latest response from its owner, sponsor or the Strategy Office (slice 49a). */
  response: latestResponseSchema.nullable(),
});
export type InitiativeDetail = z.infer<typeof initiativeDetailSchema>;

export const recalculationSummarySchema = z.object({
  checked: z.int().min(0),
  changed: z.int().min(0),
  /** Codes whose status changed, with old → new. */
  healthChanges: z.array(
    z.object({ code: z.string(), from: z.enum(Health), to: z.enum(Health) }),
  ),
  /** Pillars/objectives whose rolled-up scores or health changed. */
  elementsChanged: z.int().min(0),
});
export type RecalculationSummary = z.infer<typeof recalculationSummarySchema>;

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export const overrideSchema = z.object({
  health: z.enum(['GREEN', 'AMBER', 'RED']),
  reason: z
    .string()
    .trim()
    .min(10, 'Explain the override in at least 10 characters')
    .max(1000),
  /** Defaults to the longest the organisation allows. */
  expiresAt: isoDate.optional(),
});
export type OverrideInput = z.output<typeof overrideSchema>;

const money = z.number().finite().min(0).max(1e15);
const datesInOrder = (start?: string | null, end?: string | null) =>
  !start || !end || end >= start;

export const objectiveLinkSchema = z.object({
  elementId: z.uuid(),
  /** Share of the element this initiative delivers (0–100]. */
  weight: z.number().gt(0).max(100),
  isPrimary: z.boolean().default(false),
});

const objectiveLinks = z
  .array(objectiveLinkSchema)
  .min(1, 'Link at least one objective')
  .max(20)
  .refine(
    (links) => links.filter((l) => l.isPrimary).length === 1,
    'Mark exactly one objective as primary',
  )
  .refine(
    (links) => new Set(links.map((l) => l.elementId)).size === links.length,
    'Each objective once',
  );

export const createInitiativeSchema = z
  .object({
    /** Suggested from the pillar (e.g. DIG-016) when omitted. */
    code: codeSchema.optional(),
    title: z.string().trim().min(3).max(200),
    description: clearableText(4000).optional(),
    businessCase: clearableText(8000).optional(),
    scope: clearableText(4000).optional(),
    objectives: objectiveLinks,
    ownerId: z.uuid().nullable().default(null),
    /** Someone invited, not joined yet: they are emailed and own it on joining. */
    ownerInvitationId: z.uuid().nullable().default(null),
    sponsorId: z.uuid().nullable().default(null),
    benefitsOwnerId: z.uuid().nullable().default(null),
    departmentId: z.uuid().nullable().default(null),
    priority: z.int().min(1).max(5).default(2),
    isSensitive: z.boolean().default(false),
    baselineStart: isoDate.nullable().default(null),
    baselineEnd: isoDate.nullable().default(null),
    baselineBudget: money.nullable().default(null),
    /** Every initiative starts as a draft; there is no approval step (ADR-038). */
    status: z.enum(['DRAFT']).default('DRAFT'),
    planId: z.uuid().optional(),
  })
  .refine((i) => datesInOrder(i.baselineStart, i.baselineEnd), {
    message: 'The end date must be on or after the start date',
    path: ['baselineEnd'],
  })
  .refine((i) => !(i.ownerId && i.ownerInvitationId), {
    message: 'Choose a member or someone invited, not both',
    path: ['ownerInvitationId'],
  });
export type CreateInitiativeInput = z.output<typeof createInitiativeSchema>;

export const updateInitiativeSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    description: clearableText(4000),
    businessCase: clearableText(8000),
    scope: clearableText(4000),
    ownerId: z.uuid().nullable(),
    ownerInvitationId: z.uuid().nullable(),
    sponsorId: z.uuid().nullable(),
    benefitsOwnerId: z.uuid().nullable(),
    departmentId: z.uuid().nullable(),
    priority: z.int().min(1).max(5),
    isSensitive: z.boolean(),
    baselineStart: isoDate.nullable(),
    baselineEnd: isoDate.nullable(),
    baselineBudget: money.nullable(),
    forecastEnd: isoDate.nullable(),
    spentToDate: money.nullable(),
    /**
     * Why the Strategy Office moved the dates of an active initiative
     * (slice 56g); required then, and kept in the audit log.
     */
    datesReason: z.string().trim().min(3).max(300),
  })
  .partial()
  .refine((i) => Object.keys(i).length > 0, 'Nothing to update')
  .refine((i) => !(i.ownerId && i.ownerInvitationId), {
    message: 'Choose a member or someone invited, not both',
    path: ['ownerInvitationId'],
  });
export type UpdateInitiativeInput = z.output<typeof updateInitiativeSchema>;

export const objectivesSchema = z.object({ objectives: objectiveLinks });
export type ObjectivesInput = z.output<typeof objectivesSchema>;

/** Moves that stop or pause delivery, and so must say why. */
export const STATUS_CHANGES_NEEDING_REASON = [
  'ON_HOLD',
  'CANCELLED',
  'CLOSED',
] as const satisfies readonly InitiativeStatus[];

export const statusChangeSchema = z.object({
  status: z.enum(InitiativeStatus),
  reason: z
    .string()
    .trim()
    .min(10, 'Explain the change in at least 10 characters')
    .max(1000)
    .optional(),
});
export type StatusChangeInput = z.output<typeof statusChangeSchema>;

const milestoneFields = {
  title: z.string().trim().min(2).max(200),
  weight: z.number().min(0).max(100),
  isCritical: z.boolean(),
  evidenceRequired: z.boolean(),
  baselineStartDate: isoDate.nullable(),
  baselineDate: isoDate,
  forecastDate: isoDate.nullable(),
  sortOrder: z.int().min(0).max(10_000),
};

export const createMilestoneSchema = z
  .object({
    ...milestoneFields,
    isCritical: milestoneFields.isCritical.default(false),
    evidenceRequired: milestoneFields.evidenceRequired.default(true),
    baselineStartDate: milestoneFields.baselineStartDate.default(null),
    forecastDate: milestoneFields.forecastDate.default(null),
    sortOrder: milestoneFields.sortOrder.optional(),
  })
  .refine((m) => datesInOrder(m.baselineStartDate, m.baselineDate), {
    message: 'The due date must be on or after the start date',
    path: ['baselineDate'],
  });
export type CreateMilestoneInput = z.output<typeof createMilestoneSchema>;

export const updateMilestoneSchema = z
  .object({
    ...milestoneFields,
    /**
     * Why the Strategy Office moved a milestone of an active initiative
     * (slice 56g); required then, and kept in the audit log.
     */
    datesReason: z.string().trim().min(3).max(300),
  })
  .partial()
  .refine((m) => Object.keys(m).length > 0, 'Nothing to update');
export type UpdateMilestoneInput = z.output<typeof updateMilestoneSchema>;

export const createTaskSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    assigneeId: z.uuid().nullable().default(null),
    /** Someone invited, not joined yet: they are emailed and get it on joining. */
    assigneeInvitationId: z.uuid().nullable().default(null),
    /** When the work starts (slice 56g); optional. */
    startDate: isoDate.nullable().default(null),
    dueDate: isoDate.nullable().default(null),
  })
  .refine((t) => !(t.assigneeId && t.assigneeInvitationId), {
    message: 'Choose a member or someone invited, not both',
    path: ['assigneeInvitationId'],
  })
  .refine((t) => datesInOrder(t.startDate, t.dueDate), {
    message: 'The due date must be on or after the start date',
    path: ['dueDate'],
  });
export type CreateTaskInput = z.output<typeof createTaskSchema>;

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    assigneeId: z.uuid().nullable(),
    assigneeInvitationId: z.uuid().nullable(),
    startDate: isoDate.nullable(),
    dueDate: isoDate.nullable(),
    /** Why the due date moved, kept in the audit log (slice 48c). */
    dueDateReason: z.string().trim().max(300).optional(),
    status: z.enum(TaskStatus),
  })
  .partial()
  .refine((t) => Object.keys(t).length > 0, 'Nothing to update')
  .refine((t) => !(t.assigneeId && t.assigneeInvitationId), {
    message: 'Choose a member or someone invited, not both',
    path: ['assigneeInvitationId'],
  })
  .refine((t) => datesInOrder(t.startDate, t.dueDate), {
    message: 'The due date must be on or after the start date',
    path: ['dueDate'],
  });
export type UpdateTaskInput = z.output<typeof updateTaskSchema>;

export const createDependencySchema = z.object({
  /** The initiative this one waits on. */
  toInitiativeId: z.uuid(),
  description: clearableText(1000).default(null),
  isCriticalPath: z.boolean().default(false),
  neededBy: isoDate.nullable().default(null),
  status: z.enum(['ON_TRACK', 'AT_RISK', 'BLOCKED']).default('ON_TRACK'),
});
export type CreateDependencyInput = z.output<typeof createDependencySchema>;

export const updateDependencySchema = z
  .object({
    description: clearableText(1000),
    isCriticalPath: z.boolean(),
    neededBy: isoDate.nullable(),
    status: z.enum(DependencyStatus),
  })
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'Nothing to update');
export type UpdateDependencyInput = z.output<typeof updateDependencySchema>;

// ---------------------------------------------------------------------------
// My work: what has been given to the caller
// ---------------------------------------------------------------------------

export const myWorkSchema = z.object({
  /** Open tasks assigned to the caller, soonest due first. */
  tasks: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      status: z.enum(TaskStatus),
      dueDate: isoDate.nullable(),
      milestone: z.string(),
      initiative: z.object({
        id: z.uuid(),
        code: z.string(),
        title: z.string(),
      }),
      /** The latest response (slice 49a). */
      response: latestResponseSchema.nullable(),
    }),
  ),
  /** Initiatives the caller owns that are not closed or cancelled. */
  initiatives: z.array(
    z.object({
      id: z.uuid(),
      code: z.string(),
      title: z.string(),
      status: z.enum(InitiativeStatus),
      dueDate: isoDate.nullable(),
    }),
  ),
  /** Open project tasks assigned to the caller, soonest due first (ADR-046). */
  projectTasks: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      status: z.enum(TaskStatus),
      dueDate: isoDate.nullable(),
      isMilestone: z.boolean(),
      workstream: z.string(),
      project: z.object({ id: z.uuid(), code: z.string(), name: z.string() }),
      /** The latest response (slice 49a). */
      response: latestResponseSchema.nullable(),
    }),
  ),
  /** Projects the caller owns that are not completed or cancelled. */
  projects: z.array(
    z.object({
      id: z.uuid(),
      code: z.string(),
      name: z.string(),
      status: z.enum(ProjectStatus),
      dueDate: isoDate.nullable(),
    }),
  ),
  /** Meetings the caller chairs, scheduled or attends, from two weeks ago on (ADR-049). */
  meetings: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      meetingDate: isoDate,
      startTime: z.string().nullable(),
      status: z.enum(MeetingStatus),
      chair: z.boolean(),
      project: z
        .object({ id: z.uuid(), code: z.string(), name: z.string() })
        .nullable(),
    }),
  ),
  /** Open action items from meetings, given to the caller. */
  meetingActions: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      status: z.enum(TaskStatus),
      dueDate: isoDate.nullable(),
      meeting: z.object({
        id: z.uuid(),
        title: z.string(),
        meetingDate: isoDate,
      }),
      /** The latest response (slice 49a). */
      response: latestResponseSchema.nullable(),
    }),
  ),
  /** Whether the caller gets reminder emails (ADR-043). */
  emailReminders: z.boolean(),
});
export type MyWork = z.infer<typeof myWorkSchema>;
