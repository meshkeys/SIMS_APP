import { z } from 'zod';

// ---------------------------------------------------------------------------
// Bulk set-up from a spreadsheet (ADR-041)
// ---------------------------------------------------------------------------

/** The template's data sheets, in the order they are read. */
export const IMPORT_SHEETS = [
  'Pillars',
  'Objectives',
  'Initiatives',
  'Tasks',
] as const;
export type ImportSheet = (typeof IMPORT_SHEETS)[number];

/** Most data rows read from one sheet. */
export const IMPORT_MAX_ROWS = 1000;

/**
 * What happens to a row: added, already in the plan (left as it is), or
 * wrong (nothing is added until every error is fixed).
 */
export const IMPORT_ROW_STATUSES = ['CREATE', 'EXISTS', 'ERROR'] as const;
export type ImportRowStatus = (typeof IMPORT_ROW_STATUSES)[number];

export const importRowSchema = z.object({
  /** The row number in the sheet, as Excel shows it. */
  row: z.int().min(2),
  title: z.string(),
  /** The pillar, objective or initiative it goes under, as written. */
  parent: z.string().nullable(),
  /** "Ngozi Eze", or "Ngozi Eze (invited)" for someone not joined yet. */
  owner: z.string().nullable(),
  /** Dates and budget in words, e.g. "1 Jan 2027 – 30 Jun 2027 · 50,000,000". */
  details: z.string().nullable(),
  status: z.enum(IMPORT_ROW_STATUSES),
  /** Why the row cannot be added, in plain words. */
  problems: z.array(z.string()),
});
export type ImportRow = z.infer<typeof importRowSchema>;

const sheetCounts = z.object({
  Pillars: z.int().min(0),
  Objectives: z.int().min(0),
  Initiatives: z.int().min(0),
  Tasks: z.int().min(0),
});

export const planImportPreviewSchema = z.object({
  sheets: z.array(
    z.object({
      name: z.enum(IMPORT_SHEETS),
      rows: z.array(importRowSchema),
    }),
  ),
  /** Rows that would be added, per sheet. */
  create: sheetCounts,
  /** Rows already in the plan, left as they are. */
  existing: sheetCounts,
  /** Rows with problems; the import is possible only at 0. */
  errors: z.int().min(0),
});
export type PlanImportPreview = z.infer<typeof planImportPreviewSchema>;

export const planImportResultSchema = z.object({
  created: sheetCounts,
  /** People invited, not joined yet, emailed about work given to them. */
  emailed: z.int().min(0),
});
export type PlanImportResult = z.infer<typeof planImportResultSchema>;
