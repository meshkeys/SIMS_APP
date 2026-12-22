/**
 * Market indicators (slice 51a, ADR-056): when a new value is due, the usual
 * starter set, and the upload of values from one sheet. Pure.
 */
import type {
  CreateIndicatorInput,
  IndicatorFrequency,
  IndicatorImportPreview,
  IndicatorImportRow,
} from '@sims/contracts';
import { cellDate, cellText, type SheetRow } from '../strategy/plan-import.js';

/**
 * Days after the date a value describes before a newer one is overdue. They
 * allow for publishing delays: a month's inflation figure comes out two to
 * four weeks after the month ends, a quarter's GDP about two months after.
 */
export const DUE_AFTER_DAYS: Record<IndicatorFrequency, number | null> = {
  DAILY: 7,
  WEEKLY: 21,
  MONTHLY: 62,
  QUARTERLY: 160,
  YEARLY: 450,
  WHEN_CHANGED: null,
};

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;

/**
 * Whether a newer value is overdue. An indicator with no value yet needs
 * one; one that changes only when announced (a policy rate) never goes stale.
 */
export function isStale(
  frequency: IndicatorFrequency,
  latest: string | null,
  today: string,
): boolean {
  const limit = DUE_AFTER_DAYS[frequency];
  if (latest === null) return limit !== null;
  if (limit === null) return false;
  return dayNumber(today) - dayNumber(latest) > limit;
}

/** Rounded to the precision stored (6 decimals), so float noise never shows. */
export const roundValue = (value: number) =>
  Math.round(value * 1_000_000) / 1_000_000;

export const sameValue = (a: number, b: number) =>
  Math.abs(roundValue(a) - roundValue(b)) < 1e-9;

/**
 * The usual indicators for an organisation in Nigeria, plus the two global
 * ones that move the naira most. Values are never pre-filled: the Strategy
 * Office records them from the source.
 */
export const STARTER_INDICATORS: CreateIndicatorInput[] = [
  {
    name: 'Exchange rate, naira per US dollar (official market)',
    category: 'ECONOMY',
    unit: '₦ per $',
    frequency: 'DAILY',
    source: 'Central Bank of Nigeria',
    sourceUrl: 'https://www.cbn.gov.ng',
    description:
      'The closing official rate. Plans that import equipment, pay foreign vendors or hold dollar balances depend on it.',
  },
  {
    name: 'Headline inflation (year on year)',
    category: 'ECONOMY',
    unit: '%',
    frequency: 'MONTHLY',
    source: 'National Bureau of Statistics',
    sourceUrl: 'https://nigerianstat.gov.ng',
    description:
      'Consumer price index change over twelve months. Record it against the last day of the month it describes.',
  },
  {
    name: 'Food inflation (year on year)',
    category: 'ECONOMY',
    unit: '%',
    frequency: 'MONTHLY',
    source: 'National Bureau of Statistics',
    sourceUrl: 'https://nigerianstat.gov.ng',
    description:
      'Food prices over twelve months: a guide to how much customers have left to spend.',
  },
  {
    name: 'Monetary Policy Rate',
    category: 'ECONOMY',
    unit: '%',
    frequency: 'WHEN_CHANGED',
    source: 'Central Bank of Nigeria',
    sourceUrl: 'https://www.cbn.gov.ng',
    description:
      'The policy rate set by the Monetary Policy Committee. Record it on the date of each decision.',
  },
  {
    name: 'Real GDP growth (year on year)',
    category: 'ECONOMY',
    unit: '%',
    frequency: 'QUARTERLY',
    source: 'National Bureau of Statistics',
    sourceUrl: 'https://nigerianstat.gov.ng',
    description:
      'Growth of the economy after inflation. Record it against the last day of the quarter.',
  },
  {
    name: 'Brent crude oil price',
    category: 'ECONOMY',
    unit: '$ per barrel',
    frequency: 'DAILY',
    source: 'U.S. Energy Information Administration',
    sourceUrl: 'https://www.eia.gov',
    description:
      'Oil earnings drive Nigeria’s foreign reserves, and so the naira and government spending.',
  },
  {
    name: 'US federal funds rate (upper bound)',
    category: 'ECONOMY',
    unit: '%',
    frequency: 'WHEN_CHANGED',
    source: 'US Federal Reserve',
    sourceUrl: 'https://www.federalreserve.gov',
    description:
      'Higher US rates draw investment away from markets like Nigeria. Record it on the date of each decision.',
  },
];

