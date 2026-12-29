import { z } from 'zod';
import {
  clearableText,
  isoDate,
  isoDateTime,
  personRefSchema,
} from './common.js';
import {
  ProjectStatus,
  ResourceDeciderLevel,
  ResourceStatus,
  ResourceType,
} from './enums.js';
import { IMPORT_ROW_STATUSES } from './plan-import.js';

// ---------------------------------------------------------------------------
// A project's budget and the resources it needs (ADR-048)
// ---------------------------------------------------------------------------

const money = z.number().min(0).max(1e15);

export const createBudgetLineSchema = z.object({
  category: z.string().trim().min(2).max(80),
  description: clearableText(500).default(null),
  budgeted: money,
  spent: money.default(0),
});
export type CreateBudgetLineInput = z.output<typeof createBudgetLineSchema>;

export const updateBudgetLineSchema = z
  .object({
    category: z.string().trim().min(2).max(80),
    description: clearableText(500),
    budgeted: money,
    spent: money,
  })
  .partial()
  .refine((l) => Object.keys(l).length > 0, 'Nothing to update');
export type UpdateBudgetLineInput = z.output<typeof updateBudgetLineSchema>;

export const createResourceSchema = z.object({
  name: z.string().trim().min(2).max(200),
  type: z.enum(ResourceType),
  quantity: z.int().min(1).max(1_000_000).default(1),
  /** The whole request, not per unit. */
  estimatedCost: money.nullable().default(null),
  neededBy: isoDate.nullable().default(null),
  justification: clearableText(2000).default(null),
  /** Whose need it is; a workstream lead requests for their own. */
  workstreamId: z.uuid().nullable().default(null),
  /** The budget line it is paid from. */
  budgetLineId: z.uuid().nullable().default(null),
});
export type CreateResourceInput = z.output<typeof createResourceSchema>;

export const updateResourceSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    type: z.enum(ResourceType),
    quantity: z.int().min(1).max(1_000_000),
    estimatedCost: money.nullable(),
    neededBy: isoDate.nullable(),
    justification: clearableText(2000),
    workstreamId: z.uuid().nullable(),
    budgetLineId: z.uuid().nullable(),
  })
  .partial()
  .refine((r) => Object.keys(r).length > 0, 'Nothing to update');
export type UpdateResourceInput = z.output<typeof updateResourceSchema>;

export const decideResourceSchema = z.object({
  decision: z.enum(['APPROVED', 'DECLINED']),
  note: clearableText(1000).default(null),
});
export type DecideResourceInput = z.output<typeof decideResourceSchema>;

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export const budgetTotalsSchema = z.object({
  budgeted: z.number(),
  spent: z.number(),
  /** Approved resources not yet secured. */
  committed: z.number(),
  /** Budgeted less spent and committed; negative when over. */
  remaining: z.number(),
  /** Estimated cost of requests waiting for a decision. */
  awaitingDecision: z.number(),
  overBudget: z.boolean(),
});
export type BudgetTotals = z.infer<typeof budgetTotalsSchema>;

export const budgetLineViewSchema = z.object({
  id: z.uuid(),
  category: z.string(),
  description: z.string().nullable(),
  budgeted: z.number(),
  spent: z.number(),
  committed: z.number(),
  remaining: z.number(),
  overBudget: z.boolean(),
  resources: z.int().min(0),
});
export type BudgetLineView = z.infer<typeof budgetLineViewSchema>;

export const resourceViewSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  type: z.enum(ResourceType),
  quantity: z.int(),
  estimatedCost: z.number().nullable(),
  neededBy: isoDate.nullable(),
  justification: z.string().nullable(),
  status: z.enum(ResourceStatus),
  workstream: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  budgetLine: z.object({ id: z.uuid(), category: z.string() }).nullable(),
  requestedBy: personRefSchema.nullable(),
  requestedAt: isoDateTime,
  decidedBy: personRefSchema.nullable(),
  decidedAt: isoDateTime.nullable(),
  decisionNote: z.string().nullable(),
  securedAt: isoDateTime.nullable(),
  /**
   * Who decides it and why (slice 51i, ADR-079): the project's approver or
   * the MD/CEO, by its cost. Requests sent before then went to the Strategy
   * Office and keep it.
   */
  decider: z.object({
    level: z.enum(ResourceDeciderLevel),
    /** "Ngozi Eze (Executive Director, Finance)", "MD/CEO", "Strategy Office". */
    label: z.string(),
    reason: z.string().nullable(),
  }),
  /** Needed-by date passed and not secured yet. */
  late: z.boolean(),
  can: z.object({
    /** Change it (while waiting for a decision). */
    edit: z.boolean(),
    /** Withdraw it (waiting, or declined). */
    remove: z.boolean(),
    /** Approve or decline: whoever it went to, never its requester. */
    decide: z.boolean(),
    /** Mark it secured, once approved. */
    secure: z.boolean(),
  }),
});
export type ResourceView = z.infer<typeof resourceViewSchema>;

export const projectBudgetSchema = z.object({
  project: z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    status: z.enum(ProjectStatus),
  }),
  currency: z.string(),
  totals: budgetTotalsSchema,
  lines: z.array(budgetLineViewSchema),
  resources: z.array(resourceViewSchema),
  /** Workstreams the caller may request resources for. */
  workstreams: z.array(z.object({ id: z.uuid(), name: z.string() })),
  can: z.object({
    /** Add and change budget lines and spend, upload in bulk. */
    editBudget: z.boolean(),
    /** Request resources (the owner, the Strategy Office, workstream leads). */
    request: z.boolean(),
    /** Decide at least one waiting request. */
    decide: z.boolean(),
  }),
});
export type ProjectBudget = z.infer<typeof projectBudgetSchema>;

// ---------------------------------------------------------------------------
// Bulk upload: budget lines and resources from one sheet
// ---------------------------------------------------------------------------

export const BUDGET_ROW_KINDS = ['BUDGET', 'RESOURCE'] as const;

export const budgetImportRowSchema = z.object({
  row: z.int().min(2),
  kind: z.enum(BUDGET_ROW_KINDS).nullable(),
  /** The category, or the resource's name. */
  name: z.string(),
  /** Amounts and dates in words, e.g. "₦5,000,000 · spent ₦1,000,000". */
  details: z.string().nullable(),
  status: z.enum(IMPORT_ROW_STATUSES),
  problems: z.array(z.string()),
});
export type BudgetImportRow = z.infer<typeof budgetImportRowSchema>;

const budgetImportCounts = z.object({
  lines: z.int().min(0),
  resources: z.int().min(0),
});
export type BudgetImportCounts = z.infer<typeof budgetImportCounts>;

export const budgetImportPreviewSchema = z.object({
  rows: z.array(budgetImportRowSchema),
  create: budgetImportCounts,
  existing: budgetImportCounts,
  errors: z.int().min(0),
});
export type BudgetImportPreview = z.infer<typeof budgetImportPreviewSchema>;

export const budgetImportResultSchema = z.object({
  created: budgetImportCounts,
});
export type BudgetImportResult = z.infer<typeof budgetImportResultSchema>;
