import { z } from 'zod';
import { Role } from './enums.js';

/**
 * The governance rules an organisation runs on, stored as `Ruleset.config`
 * (JSON) and versioned with maker-checker approval.
 *
 * Everything that differs between organisations lives here — RAG thresholds,
 * health modifiers, override policy, the escalation ladder and the reporting
 * cycle — so no organisation-specific rule is ever hard-coded.
 *
 * `schemaVersion` lets the shape evolve: add a new literal and a migration
 * function when the structure changes, never reinterpret old versions.
 */

/** Hard ceiling on ladder size; mirrored by a CHECK constraint in the database. */
export const MAX_ESCALATION_LEVELS = 10;

const day = z.int().min(1).max(31);

// ---------------------------------------------------------------------------
// RAG thresholds: percentage points behind planned completion
// ---------------------------------------------------------------------------

const ragSchema = z
  .object({
    /** Up to this many pp behind plan is Green. */
    greenMaxPpBehind: z.number().min(0).max(100),
    /** Up to this many pp behind plan is Amber; beyond is Red. */
    amberMaxPpBehind: z.number().min(0).max(100),
  })
  .refine((rag) => rag.amberMaxPpBehind > rag.greenMaxPpBehind, {
    message: 'The Amber limit must be greater than the Green limit',
    path: ['amberMaxPpBehind'],
  });

// ---------------------------------------------------------------------------
// Health modifiers: rules that override the pp-based result
// ---------------------------------------------------------------------------

const healthModifiersSchema = z.object({
  /** An overdue critical milestone forces Red regardless of progress. */
  overdueCriticalMilestoneForcesRed: z.boolean(),
  /** An open critical issue caps health at Amber. */
  openCriticalIssueCapsAtAmber: z.boolean(),
  /** A long-blocked dependency caps health at Amber. */
  blockedDependencyCapsAtAmber: z.object({
    enabled: z.boolean(),
    minDaysBlocked: z.int().min(1).max(365),
    criticalPathOnly: z.boolean(),
  }),
  /** A missed update shows "Unknown" instead of carrying a stale status forward. */
  missedUpdateMakesUnknown: z.boolean(),
});

// ---------------------------------------------------------------------------
// Manual health overrides
// ---------------------------------------------------------------------------

const overridesSchema = z.object({
  /** Overrides lapse automatically after this many days. */
  expiryDays: z.int().min(1).max(365),
  /** Lowest role allowed to override (roles above it may too). */
  minimumRole: z.enum(Role),
});

// ---------------------------------------------------------------------------
// Escalation ladder — any number of levels from 1 to MAX_ESCALATION_LEVELS
// ---------------------------------------------------------------------------

const deciderSchema = z.discriminatedUnion('type', [
  /** The owner of the initiative the item belongs to. */
  z.object({ type: z.literal('INITIATIVE_OWNER') }),
  /** The executive sponsor of that initiative. */
  z.object({ type: z.literal('INITIATIVE_SPONSOR') }),
  /** Anyone holding an organisation role, e.g. CEO or BOARD. */
  z.object({ type: z.literal('ROLE'), role: z.enum(Role) }),
]);

const escalationLevelSchema = z.object({
  level: z.int().min(1).max(MAX_ESCALATION_LEVELS),
  /** Shown on the escalation ladder, e.g. "Executive sponsor". */
  name: z.string().trim().min(1).max(60),
  /** e.g. "Unresolved after 7 days". */
  description: z.string().trim().max(200).optional(),
  decidedBy: deciderSchema,
  /**
   * Age in days (since the item was raised) at which an unresolved item
   * moves to this level automatically. Level 1 is always 0. `null` means the
   * level is reached only by an explicit decision (e.g. EXCO refers to Board).
   */
  autoEscalateAfterDays: z.int().min(0).max(365).nullable(),
});

