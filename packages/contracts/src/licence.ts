import { z } from 'zod';
import { isoDate, isoDateTime } from './common.js';
import type { Role } from './enums.js';

// ---------------------------------------------------------------------------
// Licensing (slice 55, ADR-068). One licence covers the whole install: every
// organisation on it, and the people with access to any of them. Without one
// an install runs a 30-day trial; after a licence ends there are 14 days of
// grace, then everything is read-only until a new licence is installed.
// ---------------------------------------------------------------------------

/** Who sees the licence's details and installs a new one. */
export const LICENCE_ADMIN_ROLES = [
  'SYSTEM_ADMIN',
] as const satisfies readonly Role[];

export const LICENCE_STATES = [
  'TRIAL',
  'ACTIVE',
  'ENDING_SOON',
  'GRACE',
  'LOCKED',
] as const;
export type LicenceState = (typeof LICENCE_STATES)[number];

export const LICENCE_KINDS = ['PAID', 'COMPLIMENTARY'] as const;
export const LICENCE_SOURCES = [
  /** No licence: the trial. */
  'NONE',
  /** Pasted or uploaded in Administration. */
  'ADMINISTRATION',
  /** SIMS_LICENCE or SIMS_LICENCE_FILE on the server; it cannot be replaced from the app. */
  'SERVER_SETTINGS',
] as const;
export const LICENCE_PROBLEMS = [
  'MALFORMED',
  'UNKNOWN_KEY',
  'BAD_SIGNATURE',
] as const;

/** What everyone signed in is told, for the notice at the top of the app. */
export const licenceStatusSchema = z.object({
  state: z.enum(LICENCE_STATES),
  /** No licence (or none that checks out): the trial applies. */
  trial: z.boolean(),
  /** Nothing can be changed; signing in and installing a licence still work. */
  readOnly: z.boolean(),
  /** Last working day of the trial or licence; null = never ends. */
  endsOn: isoDate.nullable(),
  /** Days from today to endsOn (0 = ends today, negative = ended). */
  daysLeft: z.number().int().nullable(),
  /** The first read-only day, when one is coming. */
  readOnlyFrom: isoDate.nullable(),
});
export type LicenceStatus = z.infer<typeof licenceStatusSchema>;

export const licenceTermsSchema = z.object({
  id: z.string(),
  licensee: z.string(),
  kind: z.enum(LICENCE_KINDS),
  /** null = unlimited. */
  maxUsers: z.number().int().positive().nullable(),
  maxOrganisations: z.number().int().positive().nullable(),
  issuedOn: isoDate,
  /** null = never ends. */
  expiresOn: isoDate.nullable(),
});
export type LicenceTerms = z.infer<typeof licenceTermsSchema>;

/** The Licence section in Administration. */
export const licenceDetailSchema = licenceStatusSchema.extend({
  source: z.enum(LICENCE_SOURCES),
  /** The licence in use, null during the trial. */
  licence: licenceTermsSchema.nullable(),
  /** Set when a licence was given but does not check out (the trial applies instead). */
  problem: z.enum(LICENCE_PROBLEMS).nullable(),
  trialStartedOn: isoDate,
  installedAt: isoDateTime.nullable(),
  installedBy: z.string().nullable(),
  /** Counted across every organisation on the install. */
  usage: z.object({
    users: z.number().int().nonnegative(),
    pendingInvitations: z.number().int().nonnegative(),
    organisations: z.number().int().nonnegative(),
  }),
  /** False when the server's settings provide the licence. */
  canInstall: z.boolean(),
});
export type LicenceDetail = z.infer<typeof licenceDetailSchema>;

export const installLicenceSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Paste the licence, or choose the licence file')
    .max(20_000, 'This is too long to be a SIMS licence'),
});
export type InstallLicenceInput = z.infer<typeof installLicenceSchema>;
