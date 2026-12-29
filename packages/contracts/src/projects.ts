import { z } from 'zod';
import {
  clearableText,
  inviteeRefSchema,
  isoDate,
  isoDateTime,
  personRefSchema,
} from './common.js';
import { Health, ProjectStatus, Role, TaskStatus } from './enums.js';
import { IMPORT_ROW_STATUSES } from './plan-import.js';
import { latestResponseSchema } from './responses.js';

// ---------------------------------------------------------------------------
// Projects (ADR-046): work delivered outside the strategic plan, such as a
// new business launch. Never counted in pillar health, performance or packs.
// ---------------------------------------------------------------------------

const oneOwner = <T extends { ownerId?: unknown; ownerInvitationId?: unknown }>(
  p: T,
) => !(p.ownerId && p.ownerInvitationId);
const ownerMessage = {
  message: 'Choose a member or someone invited, not both',
  path: ['ownerInvitationId'],
};
const datesInOrder = (start?: string | null, end?: string | null) =>
  !start || !end || end >= start;

export const createProjectSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    description: clearableText(4000).default(null),
    ownerId: z.uuid().nullable().default(null),
    /** Someone invited, not joined yet: they are emailed and get it on joining. */
    ownerInvitationId: z.uuid().nullable().default(null),
    sponsorId: z.uuid().nullable().default(null),
    /**
     * Who approves its budget and resource requests up to the limit in the
     * rules (slice 51i): a manager below the MD/CEO, picked by department.
     */
    approverId: z.uuid().nullable().default(null),
    startDate: isoDate.nullable().default(null),
    endDate: isoDate.nullable().default(null),
  })
  .refine(oneOwner, ownerMessage)
  .refine((p) => datesInOrder(p.startDate, p.endDate), {
    message: 'The end date must be on or after the start date',
    path: ['endDate'],
  });
export type CreateProjectInput = z.output<typeof createProjectSchema>;

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    description: clearableText(4000),
    ownerId: z.uuid().nullable(),
    ownerInvitationId: z.uuid().nullable(),
    sponsorId: z.uuid().nullable(),
    approverId: z.uuid().nullable(),
    startDate: isoDate.nullable(),
    endDate: isoDate.nullable(),
    status: z.enum(ProjectStatus),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update')
  .refine(oneOwner, ownerMessage);
export type UpdateProjectInput = z.output<typeof updateProjectSchema>;

export const createWorkstreamSchema = z
  .object({
    /** Defaults to the department's name. */
    name: z.string().trim().max(120).nullable().default(null),
    departmentId: z.uuid().nullable().default(null),
    leadId: z.uuid().nullable().default(null),
  })
  .refine((w) => (w.name && w.name.length >= 2) || w.departmentId, {
    message: 'Choose a department or give it a name',
    path: ['name'],
  });
export type CreateWorkstreamInput = z.output<typeof createWorkstreamSchema>;

export const updateWorkstreamSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    departmentId: z.uuid().nullable(),
    leadId: z.uuid().nullable(),
  })
  .partial()
  .refine((w) => Object.keys(w).length > 0, 'Nothing to update');
export type UpdateWorkstreamInput = z.output<typeof updateWorkstreamSchema>;

const oneAssignee = <
  T extends { assigneeId?: unknown; assigneeInvitationId?: unknown },
>(
  t: T,
) => !(t.assigneeId && t.assigneeInvitationId);
const assigneeMessage = {
  message: 'Choose a member or someone invited, not both',
  path: ['assigneeInvitationId'],
};

export const createProjectTaskSchema = z
  .object({
    workstreamId: z.uuid(),
    title: z.string().trim().min(2).max(200),
    notes: clearableText(2000).default(null),
    assigneeId: z.uuid().nullable().default(null),
    assigneeInvitationId: z.uuid().nullable().default(null),
    startDate: isoDate.nullable().default(null),
    dueDate: isoDate.nullable().default(null),
    /** A key date the whole project watches. */
    isMilestone: z.boolean().default(false),
  })
  .refine(oneAssignee, assigneeMessage)
  .refine((t) => datesInOrder(t.startDate, t.dueDate), {
    message: 'The due date must be on or after the start date',
    path: ['dueDate'],
  });
export type CreateProjectTaskInput = z.output<typeof createProjectTaskSchema>;

export const updateProjectTaskSchema = z
  .object({
    workstreamId: z.uuid(),
    title: z.string().trim().min(2).max(200),
    notes: clearableText(2000),
    assigneeId: z.uuid().nullable(),
    assigneeInvitationId: z.uuid().nullable(),
    startDate: isoDate.nullable(),
    dueDate: isoDate.nullable(),
    /** Why the due date moved, kept in the audit log (slice 48c). */
    dueDateReason: z.string().trim().max(300).optional(),
    isMilestone: z.boolean(),
    status: z.enum(TaskStatus),
  })
  .partial()
  .refine((t) => Object.keys(t).length > 0, 'Nothing to update')
  .refine(oneAssignee, assigneeMessage);
export type UpdateProjectTaskInput = z.output<typeof updateProjectTaskSchema>;

// ---------------------------------------------------------------------------
// Who may create projects (ADR-047)
// ---------------------------------------------------------------------------

/** Always allowed to create projects, whatever is ticked. */
export const ALWAYS_PROJECT_CREATORS = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
] as const satisfies readonly Role[];

export const projectSettingsSchema = z.object({
  /** Roles allowed to create projects, the always-allowed ones included. */
  creatorRoles: z.array(z.enum(Role)),
  alwaysAllowed: z.array(z.enum(Role)),
});
export type ProjectSettings = z.infer<typeof projectSettingsSchema>;