const escalationSchema = z
  .object({
    levels: z.array(escalationLevelSchema).min(1).max(MAX_ESCALATION_LEVELS),
    /** Critical items start at this level instead of level 1 (null = no shortcut). */
    criticalStartsAtLevel: z.int().min(1).max(MAX_ESCALATION_LEVELS).nullable(),
  })
  .superRefine((ladder, ctx) => {
    const { levels } = ladder;

    levels.forEach((level, index) => {
      if (level.level !== index + 1) {
        ctx.addIssue({
          code: 'custom',
          message: 'Levels must be numbered 1, 2, 3… in order with no gaps',
          path: ['levels', index, 'level'],
        });
      }
    });

    if (levels[0] && levels[0].autoEscalateAfterDays !== 0) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Level 1 is where items start: its autoEscalateAfterDays must be 0',
        path: ['levels', 0, 'autoEscalateAfterDays'],
      });
    }

    // Automatic timings must increase, and once a level is manual-only,
    // every level above it is too (time cannot skip past a manual gate).
    let previousDays = 0;
    let manualFrom: number | null = null;
    levels.slice(1).forEach((level, offset) => {
      const index = offset + 1;
      const days = level.autoEscalateAfterDays;
      if (days === null) {
        manualFrom ??= index;
        return;
      }
      if (manualFrom !== null) {
        ctx.addIssue({
          code: 'custom',
          message:
            'A level above a manual-only level cannot escalate automatically',
          path: ['levels', index, 'autoEscalateAfterDays'],
        });
      } else if (days <= previousDays) {
        ctx.addIssue({
          code: 'custom',
          message: 'Each level must escalate later than the one below it',
          path: ['levels', index, 'autoEscalateAfterDays'],
        });
      }
      previousDays = days;
    });

    if (
      ladder.criticalStartsAtLevel !== null &&
      ladder.criticalStartsAtLevel > levels.length
    ) {
      ctx.addIssue({
        code: 'custom',
        message: `criticalStartsAtLevel must be between 1 and ${levels.length}`,
        path: ['criticalStartsAtLevel'],
      });
    }
  });

// ---------------------------------------------------------------------------
// Reporting cycle — stage windows in working days from cycle start
// ---------------------------------------------------------------------------

const windowSchema = z
  .object({ fromDay: day, toDay: day })
  .refine((w) => w.toDay >= w.fromDay, {
    message: 'toDay must not be before fromDay',
    path: ['toDay'],
  });

/**
 * How often owners report (slice 56f): every two weeks, every month or every
 * quarter. It sets the dates suggested for the next cycle.
 */
export const CYCLE_CADENCES = ['FORTNIGHTLY', 'MONTHLY', 'QUARTERLY'] as const;
export type CycleCadence = (typeof CYCLE_CADENCES)[number];
export const CYCLE_CADENCE_LABELS: Record<CycleCadence, string> = {
  FORTNIGHTLY: 'Every two weeks',
  MONTHLY: 'Every month',
  QUARTERLY: 'Every quarter',
};
const reportingCycleSchema = z
  .object({
    cadence: z.enum(CYCLE_CADENCES),
    ownerSubmission: windowSchema,
    strategyReview: windowSchema,
    sponsorReview: windowSchema,
    reportIssueDay: day,
    /** Reminder e-mails/pushes, in working days before the submission deadline. */
    reminderDaysBeforeDue: z.array(z.int().min(0).max(20)).max(5),
  })
  .superRefine((cycle, ctx) => {
    // Stages may share days (slice 56g): the Strategy Office decides how the
    // cycle runs. They only keep their order: none starts before the one
    // before it, and the report is issued once sponsor review ends.
    const stages = [
      ['ownerSubmission', cycle.ownerSubmission],
      ['strategyReview', cycle.strategyReview],
      ['sponsorReview', cycle.sponsorReview],
    ] as const;
    for (let i = 1; i < stages.length; i++) {
      const [name, window] = stages[i];
      if (window.fromDay < stages[i - 1][1].fromDay) {
        ctx.addIssue({
          code: 'custom',
          message: 'A stage cannot start before the one before it',
          path: [name, 'fromDay'],
        });
      }
    }
    if (cycle.reportIssueDay < cycle.sponsorReview.toDay) {
      ctx.addIssue({
        code: 'custom',
        message:
          'The report is issued on or after the last day of sponsor review',
        path: ['reportIssueDay'],
      });
    }
  });

// ---------------------------------------------------------------------------
// Strategic impact lens
// ---------------------------------------------------------------------------

