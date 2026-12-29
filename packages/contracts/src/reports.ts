import { z } from 'zod';
import { isoDate, isoDateTime, personRefSchema } from './common.js';
import { Health, Role, Trajectory } from './enums.js';
import { REALIGNMENT_DECISIONS } from './realignment.js';

// ---------------------------------------------------------------------------
// Catalogue: templates, sections and audiences
// ---------------------------------------------------------------------------

export const REPORT_SECTIONS = {
  executive_summary: 'Executive summary & headline numbers',
  pillar_performance: 'Pillar performance: execution vs impact',
  group_companies: 'Group of companies',
  delivery_vs_value: 'Delivery vs value matrix',
  exceptions: 'Delayed & at-risk initiatives',
  decisions: 'Decisions required',
  matters_arising: 'Matters arising: board questions',
  quarterly_review: 'Quarterly review decisions',
  benefits: 'Benefits realisation',
  register: 'Full initiative register (appendix)',
  pillar_overview: 'Pillar overview and objectives',
  pillar_kpis: 'Pillar KPIs',
  pillar_initiatives: 'Pillar initiatives',
} as const;
export type ReportSectionKey = keyof typeof REPORT_SECTIONS;
const sectionKeys = Object.keys(REPORT_SECTIONS) as [
  ReportSectionKey,
  ...ReportSectionKey[],
];

export const REPORT_TEMPLATE_KEYS = [
  'MONTHLY_MANAGEMENT',
  'QUARTERLY_BOARD',
  'PILLAR_DEEP_DIVE',
] as const;
export type ReportTemplateKey = (typeof REPORT_TEMPLATE_KEYS)[number];

export const REPORT_AUDIENCES = {
  BOARD: 'Board of Directors',
  EXCO: 'Executive committee (EXCO)',
} as const;
export type ReportAudience = keyof typeof REPORT_AUDIENCES;

export const REPORT_FORMATS = ['PDF', 'PPTX', 'XLSX'] as const;
export type ReportFormatKey = (typeof REPORT_FORMATS)[number];

/** The templates offered in the board pack builder. */
export const REPORT_TEMPLATES: Record<
  ReportTemplateKey,
  {
    name: string;
    description: string;
    defaultAudience: ReportAudience;
    /** Sections offered, in order; `checked` ones are on by default. */
    sections: { key: ReportSectionKey; checked: boolean }[];
    /** Needs one pillar to report on. */
    needsPillar: boolean;
  }
> = {
  MONTHLY_MANAGEMENT: {
    name: 'Monthly management report',
    description: 'Full portfolio, exceptions and owner commentary for EXCO',
    defaultAudience: 'EXCO',
    needsPillar: false,
    sections: [
      { key: 'executive_summary', checked: true },
      { key: 'pillar_performance', checked: true },
      { key: 'group_companies', checked: false },
      { key: 'delivery_vs_value', checked: true },
      { key: 'exceptions', checked: true },
      { key: 'decisions', checked: true },
      { key: 'quarterly_review', checked: false },
      { key: 'matters_arising', checked: false },
      { key: 'benefits', checked: true },
      { key: 'register', checked: true },
    ],
  },
  QUARTERLY_BOARD: {
    name: 'Quarterly Board pack',
    description: 'Pillar health, delivery vs value, decisions for the Board',
    defaultAudience: 'BOARD',
    needsPillar: false,
    sections: [
      { key: 'executive_summary', checked: true },
      { key: 'pillar_performance', checked: true },
      { key: 'group_companies', checked: true },
      { key: 'delivery_vs_value', checked: true },
      { key: 'exceptions', checked: true },
      { key: 'decisions', checked: true },
      { key: 'quarterly_review', checked: true },
      { key: 'matters_arising', checked: true },
      { key: 'benefits', checked: true },
      { key: 'register', checked: false },
    ],
  },
  PILLAR_DEEP_DIVE: {
    name: 'Pillar deep dive',
    description: 'One pillar, every objective, KPI and initiative',
    defaultAudience: 'EXCO',
    needsPillar: true,
    sections: [
      { key: 'pillar_overview', checked: true },
      { key: 'pillar_kpis', checked: true },
      { key: 'pillar_initiatives', checked: true },
      { key: 'decisions', checked: false },
    ],
  },
};

/**
 * Rows on one printed page, for list sections. Shared so the server's page
 * estimates, the files and the builder's preview always paginate the same.
 */