export const updateProjectSettingsSchema = z.object({
  /** The ticked roles; the always-allowed ones are kept regardless. */
  creatorRoles: z.array(z.enum(Role)).max(20),
});
export type UpdateProjectSettingsInput = z.output<
  typeof updateProjectSettingsSchema
>;

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

const taskCountsSchema = z.object({
  total: z.int().min(0),
  done: z.int().min(0),
  /** Not done, due date passed. */
  overdue: z.int().min(0),
  blocked: z.int().min(0),
});
export type ProjectTaskCounts = z.infer<typeof taskCountsSchema>;

export const projectSummarySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  status: z.enum(ProjectStatus),
  /** From its tasks and dates: overdue key milestones or a missed end date are red. */
  health: z.enum(Health),
  /** Share of tasks done, 0–100; null with no tasks yet. */
  progress: z.number().min(0).max(100).nullable(),
  owner: personRefSchema.nullable(),
  ownerInvitee: inviteeRefSchema.nullable(),
  sponsor: personRefSchema.nullable(),
  /** Approves its budget and resource requests up to the limit (slice 51i). */
  approver: personRefSchema.nullable().default(null),
  startDate: isoDate.nullable(),
  endDate: isoDate.nullable(),
  tasks: taskCountsSchema,
  workstreams: z.int().min(0),
  /** Money, when the project has a budget (ADR-048). */
  finance: z
    .object({
      budgeted: z.number(),
      spent: z.number(),
      committed: z.number(),
      overBudget: z.boolean(),
    })
    .nullable(),
  /** Resource requests waiting for a decision. */
  resourcesWaiting: z.int().min(0),
  /** The next key milestone not done yet. */
  nextMilestone: z
    .object({ title: z.string(), dueDate: isoDate.nullable() })
    .nullable(),
});
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

export const projectListSchema = z.object({
  items: z.array(projectSummarySchema),
  can: z.object({ create: z.boolean() }),
});
export type ProjectList = z.infer<typeof projectListSchema>;

export const projectTaskViewSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  notes: z.string().nullable(),
  assignee: personRefSchema.nullable(),
  invitee: inviteeRefSchema.nullable(),
  startDate: isoDate.nullable(),
  dueDate: isoDate.nullable(),
  /** The due date first set, when it has since moved (slice 48c). */
  firstDueDate: isoDate.nullable(),
  dueDateMoves: z.int().min(0),
  isMilestone: z.boolean(),
  status: z.enum(TaskStatus),
  completedAt: isoDateTime.nullable(),
  overdue: z.boolean(),
  /** The latest response; written by whoever can change its status (slice 49a). */
  response: latestResponseSchema.nullable(),
  can: z.object({
    /** Change anything about it, or remove it. */
    edit: z.boolean(),
    /** Change its status (the assignee can, too). */
    status: z.boolean(),
  }),
});
export type ProjectTaskView = z.infer<typeof projectTaskViewSchema>;

export const workstreamViewSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  department: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  lead: personRefSchema.nullable(),
  progress: z.number().min(0).max(100).nullable(),
  tasks: z.array(projectTaskViewSchema),
  counts: taskCountsSchema,
  can: z.object({
    /** Rename, change the lead, or remove it (when empty). */
    edit: z.boolean(),
    /** Add and manage its tasks (its lead can). */
    manageTasks: z.boolean(),
  }),
});
export type WorkstreamView = z.infer<typeof workstreamViewSchema>;

export const projectDetailSchema = projectSummarySchema.extend({
  description: z.string().nullable(),
  /** Who created it (the Strategy Office, or a role it allowed). */
  createdBy: personRefSchema.nullable(),
  createdAt: isoDateTime,
  workstreams: z.array(workstreamViewSchema),
  can: z.object({
    /** Name, description, dates and status. */
    edit: z.boolean(),
    /** Change the owner, sponsor and approver (the Strategy Office). */
    assign: z.boolean(),
    /** Add workstreams and tasks, and upload them in bulk. */
    plan: z.boolean(),
    remove: z.boolean(),
  }),
});
export type ProjectDetail = z.infer<typeof projectDetailSchema>;

// ---------------------------------------------------------------------------
// Bulk upload of a project's workstreams and tasks, from one sheet
// ---------------------------------------------------------------------------

export const projectImportRowSchema = z.object({
  /** The row number in the sheet, as Excel shows it. */
  row: z.int().min(2),
  workstream: z.string(),
  /** Null on a row that only adds a workstream. */
  task: z.string().nullable(),
  lead: z.string().nullable(),
  /** "Ngozi Eze", or "Ngozi Eze (invited)" for someone not joined yet. */
  assignee: z.string().nullable(),
  /** Dates and the milestone flag in words, e.g. "Due 30 Jun 2027 · key milestone". */
  details: z.string().nullable(),
  status: z.enum(IMPORT_ROW_STATUSES),
  problems: z.array(z.string()),
});
export type ProjectImportRow = z.infer<typeof projectImportRowSchema>;

const importCounts = z.object({
  workstreams: z.int().min(0),
  tasks: z.int().min(0),
});
export type ProjectImportCounts = z.infer<typeof importCounts>;

export const projectImportPreviewSchema = z.object({
  rows: z.array(projectImportRowSchema),
  create: importCounts,
  existing: importCounts,
  errors: z.int().min(0),
});
export type ProjectImportPreview = z.infer<typeof projectImportPreviewSchema>;

export const projectImportResultSchema = z.object({
  created: importCounts,
  /** People invited, not joined yet, emailed about tasks given to them. */
  emailed: z.int().min(0),
});
export type ProjectImportResult = z.infer<typeof projectImportResultSchema>;