const impactSchema = z
  .object({
    /** Below this % of expected impact, a delivered initiative is "not creating value". */
    lowValueThresholdPct: z.number().min(1).max(100),
    /**
     * KPI trajectory bands, in % of the way from baseline to the KPI's current
     * target: at or above `onTrajectoryMinPct` is on trajectory, at or above
     * `slightlyBehindMinPct` slightly behind, below it off trajectory. Added
     * after version 1 shipped, so stored rulesets without them get the defaults.
     */
    onTrajectoryMinPct: z.number().min(1).max(100).default(50),
    slightlyBehindMinPct: z.number().min(0).max(100).default(40),
  })
  .refine((impact) => impact.onTrajectoryMinPct > impact.slightlyBehindMinPct, {
    message: 'The on-trajectory level must be above the slightly-behind level',
    path: ['onTrajectoryMinPct'],
  });

// ---------------------------------------------------------------------------
// Decision rights — who approves a change to an initiative in delivery
// ---------------------------------------------------------------------------

/** Who approves, lowest first: the sponsor, then the MD/CEO, then the Board. */
export const DECISION_LEVELS = ['SPONSOR', 'CEO', 'BOARD'] as const;
export type DecisionLevel = (typeof DECISION_LEVELS)[number];
export const DECISION_LEVEL_LABELS: Record<DecisionLevel, string> = {
  SPONSOR: 'Executive sponsor',
  CEO: 'MD/CEO',
  BOARD: 'Board',
};
/** The same, mid-sentence: "goes to the executive sponsor". */
export const DECISION_LEVEL_WORDS: Record<DecisionLevel, string> = {
  SPONSOR: 'executive sponsor',
  CEO: 'MD/CEO',
  BOARD: 'Board',
};

const amount = z.number().min(0).max(1e15).nullable();

const budgetRightsSchema = z
  .object({
    /** The sponsor approves a rise up to this % of the baseline budget… */
    sponsorMaxPct: z.number().min(0).max(1000),
    /** …and up to this amount (null: no amount limit). */
    sponsorMaxAmount: amount,
    /** The MD/CEO approves a rise up to this %; above it goes to the Board (null: no limit). */
    ceoMaxPct: z.number().min(0).max(1000).nullable(),
    ceoMaxAmount: amount,
  })
  .superRefine((b, ctx) => {
    if (b.ceoMaxPct !== null && b.ceoMaxPct < b.sponsorMaxPct) {
      ctx.addIssue({
        code: 'custom',
        message: "The MD/CEO's limit must be at least the sponsor's",
        path: ['ceoMaxPct'],
      });
    }
    if (
      b.ceoMaxAmount !== null &&
      b.sponsorMaxAmount !== null &&
      b.ceoMaxAmount < b.sponsorMaxAmount
    ) {
      ctx.addIssue({
        code: 'custom',
        message: "The MD/CEO's limit must be at least the sponsor's",
        path: ['ceoMaxAmount'],
      });
    }
  });

const dateRightsSchema = z
  .object({
    /** The sponsor approves moving the end date up to this many days later. */
    sponsorMaxDays: z.int().min(0).max(3650),
    /** The MD/CEO up to this many; beyond goes to the Board (null: no limit). */
    ceoMaxDays: z.int().min(0).max(3650).nullable(),
  })
  .refine((d) => d.ceoMaxDays === null || d.ceoMaxDays >= d.sponsorMaxDays, {
    message: "The MD/CEO's limit must be at least the sponsor's",
    path: ['ceoMaxDays'],
  });

const decisionRightsSchema = z.object({
  budget: budgetRightsSchema,
  dates: dateRightsSchema,
  /** Who approves a change of scope. */
  scope: z.enum(DECISION_LEVELS),
});
export type DecisionRights = z.infer<typeof decisionRightsSchema>;

/**
 * The defaults: a sponsor approves small changes, the MD/CEO larger ones,
 * the Board anything beyond. Amounts are left open, since what is "large"
 * depends on the organisation's size and currency.
 */
export const DEFAULT_DECISION_RIGHTS: DecisionRights = {
  budget: {
    sponsorMaxPct: 10,
    sponsorMaxAmount: null,
    ceoMaxPct: 25,
    ceoMaxAmount: null,
  },
  dates: { sponsorMaxDays: 30, ceoMaxDays: 90 },
  scope: 'SPONSOR',
};

// ---------------------------------------------------------------------------
// Project decision rights — who approves a project's budget and resource
// requests (slice 51i, ADR-079): the approver chosen for the project, a
// manager below the MD/CEO picked by department, then the MD/CEO.
// ---------------------------------------------------------------------------

