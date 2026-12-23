import { z } from 'zod';
import { isoDate, isoDateTime, personRefSchema } from './common.js';
import { Severity } from './enums.js';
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

/**
 * Where an indicator's values can be fetched automatically (slice 51d,
 * ADR-059): official feeds read by the server, never figures typed in.
 */
export const INDICATOR_FEEDS = [
  'CBN_USD_OFFICIAL',
  'CBN_HEADLINE_INFLATION',
  'CBN_FOOD_INFLATION',
  'CBN_POLICY_RATE',
  'CBN_CRUDE_OIL',
  'WORLD_BANK_NGA_GDP_GROWTH',
] as const;
export const indicatorFeedSchema = z.enum(INDICATOR_FEEDS);
export type IndicatorFeed = z.infer<typeof indicatorFeedSchema>;

export interface IndicatorFeedDetails {
  /** What the feed gives, e.g. "US dollar central rate, daily". */
  label: string;
  /** Who publishes the figures. */
  publisher: string;
  /** The unit its values are in; an indicator must use the same. */
  unit: string;
  /** The page people can open to see the same figures. */
  pageUrl: string;
}

export const INDICATOR_FEED_DETAILS: Record<IndicatorFeed, IndicatorFeedDetails> = {
  CBN_USD_OFFICIAL: {
    label: 'US dollar central rate, each business day',
    publisher: 'Central Bank of Nigeria',
    unit: '₦ per $',
    pageUrl: 'https://www.cbn.gov.ng/rates/ExchRateByCurrency.html',
  },
  CBN_HEADLINE_INFLATION: {
    label: 'Headline inflation, year on year, each month',
    publisher: 'National Bureau of Statistics, as published by the Central Bank of Nigeria',
    unit: '%',
    pageUrl: 'https://www.cbn.gov.ng/rates/inflrates.html',
  },
  CBN_FOOD_INFLATION: {
    label: 'Food inflation, year on year, each month',
    publisher: 'National Bureau of Statistics, as published by the Central Bank of Nigeria',
    unit: '%',
    pageUrl: 'https://www.cbn.gov.ng/rates/inflrates.html',
  },
  CBN_POLICY_RATE: {
    label: 'Monetary Policy Rate in force at each month end',
    publisher: 'Central Bank of Nigeria',
    unit: '%',
    pageUrl: 'https://www.cbn.gov.ng/rates/mnymktind.html',
  },
  WORLD_BANK_NGA_GDP_GROWTH: {
    label: 'Nigeria real GDP growth, each year',
    publisher: 'World Bank',
    unit: '%',
    pageUrl: 'https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG?locations=NG',
  },
  CBN_CRUDE_OIL: {
    label: 'Bonny Light crude price, each business day',
    publisher: 'Central Bank of Nigeria',
    unit: '$ per barrel',
    pageUrl: 'https://www.cbn.gov.ng/rates/DailyCrude.html',
  },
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
  /** Fetch values automatically from this feed (slice 51d); null to keep by hand only. */
  feed: indicatorFeedSchema.nullable().default(null),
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
    /**
     * The annual inflation rate (in %) benefits are shown after (slice 51c,
     * ADR-058). Setting it moves the mark from any other indicator.
     */
    usedForInflation: z.boolean(),
    /** The automatic feed (slice 51d); null stops fetching. */
    feed: indicatorFeedSchema.nullable(),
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
  /** The organisation's inflation measure (slice 51c). */
  usedForInflation: z.boolean(),
  /** Where values are fetched automatically (slice 51d); null when kept by hand only. */
  feed: indicatorFeedSchema.nullable(),
  /** When the feed was last read, successfully or not. */
  feedCheckedAt: isoDateTime.nullable(),
  /** Why the last read failed, in plain words; null when it worked. */
  feedProblem: z.string().nullable(),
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
  /** Initiatives whose assumptions rest on it (slice 51b). */
  dependents: z.array(z.lazy(() => indicatorDependentSchema)),
  /** KPIs compared with it (slice 51c), with where each stands. */
  comparedKpis: z.array(z.lazy(() => comparedKpiSchema)),
  can: z.object({ manage: z.boolean(), delete: z.boolean() }),
});
export type IndicatorDetail = z.infer<typeof indicatorDetailSchema>;

export const indicatorStarterResultSchema = z.object({
  added: z.int().min(0),
});
export type IndicatorStarterResult = z.infer<
  typeof indicatorStarterResultSchema
>;

// Fetching values from the feeds (slice 51d) ------------------------------

export const indicatorFetchResultSchema = z.object({
  /** Values new to SIMS, now recorded. */
  added: z.int().min(0),
  /** Values already recorded with the same figure. */
  alreadyRecorded: z.int().min(0),
  /** Dates where the figure recorded differs from the source's: left as recorded. */
  keptYours: z.int().min(0),
  /** The newest value after fetching. */
  latest: point.nullable(),
  /** Why nothing could be fetched, in plain words; null when it worked. */
  problem: z.string().nullable(),
});
export type IndicatorFetchResult = z.infer<typeof indicatorFetchResultSchema>;

export const indicatorFetchAllResultSchema = z.object({
  items: z.array(
    indicatorFetchResultSchema.extend({ id: z.uuid(), name: z.string() }),
  ),
});
export type IndicatorFetchAllResult = z.infer<
  typeof indicatorFetchAllResultSchema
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

