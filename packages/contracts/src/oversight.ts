import { z } from 'zod';
import { isoDate, isoDateTime } from './common.js';

// ---------------------------------------------------------------------------
// Oversight: what is missing, overdue or off track (ADR-042)
// ---------------------------------------------------------------------------

export const OVERSIGHT_GROUPS = ['MISSING', 'OVERDUE', 'OFF_TRACK'] as const;
export type OversightGroup = (typeof OVERSIGHT_GROUPS)[number];

/** Every check, in the order shown, with the group it belongs to. */
export const OVERSIGHT_CHECKS = {
  PILLAR_NO_OBJECTIVES: 'MISSING',
  OBJECTIVE_NO_OWNER: 'MISSING',
  OBJECTIVE_NO_INITIATIVES: 'MISSING',
  INITIATIVE_NO_OWNER: 'MISSING',
  INITIATIVE_NO_END_DATE: 'MISSING',
  INITIATIVE_NOTHING_PLANNED: 'MISSING',
  TASK_NO_OWNER: 'MISSING',
  TASK_NO_DUE_DATE: 'MISSING',
  WAITING_FOR_INVITEE: 'MISSING',
  TO_BE_REVIEWED: 'MISSING',
  TASK_OVERDUE: 'OVERDUE',
  MILESTONE_OVERDUE: 'OVERDUE',
  INITIATIVE_PAST_END: 'OVERDUE',
  INITIATIVE_SLIPPING: 'OFF_TRACK',
  INITIATIVE_DELAYED: 'OFF_TRACK',
  INITIATIVE_AT_RISK: 'OFF_TRACK',
  ELEMENT_OFF_TRACK: 'OFF_TRACK',
} as const satisfies Record<string, OversightGroup>;
export type OversightCheckKey = keyof typeof OVERSIGHT_CHECKS;
const CHECK_KEYS = Object.keys(OVERSIGHT_CHECKS) as [
  OversightCheckKey,
  ...OversightCheckKey[],
];

/** Most items listed per check; `total` still counts them all. */
export const OVERSIGHT_ITEM_LIMIT = 50;

export const oversightQuerySchema = z.object({
  /** Only what is under this pillar. */
  pillarId: z.uuid().optional(),
});
export type OversightQuery = z.output<typeof oversightQuerySchema>;

/** Who to follow up with: a member, or someone invited, not joined yet. */
export const oversightPersonSchema = z.object({
  name: z.string(),
  invited: z.boolean(),
});
export type OversightPerson = z.infer<typeof oversightPersonSchema>;

export const oversightItemSchema = z.object({
  kind: z.enum(['PILLAR', 'OBJECTIVE', 'INITIATIVE', 'MILESTONE', 'TASK']),
  id: z.uuid(),
  /** Pillars and objectives open on the strategy map. */
  elementId: z.uuid().nullable(),
  /** Initiatives, their milestones and tasks open on the initiative page. */
  initiativeId: z.uuid().nullable(),
  /** "DIG-004" or "O2.1"; for milestones and tasks, their initiative's. */
  code: z.string().nullable(),
  title: z.string(),
  /** Milestones and tasks: the initiative's title. */
  context: z.string().nullable(),
  pillar: z.object({ code: z.string(), title: z.string() }).nullable(),
  /** Who should act on it; null when it is for the Strategy Office. */
  responsible: oversightPersonSchema.nullable(),
  /** In words: "12 days overdue", "Invitation expired", "Delayed". */
  detail: z.string().nullable(),
  /** The date it was due, for overdue items. */
  dueDate: isoDate.nullable(),
});
export type OversightItem = z.infer<typeof oversightItemSchema>;

export const oversightCheckSchema = z.object({
  key: z.enum(CHECK_KEYS),
  group: z.enum(OVERSIGHT_GROUPS),
  total: z.int().min(0),
  /** Worst first; at most OVERSIGHT_ITEM_LIMIT. */
  items: z.array(oversightItemSchema),
});
export type OversightCheck = z.infer<typeof oversightCheckSchema>;

export const oversightSchema = z.object({
  plan: z.object({ id: z.uuid(), name: z.string() }),
  asAt: isoDateTime,
  /** For the pillar filter. */
  pillars: z.array(
    z.object({ id: z.uuid(), code: z.string(), title: z.string() }),
  ),
  /** The pillar narrowed to, or null for the whole plan. */
  scope: z
    .object({ id: z.uuid(), code: z.string(), title: z.string() })
    .nullable(),
  counts: z.object({
    MISSING: z.int().min(0),
    OVERDUE: z.int().min(0),
    OFF_TRACK: z.int().min(0),
  }),
  /** Every check, in order, including those with nothing to show. */
  checks: z.array(oversightCheckSchema),
  /** The people with the most to act on, most first (at most 10). */
  people: z.array(
    oversightPersonSchema.extend({
      missing: z.int().min(0),
      overdue: z.int().min(0),
      offTrack: z.int().min(0),
    }),
  ),
});
export type Oversight = z.infer<typeof oversightSchema>;
