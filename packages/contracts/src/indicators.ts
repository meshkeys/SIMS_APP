import { z } from 'zod';
import { isoDate, isoDateTime, personRefSchema } from './common.js';
import { IMPORT_ROW_STATUSES } from './plan-import.js';

// ---------------------------------------------------------------------------
// Market indicators (slice 51a, ADR-056): what the Strategy Office watches
// outside the company, with its values by date. Initiatives state assumptions
// against them in slice 51b.
// ---------------------------------------------------------------------------

export const INDICATOR_CATEGORIES = [
  'ECONOMY',
  'SECTOR',
  'PEER',
  'OTHER',
] as const;
export const indicatorCategorySchema = z.enum(INDICATOR_CATEGORIES);
export type IndicatorCategory = z.infer<typeof indicatorCategorySchema>;

export const INDICATOR_CATEGORY_LABELS: Record<IndicatorCategory, string> = {
  ECONOMY: 'Economy',
  SECTOR: 'Sector',
  PEER: 'Competitors',
  OTHER: 'Other',
};

export const INDICATOR_FREQUENCIES = [
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY',
  'WHEN_CHANGED',
] as const;
export const indicatorFrequencySchema = z.enum(INDICATOR_FREQUENCIES);
export type IndicatorFrequency = z.infer<typeof indicatorFrequencySchema>;

export const INDICATOR_FREQUENCY_LABELS: Record<IndicatorFrequency, string> = {
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
  QUARTERLY: 'Quarterly',
  YEARLY: 'Yearly',
  WHEN_CHANGED: 'When it changes',
};

const name = z
  .string()
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(120, 'Use at most 120 characters');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .transform((text) => text || null)
    .nullable();

export const createIndicatorSchema = z.object({
  name,
  category: indicatorCategorySchema,
  unit: z
    .string()
    .trim()
    .min(1, 'Say how values read, e.g. % or ₦ per $')
    .max(30, 'Use at most 30 characters'),
  frequency: indicatorFrequencySchema,
  source: optionalText(120).default(null),
  sourceUrl: z
    .url({ protocol: /^https?$/, message: 'Use a web address starting https://' })
    .max(500, 'Use at most 500 characters')
    .nullable()
    .default(null),
  description: optionalText(1000).default(null),
});
export type CreateIndicatorInput = z.output<typeof createIndicatorSchema>;

export const updateIndicatorSchema = z
  .object({
    name,
    category: indicatorCategorySchema,
    unit: createIndicatorSchema.shape.unit,
    frequency: indicatorFrequencySchema,
    source: optionalText(120),
    sourceUrl: createIndicatorSchema.shape.sourceUrl.unwrap(),
    description: optionalText(1000),
    /** Archived indicators stay with their values, out of the list. */
    archived: z.boolean(),
  })
  .partial()
  .refine((input) => Object.keys(input).length > 0, 'Change at least one thing');
export type UpdateIndicatorInput = z.output<typeof updateIndicatorSchema>;

export const indicatorQuerySchema = z.object({
  archived: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .default(false),
});
export type IndicatorQuery = z.output<typeof indicatorQuerySchema>;

export const recordIndicatorValueSchema = z.object({
  /** The date the value describes: the day, or the end of the month or quarter. */
  date: isoDate,
  value: z
    .number({ message: 'Enter a number' })
    .refine(Number.isFinite, 'Enter a number')
    .refine(
      (v) => Math.abs(v) < 1e14,
      'Enter a number below 100,000,000,000,000',
    ),
  note: optionalText(500).default(null),
});
export type RecordIndicatorValueInput = z.output<
  typeof recordIndicatorValueSchema
>;

const point = z.object({ date: isoDate, value: z.number() });

export const indicatorSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  category: indicatorCategorySchema,
  unit: z.string(),
  frequency: indicatorFrequencySchema,
  source: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  description: z.string().nullable(),
  archived: z.boolean(),
  latest: point.nullable(),
  previous: point.nullable(),
  /** Latest minus previous, in the indicator's unit. */
  change: z.number().nullable(),
  /** The latest value is older than its frequency allows (ADR-056). */
  stale: z.boolean(),
  valueCount: z.int().min(0),
});
export type IndicatorSummary = z.infer<typeof indicatorSummarySchema>;

export const indicatorListSchema = z.object({
  items: z.array(indicatorSummarySchema),
  can: z.object({ manage: z.boolean() }),
});
export type IndicatorList = z.infer<typeof indicatorListSchema>;

export const indicatorValueSchema = z.object({
  id: z.uuid(),
  date: isoDate,
  value: z.number(),
  note: z.string().nullable(),
  recordedBy: personRefSchema.nullable(),
  recordedAt: isoDateTime,
});
export type IndicatorValue = z.infer<typeof indicatorValueSchema>;

export const indicatorDetailSchema = indicatorSummarySchema.extend({
  /** Newest first. */
  values: z.array(indicatorValueSchema),
  can: z.object({ manage: z.boolean(), delete: z.boolean() }),
});
export type IndicatorDetail = z.infer<typeof indicatorDetailSchema>;

export const indicatorStarterResultSchema = z.object({
  added: z.int().min(0),
});
export type IndicatorStarterResult = z.infer<
  typeof indicatorStarterResultSchema
>;

// Upload of values from one sheet ------------------------------------------

export const indicatorImportRowSchema = z.object({
  row: z.int().min(2),
  indicator: z.string(),
  /** The date and value in words, e.g. "30 Nov 2026 · 34.6 %". */
  details: z.string().nullable(),
  status: z.enum(IMPORT_ROW_STATUSES),
  problems: z.array(z.string()),
});
export type IndicatorImportRow = z.infer<typeof indicatorImportRowSchema>;

export const indicatorImportPreviewSchema = z.object({
  rows: z.array(indicatorImportRowSchema),
  create: z.int().min(0),
  existing: z.int().min(0),
  errors: z.int().min(0),
});
export type IndicatorImportPreview = z.infer<
  typeof indicatorImportPreviewSchema
>;

export const indicatorImportResultSchema = z.object({
  created: z.int().min(0),
});
export type IndicatorImportResult = z.infer<
  typeof indicatorImportResultSchema
>;