export const PACK_ROWS_PER_PAGE = {
  exceptions: 8,
  register: 20,
  kpis: 12,
  initiatives: 12,
  matters: 6,
  reviewChanges: 10,
  companies: 10,
  contributions: 12,
} as const;

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

export const packDefinitionSchema = z
  .object({
    snapshotId: z.uuid(),
    template: z.enum(REPORT_TEMPLATE_KEYS),
    audience: z.enum(['BOARD', 'EXCO']),
    sections: z
      .array(z.enum(sectionKeys))
      .min(1, 'Choose at least one section')
      .max(20),
    /** The pillar, for a pillar deep dive. */
    scopeElementId: z.uuid().nullable().default(null),
    narrative: z.string().trim().max(4000).nullable().default(null),
  })
  .superRefine((pack, ctx) => {
    const offered = new Set(
      REPORT_TEMPLATES[pack.template].sections.map((s) => s.key),
    );
    pack.sections.forEach((key, index) => {
      if (!offered.has(key))
        ctx.addIssue({
          code: 'custom',
          path: ['sections', index],
          message: `${REPORT_SECTIONS[key]} is not part of this template`,
        });
    });
    if (new Set(pack.sections).size !== pack.sections.length)
      ctx.addIssue({
        code: 'custom',
        path: ['sections'],
        message: 'Each section can appear once',
      });
    if (REPORT_TEMPLATES[pack.template].needsPillar && !pack.scopeElementId)
      ctx.addIssue({
        code: 'custom',
        path: ['scopeElementId'],
        message: 'Choose the pillar to report on',
      });
  });
export type PackDefinition = z.output<typeof packDefinitionSchema>;

export const createPackSchema = z.intersection(
  packDefinitionSchema,
  z.object({
    /** Defaults to a name from the template and period, e.g. "Q3 2026 Board pack". */
    title: z.string().trim().min(3).max(200).optional(),
    formats: z
      .array(z.enum(REPORT_FORMATS))
      .min(1, 'Choose at least one format')
      .max(3),
  }),
);
export type CreatePackInput = z.output<typeof createPackSchema>;

export const packDownloadQuerySchema = z.object({
  format: z.enum(REPORT_FORMATS),
});
export type PackDownloadQuery = z.output<typeof packDownloadQuerySchema>;

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

export const reportSnapshotSchema = z.object({
  id: z.uuid(),
  periodId: z.uuid(),
  /** "September 2026" */
  period: z.string(),
  periodEnd: isoDate,
  /** "Q3 2026" for a quarter's last month, else null. */
  quarter: z.string().nullable(),
  lockedAt: isoDateTime,
  /** False for snapshots taken before packs could be built from them. */
  usable: z.boolean(),
  /**
   * A holding company's snapshot that holds its subsidiaries' figures, so
   * packs from it may include Group of companies (slice 56d2).
   */
  group: z.boolean().default(false),
  /** Pillars, for choosing a deep dive. */
  pillars: z.array(
    z.object({ id: z.uuid(), code: z.string(), title: z.string() }),
  ),
});
export type ReportSnapshot = z.infer<typeof reportSnapshotSchema>;

const initiativeRow = z.object({
  code: z.string(),
  title: z.string(),
  pillar: z.string().nullable(),
  owner: z.string().nullable(),
  health: z.enum(Health),
  verifiedProgress: z.number(),
  plannedProgress: z.number(),
  /** Verified minus planned, percentage points. */
  gapPp: z.number(),
  impactScore: z.number().nullable(),
  impactSummary: z.string().nullable(),
  /** Locked while its update was still submitted or challenged (slice 56g). */
  updateUnfinished: z.boolean().default(false),
});
export type PackInitiativeRow = z.infer<typeof initiativeRow>;

const pillarRow = z.object({
  code: z.string(),
  title: z.string(),
  health: z.enum(Health),
  executionScore: z.number().nullable(),
  impactScore: z.number().nullable(),
  initiatives: z.int().min(0),
  atRisk: z.int().min(0),
  delayed: z.int().min(0),
});

const decisionRow = z.object({
  reference: z.string(),
  title: z.string(),
  requiredFrom: z.enum(Role),
  initiative: z.string().nullable(),
  dueDate: isoDate.nullable(),
});

