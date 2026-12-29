import { z } from 'zod';
import { idSchema, isoDateTime } from './common.js';
import { emailSchema, signupSchema } from './auth.js';
import { GroupRole, OrganisationStatus } from './enums.js';
import type { Role } from './enums.js';

// ---------------------------------------------------------------------------
// Groups of companies (slice 56a, ADR-069). A parent company creates its
// subsidiaries. People it chooses get a group role and, through it, a
// view-only place in every subsidiary, opened with the company switcher.
// Subsidiaries run their own work and never see each other.
// ---------------------------------------------------------------------------

/** Who sees and manages the group in Administration. */
export const GROUP_ADMIN_ROLES = [
  'SYSTEM_ADMIN',
] as const satisfies readonly Role[];

export const GROUP_ROLE_LABELS: Record<GroupRole, string> = {
  GROUP_EXECUTIVE: 'Group executive',
  GROUP_BOARD: 'Group board',
};

/** What each group role sees in a subsidiary, in a sentence. */
export const GROUP_ROLE_NOTES: Record<GroupRole, string> = {
  GROUP_EXECUTIVE:
    'Sees every subsidiary as its MD/CEO does, sensitive initiatives included',
  GROUP_BOARD:
    'Sees every subsidiary as its Board does: sensitive initiatives only in totals',
};

/** The roles a group view carries inside a subsidiary. */
export const GROUP_VIEW_ROLES: Record<GroupRole, readonly Role[]> = {
  GROUP_EXECUTIVE: ['CEO'],
  GROUP_BOARD: ['BOARD'],
};

export const groupCompanySchema = z.object({
  id: idSchema,
  name: z.string(),
  slug: z.string(),
  status: z.enum(OrganisationStatus),
  createdAt: isoDateTime,
});
export type GroupCompany = z.infer<typeof groupCompanySchema>;

export const groupPersonSchema = z.object({
  /** Their membership in the company this is read from. */
  membershipId: idSchema,
  name: z.string(),
  email: z.string(),
  jobTitle: z.string().nullable(),
  groupRole: z.enum(GroupRole),
});
export type GroupPerson = z.infer<typeof groupPersonSchema>;

/** Administration → Group of companies, for the company signed in to. */
export const groupViewSchema = z.discriminatedUnion('kind', [
  z.object({
    /** A parent, or a company that could become one by adding a subsidiary. */
    kind: z.literal('PARENT'),
    subsidiaries: z.array(groupCompanySchema),
    /** People here with a group role. */
    oversight: z.array(groupPersonSchema),
    /** People here who could be given one: active, without a group role. */
    candidates: z.array(
      z.object({
        membershipId: idSchema,
        name: z.string(),
        jobTitle: z.string().nullable(),
      }),
    ),
  }),
  z.object({
    kind: z.literal('SUBSIDIARY'),
    parent: z.object({ id: idSchema, name: z.string() }),
    /** Who from the parent can see this company, and how. */
    viewers: z.array(groupPersonSchema),
  }),
]);
export type GroupView = z.infer<typeof groupViewSchema>;

export const createSubsidiarySchema = signupSchema
  .pick({
    organisationName: true,
    sector: true,
    country: true,
    currency: true,
    timezone: true,
  })
  .extend({
    /** Its first administrator, who is invited to set it up. */
    adminName: z.string().trim().min(2).max(120),
    adminEmail: emailSchema,
    adminJobTitle: z.string().trim().max(120).optional(),
  });
export type CreateSubsidiaryInput = z.output<typeof createSubsidiarySchema>;

export const createdSubsidiarySchema = z.object({
  subsidiary: groupCompanySchema,
  /** Whether the invitation email to its first administrator was sent. */
  emailDelivered: z.boolean(),
  group: groupViewSchema,
});
export type CreatedSubsidiary = z.infer<typeof createdSubsidiarySchema>;

export const setGroupRoleSchema = z.object({
  /** null takes the group role away, and with it the view of every subsidiary. */
  groupRole: z.enum(GroupRole).nullable(),
});
export type SetGroupRoleInput = z.infer<typeof setGroupRoleSchema>;

// ---------------------------------------------------------------------------
// Group oversight (slice 56d, ADR-076): one view comparing the companies.
// Totals only, each company in its own currency.
// ---------------------------------------------------------------------------

const count = z.int().min(0);

export const groupCompanyOverviewSchema = z.object({
  id: idSchema,
  name: z.string(),
  /** The holding company itself, or one of its subsidiaries. */
  relation: z.enum(['PARENT', 'SUBSIDIARY']),
  status: z.enum(OrganisationStatus),
  /** ISO 4217: budgets are in each company's own currency. */
  currency: z.string(),
  initiatives: z.object({
    active: count,
    onHold: count,
    /** Active initiatives by their health now (overrides included). */
    health: z.object({
      GREEN: count,
      AMBER: count,
      RED: count,
      UNKNOWN: count,
    }),
  }),
  /** Average over active initiatives, 0–100; null with none. */
  progress: z.object({
    verified: z.number().nullable(),
    planned: z.number().nullable(),
  }),
  risks: z.object({
    open: count,
    /** Open risks rated high or critical. */
    high: count,
    issues: count,
  }),
  /** Active and on-hold initiatives; null when none has a budget. */
  budget: z.object({
    baseline: z.number().nullable(),
    spent: z.number().nullable(),
  }),
  lastLockedPeriod: z
    .object({ name: z.string(), lockedAt: isoDateTime })
    .nullable(),
});
export type GroupCompanyOverview = z.infer<typeof groupCompanyOverviewSchema>;

export const groupOverviewSchema = z.object({
  /** The holding company first, then its subsidiaries by name. */
  companies: z.array(groupCompanyOverviewSchema),
});
export type GroupOverview = z.infer<typeof groupOverviewSchema>;