/** Who approves, lowest first. */
export const PROJECT_DECISION_LEVELS = ['APPROVER', 'CEO'] as const;
export type ProjectDecisionLevel = (typeof PROJECT_DECISION_LEVELS)[number];
export const PROJECT_DECISION_LEVEL_LABELS: Record<
  ProjectDecisionLevel,
  string
> = {
  APPROVER: 'Project approver',
  CEO: 'MD/CEO',
};

const projectRightsSchema = z.object({
  /**
   * The project's approver decides a request costing up to this % of the
   * project's budget (null: no share limit)…
   */
  approverMaxPct: z.number().min(0).max(1000).nullable(),
  /** …and up to this amount (null: no amount limit). Above goes to the MD/CEO. */
  approverMaxAmount: amount,
});
export type ProjectRights = z.infer<typeof projectRightsSchema>;

/**
 * The default: the project's approver decides requests up to a tenth of the
 * project's budget, the MD/CEO anything larger. No amount limit, since what
 * is "large" depends on the organisation's size and currency.
 */
export const DEFAULT_PROJECT_RIGHTS: ProjectRights = {
  approverMaxPct: 10,
  approverMaxAmount: null,
};

// ---------------------------------------------------------------------------
// Board oversight — how the Board reviews and how fast management answers it
// (slice 56e, ADR-071)
// ---------------------------------------------------------------------------

/** How often the Board reviews the strategy: its meetings and Board packs. */
export const BOARD_RHYTHMS = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY'] as const;
export type BoardRhythm = (typeof BOARD_RHYTHMS)[number];
export const BOARD_RHYTHM_LABELS: Record<BoardRhythm, string> = {
  MONTHLY: 'Every month',
  QUARTERLY: 'Every quarter',
  HALF_YEARLY: 'Every six months',
};

const oversightSchema = z.object({
  /**
   * The Board's rhythm. Matters arising in a Board pack cover the whole
   * board period (the quarter, say), not only the month it was locked in.
   */
  boardReview: z.enum(BOARD_RHYTHMS),
  /**
   * Whether a group executive looking in from the parent may raise
   * interventions here. The Board always may.
   */
  groupExecutivesMayIntervene: z.boolean(),
  /** Days management has to answer a question before it is overdue and goes to the MD/CEO. */
  answerQuestionsWithinDays: z.int().min(1).max(90),
  /** The same for an intervention. */
  answerInterventionsWithinDays: z.int().min(1).max(90),
});
export type OversightRules = z.infer<typeof oversightSchema>;

/**
 * The defaults: the Board meets quarterly, as most boards do; management
 * answers a question within two weeks and an intervention within one.
 */
export const DEFAULT_OVERSIGHT: OversightRules = {
  boardReview: 'QUARTERLY',
  groupExecutivesMayIntervene: true,
  answerQuestionsWithinDays: 14,
  answerInterventionsWithinDays: 7,
};

/**
 * The first day of the board period a reporting period ends in (calendar
 * quarters and halves, as Board pack titles use): "2026-09-30", quarterly
 * → "2026-07-01". Monthly gives the month's first day.
 */
export function boardPeriodStart(
  periodEnd: string,
  rhythm: BoardRhythm,
): string {
  const year = periodEnd.slice(0, 4);
  const month = Number(periodEnd.slice(5, 7));
  const span = rhythm === 'MONTHLY' ? 1 : rhythm === 'QUARTERLY' ? 3 : 6;
  const first = Math.floor((month - 1) / span) * span + 1;
  return `${year}-${String(first).padStart(2, '0')}-01`;
}

// ---------------------------------------------------------------------------
// The reporting line — who checks a monthly update, in order (slice 56e2,
// ADR-072). The Strategy Office always verifies the figures; the owner's line
// manager may check first, and the sponsor may confirm after.
// ---------------------------------------------------------------------------

const reviewLineSchema = z.object({
  /**
   * The owner's line manager (their manager on the people list) checks the
   * update before the Strategy Office verifies it. Owners without a line
   * manager go straight to the Strategy Office.
   */
  lineManagerFirst: z.boolean(),
  /** The sponsor confirms after verification; off, verification approves. */
  sponsorConfirms: z.boolean(),
});
export type ReviewLine = z.infer<typeof reviewLineSchema>;