/** A board question or intervention as a pack shows it (slice 56b2). */
const matterRow = z.object({
  kind: z.enum(['QUESTION', 'INTERVENTION']),
  status: z.enum(['OPEN', 'ANSWERED', 'CLOSED']),
  subject: z.string(),
  askedBy: z.string(),
  askedOn: isoDate,
  question: z.string(),
  answer: z.string().nullable(),
  answeredBy: z.string().nullable(),
  closedOn: isoDate.nullable(),
});
export type PackMatterRow = z.infer<typeof matterRow>;

const kpiRow = z.object({
  code: z.string(),
  name: z.string(),
  unit: z.string(),
  objective: z.string(),
  baseline: z.number().nullable(),
  target: z.number().nullable(),
  latestValue: z.number().nullable(),
  trajectory: z.enum(Trajectory),
});

/** One page group of a pack, by section. */
export const packSectionSchema = z.discriminatedUnion('key', [
  z.object({
    key: z.literal('executive_summary'),
    title: z.string(),
    pages: z.int().min(1),
    narrative: z.string().nullable(),
    headline: z.object({
      initiatives: z.int(),
      onTrack: z.int(),
      atRisk: z.int(),
      delayed: z.int(),
      unknown: z.int(),
      kpisOnTrajectory: z.int(),
      kpisTotal: z.int(),
      benefitsRealised: z.number(),
      benefitsRealisedPct: z.number().nullable(),
      openEscalations: z.int(),
      decisionsPending: z.int(),
    }),
  }),
  z.object({
    key: z.literal('pillar_performance'),
    title: z.string(),
    pages: z.int().min(1),
    pillars: z.array(pillarRow),
  }),
  z.object({
    key: z.literal('group_companies'),
    title: z.string(),
    pages: z.int().min(1),
    /** The holding company first, then each subsidiary. */
    companies: z.array(
      z.object({
        name: z.string(),
        holding: z.boolean(),
        /** The cycle its figures come from; null when it has not locked one. */
        reported: z
          .object({ period: z.string(), lockedAt: isoDateTime })
          .nullable(),
        initiatives: z.int().min(0),
        onTrack: z.int().min(0),
        atRisk: z.int().min(0),
        delayed: z.int().min(0),
        unknown: z.int().min(0),
        verifiedProgress: z.number().nullable(),
        plannedProgress: z.number().nullable(),
      }),
    ),
    /** Each company's objectives linked to the group's, by group objective. */
    contributions: z.array(
      z.object({
        groupCode: z.string(),
        groupTitle: z.string(),
        company: z.string(),
        code: z.string(),
        title: z.string(),
        health: z.enum(Health),
        executionScore: z.number().nullable(),
        impactScore: z.number().nullable(),
      }),
    ),
  }),
  z.object({
    key: z.literal('delivery_vs_value'),
    title: z.string(),
    pages: z.int().min(1),
    thresholdPct: z.number(),
    quadrants: z.object({
      ON_PLAN_VALUE_OK: z.array(z.string()),
      ON_PLAN_VALUE_LOW: z.array(z.string()),
      BEHIND_VALUE_OK: z.array(z.string()),
      BEHIND_VALUE_LOW: z.array(z.string()),
      NOT_MEASURABLE: z.array(z.string()),
    }),
  }),
  z.object({
    key: z.literal('exceptions'),
    title: z.string(),
    pages: z.int().min(1),
    initiatives: z.array(initiativeRow),
  }),
  z.object({
    key: z.literal('decisions'),
    title: z.string(),
    pages: z.int().min(1),
    decisions: z.array(decisionRow),
  }),
  z.object({
    key: z.literal('matters_arising'),
    title: z.string(),
    pages: z.int().min(1),
    /** How many are still waiting, answered but not closed, and closed this period. */
    counts: z.object({
      open: z.int().min(0),
      answered: z.int().min(0),
      closed: z.int().min(0),
    }),
    /** Interventions first, then open, answered and closed, oldest first. */
    matters: z.array(matterRow),
  }),
  z.object({
    key: z.literal('quarterly_review'),
    title: z.string(),
    pages: z.int().min(1),
    /** Reviews closed in the board period, oldest first. */
    reviews: z.array(
      z.object({
        title: z.string(),
        closedOn: isoDate,
        closedBy: z.string().nullable(),
        summary: z.string().nullable(),
        counts: z.object({
          continue: z.int().min(0),
          speedUp: z.int().min(0),
          pause: z.int().min(0),
          stop: z.int().min(0),
        }),
      }),
    ),
    /** Every decision but a plain continue at the same priority, by review then code. */
    changes: z.array(
      z.object({
        review: z.string(),
        code: z.string(),
        title: z.string(),
        decision: z.enum(REALIGNMENT_DECISIONS),
        priorityBefore: z.int().nullable(),
        priority: z.int(),
        reason: z.string().nullable(),
      }),
    ),
    /** Changes on sensitive initiatives left out for this audience (still counted). */
    sensitiveLeftOut: z.int().min(0),
  }),
  z.object({
    key: z.literal('benefits'),
    title: z.string(),
    pages: z.int().min(1),
    currency: z.string(),
    year: z.int(),
    expected: z.number(),
    expectedToDate: z.number(),
    realisedToDate: z.number(),
    realisedPctOfExpected: z.number().nullable(),
    quarters: z.array(
      z.object({
        label: z.string(),
        expected: z.number(),
        realised: z.number().nullable(),
        forecast: z.number().nullable(),
      }),
    ),
  }),
  z.object({
    key: z.literal('register'),
    title: z.string(),
    pages: z.int().min(1),
    initiatives: z.array(initiativeRow),
  }),
  z.object({
    key: z.literal('pillar_overview'),
    title: z.string(),
    pages: z.int().min(1),
    pillar: pillarRow,
    objectives: z.array(
      z.object({
        code: z.string(),
        title: z.string(),
        health: z.enum(Health),
        executionScore: z.number().nullable(),
        impactScore: z.number().nullable(),
      }),
    ),
  }),
  z.object({
    key: z.literal('pillar_kpis'),
    title: z.string(),
    pages: z.int().min(1),
    kpis: z.array(kpiRow),
  }),
  z.object({
    key: z.literal('pillar_initiatives'),
    title: z.string(),
    pages: z.int().min(1),
    initiatives: z.array(initiativeRow),
  }),
]);
export type PackSection = z.infer<typeof packSectionSchema>;