// ---------------------------------------------------------------------------
// Assumptions (slice 51b, ADR-057): what an initiative depends on, against an
// indicator. A break alerts the owner and sponsor and opens an escalation.
// ---------------------------------------------------------------------------

/** AT_MOST: the value stays at or below the threshold; AT_LEAST: at or above. */
export const ASSUMPTION_DIRECTIONS = ['AT_MOST', 'AT_LEAST'] as const;
export const assumptionDirectionSchema = z.enum(ASSUMPTION_DIRECTIONS);
export type AssumptionDirection = z.infer<typeof assumptionDirectionSchema>;

export const ASSUMPTION_STATES = ['HOLDS', 'BROKEN', 'NO_DATA'] as const;
export type AssumptionState = (typeof ASSUMPTION_STATES)[number];

const thresholdSchema = z
  .number({ message: 'Enter a number' })
  .refine(Number.isFinite, 'Enter a number')
  .refine((v) => Math.abs(v) < 1e14, 'Enter a smaller number');
const benefitAtRiskSchema = z
  .number({ message: 'Enter an amount' })
  .min(0, 'Enter an amount of 0 or more')
  .max(1e15, 'Enter a smaller amount')
  .nullable();

export const createAssumptionSchema = z.object({
  indicatorId: z.uuid({ message: 'Choose an indicator' }),
  direction: assumptionDirectionSchema,
  threshold: thresholdSchema,
  severity: z.enum(Severity).default('HIGH'),
  benefitAtRisk: benefitAtRiskSchema.default(null),
  impact: optionalText(1000).default(null),
});
export type CreateAssumptionInput = z.output<typeof createAssumptionSchema>;

export const updateAssumptionSchema = z
  .object({
    direction: assumptionDirectionSchema,
    threshold: thresholdSchema,
    severity: z.enum(Severity),
    benefitAtRisk: benefitAtRiskSchema,
    impact: optionalText(1000),
  })
  .partial()
  .refine((input) => Object.keys(input).length > 0, 'Change at least one thing');
export type UpdateAssumptionInput = z.output<typeof updateAssumptionSchema>;

export const assumptionViewSchema = z.object({
  id: z.uuid(),
  indicator: z.object({
    id: z.uuid(),
    name: z.string(),
    unit: z.string(),
    latest: point.nullable(),
    stale: z.boolean(),
  }),
  direction: assumptionDirectionSchema,
  threshold: z.number(),
  severity: z.enum(Severity),
  benefitAtRisk: z.number().nullable(),
  impact: z.string().nullable(),
  state: z.enum(ASSUMPTION_STATES),
  stateSince: isoDateTime,
  /** The value that broke it, while broken. */
  broken: point.nullable(),
  /** The escalation opened by the latest break, if any. */
  escalation: z
    .object({ id: z.uuid(), reference: z.string(), status: z.string() })
    .nullable(),
  can: z.object({ edit: z.boolean() }),
});
export type AssumptionView = z.infer<typeof assumptionViewSchema>;

export const initiativeAssumptionsSchema = z.object({
  items: z.array(assumptionViewSchema),
  /** The organisation's currency, for the benefit at risk. */
  currency: z.string(),
  can: z.object({ add: z.boolean() }),
});
export type InitiativeAssumptions = z.infer<typeof initiativeAssumptionsSchema>;

/** On an indicator's page: the initiatives that depend on it (those the viewer may see). */
export const indicatorDependentSchema = z.object({
  assumptionId: z.uuid(),
  initiative: z.object({ id: z.uuid(), code: z.string(), title: z.string() }),
  direction: assumptionDirectionSchema,
  threshold: z.number(),
  state: z.enum(ASSUMPTION_STATES),
});
export type IndicatorDependent = z.infer<typeof indicatorDependentSchema>;

// ---------------------------------------------------------------------------
// Benchmarks and real terms (slice 51c, ADR-058)
// ---------------------------------------------------------------------------

export const BENCHMARK_POSITIONS = ['AHEAD', 'BEHIND', 'LEVEL'] as const;
export type BenchmarkPosition = (typeof BENCHMARK_POSITIONS)[number];

/** A KPI against the sector or competitor indicator it is compared with. */
export const kpiBenchmarkSchema = z.object({
  indicator: z.object({
    id: z.uuid(),
    name: z.string(),
    category: indicatorCategorySchema,
    unit: z.string(),
  }),
  /** The indicator's value on or before the KPI's latest reading (else its latest). */
  value: point.nullable(),
  /** KPI minus benchmark, in their shared unit; null without both. */
  gap: z.number().nullable(),
  /** By the KPI's direction; null for a KPI kept within a range. */
  position: z.enum(BENCHMARK_POSITIONS).nullable(),
});
export type KpiBenchmark = z.infer<typeof kpiBenchmarkSchema>;

export const comparedKpiSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  latest: point.nullable(),
  gap: z.number().nullable(),
  position: z.enum(BENCHMARK_POSITIONS).nullable(),
});
export type ComparedKpi = z.infer<typeof comparedKpiSchema>;

/** Realised money in the prices of a base date, after inflation. */
export const realTermsSchema = z.object({
  indicator: z.object({ id: z.uuid(), name: z.string() }),
  /** The base date: the plan's start. */
  since: isoDate,
  /** How far prices have risen since then, %. */
  pricesUpPct: z.number(),
  realisedToDate: z.number(),
});
export type RealTerms = z.infer<typeof realTermsSchema>;