/** The defaults: Strategy Office, then the sponsor, as before slice 56e2. */
export const DEFAULT_REVIEW_LINE: ReviewLine = {
  lineManagerFirst: false,
  sponsorConfirms: true,
};

// ---------------------------------------------------------------------------

export const rulesetConfigSchema = z.object({
  schemaVersion: z.literal(1),
  rag: ragSchema,
  healthModifiers: healthModifiersSchema,
  overrides: overridesSchema,
  escalation: escalationSchema,
  reportingCycle: reportingCycleSchema,
  impact: impactSchema,
  /** Added after version 1 shipped: stored rulesets without it get the defaults. */
  decisionRights: decisionRightsSchema.default(DEFAULT_DECISION_RIGHTS),
  /** Added in slice 56e: stored rulesets without it get the defaults. */
  oversight: oversightSchema.default(DEFAULT_OVERSIGHT),
  /** Added in slice 56e2: stored rulesets without it get the defaults. */
  reviewLine: reviewLineSchema.default(DEFAULT_REVIEW_LINE),
  /** Added in slice 51i: stored rulesets without it get the defaults. */
  projectRights: projectRightsSchema.default(DEFAULT_PROJECT_RIGHTS),
});

export type RulesetConfig = z.infer<typeof rulesetConfigSchema>;
export type EscalationLevelConfig =
  RulesetConfig['escalation']['levels'][number];

/** Validates stored or submitted ruleset JSON; throws a ZodError listing every problem. */
export function parseRulesetConfig(input: unknown): RulesetConfig {
  return rulesetConfigSchema.parse(input);
}

/**
 * Sensible defaults for a new organisation (offered during onboarding,
 * then fully editable). Matches common practice: 5/15 pp RAG bands and a
 * four-level ladder ending at the Board.
 */
export const DEFAULT_RULESET_CONFIG: RulesetConfig = {
  schemaVersion: 1,
  rag: { greenMaxPpBehind: 5, amberMaxPpBehind: 15 },
  healthModifiers: {
    overdueCriticalMilestoneForcesRed: true,
    openCriticalIssueCapsAtAmber: true,
    blockedDependencyCapsAtAmber: {
      enabled: true,
      minDaysBlocked: 14,
      criticalPathOnly: true,
    },
    missedUpdateMakesUnknown: true,
  },
  overrides: { expiryDays: 30, minimumRole: 'EXECUTIVE_SPONSOR' },
  escalation: {
    levels: [
      {
        level: 1,
        name: 'Initiative owner',
        description: 'Resolve within 7 days',
        decidedBy: { type: 'INITIATIVE_OWNER' },
        autoEscalateAfterDays: 0,
      },
      {
        level: 2,
        name: 'Executive sponsor',
        description: 'Unresolved after 7 days',
        decidedBy: { type: 'INITIATIVE_SPONSOR' },
        autoEscalateAfterDays: 7,
      },
      {
        level: 3,
        name: 'MD/CEO · EXCO',
        description: 'Unresolved after 14 days or critical',
        decidedBy: { type: 'ROLE', role: 'CEO' },
        autoEscalateAfterDays: 14,
      },
      {
        level: 4,
        name: 'Board',
        description: 'Strategic plan impact, by EXCO decision',
        decidedBy: { type: 'ROLE', role: 'BOARD' },
        autoEscalateAfterDays: null,
      },
    ],
    criticalStartsAtLevel: 3,
  },
  reportingCycle: {
    cadence: 'MONTHLY',
    ownerSubmission: { fromDay: 1, toDay: 3 },
    strategyReview: { fromDay: 4, toDay: 5 },
    sponsorReview: { fromDay: 6, toDay: 7 },
    reportIssueDay: 8,
    reminderDaysBeforeDue: [2, 0],
  },
  impact: {
    lowValueThresholdPct: 50,
    onTrajectoryMinPct: 50,
    slightlyBehindMinPct: 40,
  },
  decisionRights: DEFAULT_DECISION_RIGHTS,
  oversight: DEFAULT_OVERSIGHT,
  reviewLine: DEFAULT_REVIEW_LINE,
  projectRights: DEFAULT_PROJECT_RIGHTS,
};