// Quarterly review decisions (slice 51h): one wording for the in-app preview
// and the PDF, PowerPoint and Excel packs.
type ReviewSection = Extract<PackSection, { key: 'quarterly_review' }>;

export const REVIEW_PACK_NONE =
  'No quarterly review was closed in this period.';
export const REVIEW_PACK_NO_CHANGES =
  'Every initiative continues at the same priority.';

/** "20 continue, 2 speed up, 1 pause, 1 stop". */
export const reviewCountsText = ({
  counts,
}: ReviewSection['reviews'][number]) =>
  `${counts.continue} continue, ${counts.speedUp} speed up, ${counts.pause} pause, ${counts.stop} stop`;

/** "2 → 1", or "1" when the priority did not move. */
export const reviewPriorityText = (
  change: Pick<ReviewSection['changes'][number], 'priorityBefore' | 'priority'>,
) =>
  change.priorityBefore !== null && change.priorityBefore !== change.priority
    ? `${change.priorityBefore} → ${change.priority}`
    : String(change.priority);

/** Everything a pack shows: the preview draws it, the renderers print it. */
export const packContentSchema = z.object({
  title: z.string(),
  template: z.enum(REPORT_TEMPLATE_KEYS),
  audience: z.enum(['BOARD', 'EXCO']),
  period: z.string(),
  lockedAt: isoDateTime,
  organisation: z.string(),
  /** Cover page plus every section's pages. */
  pageCount: z.int().min(1),
  /** Sensitive initiatives left out of lists for this audience (still in totals). */
  sensitiveSummarised: z.int().min(0),
  sections: z.array(packSectionSchema),
});
export type PackContent = z.infer<typeof packContentSchema>;

export const reportPackSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  template: z.enum(REPORT_TEMPLATE_KEYS),
  audience: z.string(),
  period: z.string(),
  snapshotId: z.uuid().nullable(),
  sections: z.array(z.string()),
  formats: z.array(z.enum(REPORT_FORMATS)),
  narrative: z.string().nullable(),
  status: z.enum(['QUEUED', 'GENERATING', 'READY', 'FAILED']),
  version: z.string(),
  /** Formats whose file is ready to download. */
  available: z.array(z.enum(REPORT_FORMATS)),
  requestedBy: personRefSchema.nullable(),
  requestedAt: isoDateTime,
  issuedAt: isoDateTime.nullable(),
  error: z.string().nullable(),
});
export type ReportPack = z.infer<typeof reportPackSchema>;
