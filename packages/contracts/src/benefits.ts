import { z } from 'zod';
import { isoDate, personRefSchema } from './common.js';
import { InitiativeStatus, PeriodStatus } from './enums.js';
import { realTermsSchema } from './indicators.js';

// ---------------------------------------------------------------------------
// Benefits entry (slice 9b, ADR-044)
// ---------------------------------------------------------------------------

export const BENEFIT_TYPES = ['FINANCIAL', 'NON_FINANCIAL'] as const;
export type BenefitTypeValue = (typeof BENEFIT_TYPES)[number];

/** Fits the Decimal(20,2) columns with room to spare. */
const amount = z.number().finite().gte(-1e14).lte(1e14);

/** One quarter of the expected profile, by its last day (e.g. 2026-09-30). */
export const benefitQuarterInputSchema = z.object({
  periodEnd: isoDate,
  expected: amount.min(0, 'Enter zero or more'),
  /** The latest re-forecast for the quarter; null when none. */
  forecast: amount.min(0, 'Enter zero or more').nullable().default(null),
});

const benefitFields = {
  name: z.string().trim().min(1, 'Enter a name').max(200),
  type: z.enum(BENEFIT_TYPES),
  /** Ignored for financial benefits, which use the organisation's currency. */
  unit: z.string().trim().max(40).default(''),
  description: z.string().trim().max(1000).nullable().default(null),
  profile: z
    .array(benefitQuarterInputSchema)
    .max(80)
    .refine(
      (rows) => new Set(rows.map((r) => r.periodEnd)).size === rows.length,
      'Each quarter can appear once',
    ),
};

export const createBenefitSchema = z
  .object(benefitFields)
  .refine((v) => v.type === 'FINANCIAL' || v.unit.length > 0, {
    path: ['unit'],
    message: 'Enter what it is measured in, e.g. "NPS points"',
  });
export type CreateBenefitInput = z.output<typeof createBenefitSchema>;

export const updateBenefitSchema = z
  .object({
    name: benefitFields.name,
    unit: z.string().trim().min(1).max(40),
    description: benefitFields.description,
    profile: benefitFields.profile,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field');
export type UpdateBenefitInput = z.output<typeof updateBenefitSchema>;

export const recordBenefitActualSchema = z.object({
  periodId: z.uuid(),
  realised: amount,
  evidence: z.string().trim().max(1000).nullable().default(null),
});
export type RecordBenefitActualInput = z.output<
  typeof recordBenefitActualSchema
>;

export const verifyBenefitActualSchema = z.object({ periodId: z.uuid() });
export type VerifyBenefitActualInput = z.output<
  typeof verifyBenefitActualSchema
>;

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

export const benefitLineQuarterSchema = z.object({
  periodEnd: isoDate,
  /** "Q3 2026". */
  label: z.string(),
  expected: z.number(),
  forecast: z.number().nullable(),
  /** Verified realised value in reporting periods ending in this quarter. */
  realised: z.number(),
});

export const benefitActualSchema = z.object({
  period: z.object({
    id: z.uuid(),
    name: z.string(),
    endDate: isoDate,
    status: z.enum(PeriodStatus),
  }),
  realised: z.number(),
  evidence: z.string().nullable(),
  verified: z.boolean(),
  recordedBy: personRefSchema.nullable(),
  verifiedBy: personRefSchema.nullable(),
});
export type BenefitActualView = z.infer<typeof benefitActualSchema>;

export const benefitViewSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  type: z.enum(BENEFIT_TYPES),
  /** The currency code for financial benefits. */
  unit: z.string(),
  description: z.string().nullable(),
  /** Everything expected over the benefit's life. */
  expected: z.number(),
  /** The last day of the last quarter with something expected. */
  expectedBy: isoDate.nullable(),
  /** Expected, with each re-forecast quarter counted at its forecast. */
  forecast: z.number(),
  /** Verified realised value only. */
  realisedToDate: z.number(),
  /** Recorded and waiting for the Strategy Office. */
  awaitingVerification: z.number(),
  quarters: z.array(benefitLineQuarterSchema),
  /** Newest period first. */
  actuals: z.array(benefitActualSchema),
  can: z.object({
    edit: z.boolean(),
    /** False once delivery has started, except for the Strategy Office. */
    editExpected: z.boolean(),
    remove: z.boolean(),
    record: z.boolean(),
    verify: z.boolean(),
  }),
});
export type BenefitView = z.infer<typeof benefitViewSchema>;

/** An initiative's benefits, as shown on its Benefits tab. */
export const initiativeBenefitsSchema = z.object({
  initiative: z.object({
    id: z.uuid(),
    code: z.string(),
    title: z.string(),
    status: z.enum(InitiativeStatus),
  }),
  currency: z.string(),
  benefits: z.array(benefitViewSchema),
  /** Financial benefits added up, in the currency. */
  totals: z.object({
    expected: z.number(),
    forecast: z.number(),
    realisedToDate: z.number(),
    awaitingVerification: z.number(),
  }),
  /** Verified money realised, in the plan's starting prices (slice 51c). */
  real: realTermsSchema.nullable(),
  /** The plan's quarters, for the expected profile. */
  planQuarters: z.array(z.object({ periodEnd: isoDate, label: z.string() })),
  /** Reporting periods realised value may be recorded in, newest first. */
  openPeriods: z.array(
    z.object({ id: z.uuid(), name: z.string(), endDate: isoDate }),
  ),
  can: z.object({
    add: z.boolean(),
    /** Expected amounts are locked once delivery starts (except for the Office). */
    expectedLocked: z.boolean(),
  }),
});
export type InitiativeBenefits = z.infer<typeof initiativeBenefitsSchema>;
