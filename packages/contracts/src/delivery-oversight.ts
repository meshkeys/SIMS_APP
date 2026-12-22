import { z } from 'zod';
import { isoDate, isoDateTime } from './common.js';
import { Health, ProjectStatus } from './enums.js';

// ---------------------------------------------------------------------------
// Oversight of projects and meetings (slice 48b): running projects worst
// first, a view by department, overdue project work and action items, and
// who to follow up with.
// ---------------------------------------------------------------------------

/** Most overdue items listed; `total` still counts them all. */
export const DELIVERY_OVERDUE_LIMIT = 50;

/** Someone holding work: a member, or someone invited, not joined yet. */
export const deliveryHolderSchema = z.object({
  name: z.string(),
  jobTitle: z.string().nullable(),
  invited: z.boolean(),
});
export type DeliveryHolder = z.infer<typeof deliveryHolderSchema>;

export const watchedProjectSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  status: z.enum(ProjectStatus),
  health: z.enum(Health),
  /** Share of tasks done, 0–100; null with no tasks. */
  progress: z.number().nullable(),
  owner: deliveryHolderSchema.nullable(),
  endDate: isoDate.nullable(),
  /** The end date has passed with work left. */
  pastEnd: z.boolean(),
  openTasks: z.int().min(0),
  overdueTasks: z.int().min(0),
  overdueMilestones: z.int().min(0),
  blockedTasks: z.int().min(0),
  /** Departments with a part in it and no lead. */
  partsWithoutLead: z.int().min(0),
});
export type WatchedProject = z.infer<typeof watchedProjectSchema>;

export const departmentWatchSchema = z.object({
  /** Null: work whose department is not known. */
  id: z.uuid().nullable(),
  name: z.string(),
  /** Project parts (workstreams) of running projects. */
  parts: z.int().min(0),
  partsWithoutLead: z.int().min(0),
  openTasks: z.int().min(0),
  overdueTasks: z.int().min(0),
  overdueMilestones: z.int().min(0),
  /** Open meeting action items held by its people; overdue of those. */
  openActions: z.int().min(0),
  overdueActions: z.int().min(0),
});
export type DepartmentWatch = z.infer<typeof departmentWatchSchema>;

export const overdueWorkSchema = z.object({
  kind: z.enum(['PROJECT_TASK', 'PROJECT_MILESTONE', 'MEETING_ACTION']),
  id: z.uuid(),
  title: z.string(),
  /** The project or meeting it belongs to. */
  from: z.object({
    kind: z.enum(['PROJECT', 'MEETING']),
    id: z.uuid(),
    label: z.string(),
  }),
  holder: deliveryHolderSchema.nullable(),
  department: z.string().nullable(),
  dueDate: isoDate,
  /** "12 days overdue". */
  detail: z.string(),
  /** How often its due date has moved (slice 48c). */
  dueDateMoves: z.int().min(0),
  /** Who it has gone to for follow-up: nobody yet, those running it, or the Strategy Office. */
  escalated: z.enum(['NONE', 'LEAD', 'OFFICE']),
});
export type OverdueWork = z.infer<typeof overdueWorkSchema>;

export const deliveryOversightSchema = z.object({
  asAt: isoDateTime,
  counts: z.object({
    /** Projects planning, active or on hold. */
    running: z.int().min(0),
    /** Of those, red or amber. */
    offTrack: z.int().min(0),
    overdueProjectWork: z.int().min(0),
    overdueActions: z.int().min(0),
  }),
  /** Running projects, red first, then amber, then the most overdue. */
  projects: z.array(watchedProjectSchema),
  /** Departments with any project part or action item, most overdue first. */
  departments: z.array(departmentWatchSchema),
  overdue: z.object({
    total: z.int().min(0),
    /** Longest overdue first; at most DELIVERY_OVERDUE_LIMIT. */
    items: z.array(overdueWorkSchema),
  }),
  /** The people with the most overdue, most first (at most 10). */
  people: z.array(
    deliveryHolderSchema.extend({
      overdue: z.int().min(0),
      open: z.int().min(0),
    }),
  ),
  /**
   * For the Strategy Office and administrators, who keep the meeting
   * register; null for others. Confidential meetings are counted, not listed.
   */
  meetings: z
    .object({
      /** Scheduled in the next 14 days. */
      upcoming: z.int().min(0),
      /** Held, or past and not cancelled, in the last 90 days with no minutes. */
      withoutMinutes: z.int().min(0),
      /** Overdue action items of confidential meetings, not listed above. */
      confidentialOverdue: z.int().min(0),
    })
    .nullable(),
});
export type DeliveryOversight = z.infer<typeof deliveryOversightSchema>;