// ---------------------------------------------------------------------------
// Upload of values
// ---------------------------------------------------------------------------

export const INDICATOR_IMPORT_COLUMNS = [
  'Indicator',
  'Date the value is for',
  'Value',
  'Note',
] as const;

export interface IndicatorImportContext {
  indicators: {
    id: string;
    name: string;
    unit: string;
    /** Values already recorded, by date (YYYY-MM-DD). */
    values: Map<string, number>;
  }[];
  /** Today, YYYY-MM-DD. */
  today: string;
}

export interface IndicatorValueToAdd {
  indicatorId: string;
  date: string;
  value: number;
  note: string | null;
}

/**
 * A number from a number cell or text such as "1,520.50", "34.6%", "-0.4" or
 * "₦1,480". Null when empty; undefined when unreadable.
 */
export function cellNumber(
  cell: SheetRow['cells'][number] | undefined,
): number | null | undefined {
  if (cell === null || cell === undefined || cell === '') return null;
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : undefined;
  if (cell instanceof Date) return undefined;
  const text = String(cell)
    .replace(/[\s,%₦$€£]/g, '')
    .replace(/^NGN/i, '');
  if (!/^[-+]?\d+(\.\d+)?$/.test(text)) return undefined;
  return Number(text);
}

const norm = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const NUMBER = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 6 });
const words = (date: string, value: number, unit: string) =>
  `${DAY.format(new Date(`${date}T00:00:00Z`))} · ${NUMBER.format(value)} ${unit}`;

export function indicatorImport(
  rows: SheetRow[],
  context: IndicatorImportContext,
): { preview: IndicatorImportPreview; values: IndicatorValueToAdd[] } {
  const byName = new Map(context.indicators.map((i) => [norm(i.name), i]));
  const seen = new Map<string, number>();
  const values: IndicatorValueToAdd[] = [];
  const out: IndicatorImportRow[] = [];
  let existing = 0;
  let errors = 0;

  for (const { row, cells } of rows) {
    const problems: string[] = [];
    const named = cellText(cells[0]).replace(/\s+/g, ' ');
    const indicator = named ? byName.get(norm(named)) : undefined;
    if (!named) problems.push('Name the indicator');
    else if (!indicator)
      problems.push(
        `There is no indicator called “${named}”. Check the spelling, or add it on Market indicators first`,
      );

    const date = cellDate(cells[1]);
    if (date === null) problems.push('Give the date the value is for');
    else if (date === undefined)
      problems.push('Write the date as a date, e.g. 30/11/2026 or 2026-11-30');
    else if (date > context.today) problems.push('The date is in the future');

    const value = cellNumber(cells[2]);
    if (value === null) problems.push('Give the value');
    else if (value === undefined || Math.abs(value) >= 1e14)
      problems.push('Write the value as a number, e.g. 34.6 or 1,520.50');

    const note = cellText(cells[3]) || null;
    if (note && note.length > 500)
      problems.push('Keep the note to 500 characters');

    let status: IndicatorImportRow['status'] = 'CREATE';
    if (indicator && typeof date === 'string' && typeof value === 'number') {
      const key = `${indicator.id}|${date}`;
      const earlier = seen.get(key);
      const recorded = indicator.values.get(date);
      if (earlier !== undefined)
        problems.push(
          `Row ${earlier} already gives a value for this indicator and date`,
        );
      else seen.set(key, row);
      if (recorded !== undefined && problems.length === 0) {
        if (sameValue(recorded, value)) status = 'EXISTS';
        else
          problems.push(
            `${NUMBER.format(recorded)} is already recorded for this date. Correct it on the indicator’s page`,
          );
      }
    }

    if (problems.length > 0) {
      status = 'ERROR';
      errors++;
    } else if (status === 'EXISTS') {
      existing++;
    } else {
      values.push({
        indicatorId: indicator!.id,
        date: date as string,
        value: roundValue(value as number),
        note,
      });
    }
    out.push({
      row,
      indicator: indicator?.name ?? named,
      details:
        typeof date === 'string' && typeof value === 'number'
          ? words(date, value, indicator?.unit ?? '').trim()
          : null,
      status,
      problems,
    });
  }

  return {
    preview: { rows: out, create: values.length, existing, errors },
    values,
  };
}
