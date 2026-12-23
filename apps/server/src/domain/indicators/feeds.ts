/**
 * Official feeds market indicators are fetched from (slice 51d, ADR-059):
 * where each lives, how its answer reads, and which values are new. Pure:
 * the download happens in the indicator feeds service.
 */
import type { IndicatorFeed, IndicatorFrequency } from '@sims/contracts';
import { roundValue, sameValue } from './indicators.js';

export interface FeedPoint {
  /** The date the value describes, YYYY-MM-DD. */
  date: string;
  value: number;
  /** Anything a reader needs to know about this value, e.g. "In force at the end of May 2026". */
  note: string | null;
}

/** The answer did not read as the feed's usual shape. */
export class FeedFormatError extends Error {}

export interface FeedSource {
  /** The address the figures are read from. */
  url: string;
  parse: (body: string) => FeedPoint[];
}

export interface Feed {
  /** Where to read it, in order: the next is tried when one fails. */
  sources: FeedSource[];
  /**
   * Values that change only when decided (a policy rate): only the dates it
   * changed on are kept, not every day or month it stayed the same.
   */
  changesOnly?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** The last day of a month, YYYY-MM-DD. */
export function monthEnd(year: number, month: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(last)}`;
}

/** A number from text such as "1398.0854" or " 23.00 "; null when blank or unreadable. */
function figure(text: unknown): number | null {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  if (typeof text !== 'string') return null;
  const clean = text.trim().replace(/,/g, '');
  if (!/^[-+]?\d+(\.\d+)?$/.test(clean)) return null;
  return Number(clean);
}

const isoDate = (text: unknown) =>
  typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text.trim())
    ? text.trim()
    : null;

function json(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new FeedFormatError('The answer was not JSON');
  }
}

function rows(body: string): Record<string, unknown>[] {
  const data = json(body);
  if (!Array.isArray(data)) throw new FeedFormatError('Expected a list');
  return data.filter(
    (row): row is Record<string, unknown> =>
      typeof row === 'object' && row !== null,
  );
}

/** CBN's monthly tables: one row per month, with `tyear` and `tmonth`. */
function cbnMonthly(field: string, inForce = false) {
  return (body: string): FeedPoint[] => {
    const out: FeedPoint[] = [];
    for (const row of rows(body)) {
      const year = Number(row.tyear);
      const month = Number(row.tmonth);
      const value = figure(row[field]);
      if (!Number.isInteger(year) || month < 1 || month > 12 || value === null)
        continue;
      out.push({
        date: monthEnd(year, month),
        value,
        note: inForce
          ? `In force at the end of ${MONTHS.format(new Date(Date.UTC(year, month - 1, 1)))}`
          : null,
      });
    }
    if (out.length === 0) throw new FeedFormatError(`No ${field} figures`);
    return out;
  };
}

/** CBN's exchange rates: every currency, every business day since 2001. */
function cbnUsd(body: string): FeedPoint[] {
  const byDate = new Map<string, { id: number; value: number }>();
  for (const row of rows(body)) {
    const currency = typeof row.currency === 'string' ? row.currency : '';
    if (currency.trim().toUpperCase() !== 'US DOLLAR')
      continue;
    const date = isoDate(row.ratedate);
    const value = figure(row.centralrate);
    if (!date || value === null || value <= 0) continue;
    // A date published twice: the later entry is the correction.
    const id = Number(row.id) || 0;
    const seen = byDate.get(date);
    if (!seen || id > seen.id) byDate.set(date, { id, value });
  }
  if (byDate.size === 0) throw new FeedFormatError('No US dollar rates');
  return [...byDate].map(([date, { value }]) => ({ date, value, note: null }));
}

/** CBN's daily crude oil price (Bonny Light): "DD/MM/YYYY" dates. */
function cbnCrude(body: string): FeedPoint[] {
  const byDate = new Map<string, { id: number; value: number }>();
  for (const row of rows(body)) {
    const parts = typeof row.postDate === 'string'
      ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(row.postDate.trim())
      : null;
    const value = figure(row.crudeOilPrice);
    if (!parts || value === null || value <= 0) continue;
    const [, day, month, year] = parts;
    if (Number(month) < 1 || Number(month) > 12) continue;
    const date = `${year}-${month}-${day}`;
    const id = Number(row.id) || 0;
    const seen = byDate.get(date);
    if (!seen || id > seen.id) byDate.set(date, { id, value });
  }
  if (byDate.size === 0) throw new FeedFormatError('No crude oil prices');
  return [...byDate].map(([date, { value }]) => ({ date, value, note: null }));
}

/** The World Bank API: [paging, rows], one row per year, newest first. */
function worldBankYearly(body: string): FeedPoint[] {
  const data = json(body);
  if (!Array.isArray(data) || !Array.isArray(data[1]))
    throw new FeedFormatError('Not a World Bank answer');
  const out: FeedPoint[] = [];
  for (const row of data[1] as Record<string, unknown>[]) {
    const year = Number(row?.date);
    const value = figure(row?.value);
    if (Number.isInteger(year) && value !== null)
      out.push({ date: `${year}-12-31`, value, note: null });
  }
  if (out.length === 0) throw new FeedFormatError('No figures');
  return out;
}

const CBN = 'https://www.cbn.gov.ng/api';

const source = (url: string, parse: FeedSource['parse']): FeedSource => ({
  url,
  parse,
});

export const FEEDS: Record<IndicatorFeed, Feed> = {
  CBN_USD_OFFICIAL: { sources: [source(`${CBN}/GetAllExchangeRates`, cbnUsd)] },
  CBN_HEADLINE_INFLATION: {
    sources: [source(`${CBN}/GetAllInflationRates`, cbnMonthly('allItemsYearOn'))],
  },
  CBN_FOOD_INFLATION: {
    sources: [source(`${CBN}/GetAllInflationRates`, cbnMonthly('foodYearOn'))],
  },
  CBN_POLICY_RATE: {
    sources: [
      source(`${CBN}/GetAllMoneyMarketIndicators`, cbnMonthly('mpr', true)),
    ],
    changesOnly: true,
  },
  WORLD_BANK_NGA_GDP_GROWTH: {
    sources: [
      source(
        'https://api.worldbank.org/v2/country/NGA/indicator/NY.GDP.MKTP.KD.ZG?format=json&per_page=100',
        worldBankYearly,
      ),
    ],
  },
  CBN_CRUDE_OIL: { sources: [source(`${CBN}/GetAllDailyCrude`, cbnCrude)] },
};

/**
 * How far back a first fetch reaches: two years of a daily series (about
 * 500 values), five of anything slower, from 1 January. Enough for trends
 * and for real terms since a plan's start, without thousands of rows.
 */
export function historyFrom(frequency: IndicatorFrequency, today: string): string {
  const year = Number(today.slice(0, 4));
  return `${year - (frequency === 'DAILY' ? 2 : 5)}-01-01`;
}

/** Only the points where the value changed, the first one included. */
export function changePoints(sorted: FeedPoint[]): FeedPoint[] {
  return sorted.filter(
    (point, i) => i === 0 || !sameValue(point.value, sorted[i - 1]!.value),
  );
}

export interface FetchPlan {
  add: FeedPoint[];
  alreadyRecorded: number;
  /** Dates recorded with a different figure: what is recorded stays. */
  keptYours: number;
}

/**
 * Which of the feed's values to record. Never a date in the future, never
 * one before `from` (except, for a rate that changes when decided, the one
 * in force on `from`), and never over a figure already recorded: a
 * difference is counted, and the recorded one stays.
 */
export function planFetch(input: {
  points: FeedPoint[];
  existing: Map<string, number>;
  from: string;
  today: string;
  changesOnly: boolean;
}): FetchPlan {
  let sorted = input.points
    .filter((p) => p.date <= input.today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((p) => ({ ...p, value: roundValue(p.value) }));
  if (input.changesOnly) sorted = changePoints(sorted);
  const inForceAtStart = input.changesOnly
    ? sorted.filter((p) => p.date < input.from).at(-1)
    : undefined;
  const wanted = [
    ...(inForceAtStart ? [inForceAtStart] : []),
    ...sorted.filter((p) => p.date >= input.from),
  ];
  const plan: FetchPlan = { add: [], alreadyRecorded: 0, keptYours: 0 };
  for (const point of wanted) {
    const recorded = input.existing.get(point.date);
    if (recorded === undefined) plan.add.push(point);
    else if (sameValue(recorded, point.value)) plan.alreadyRecorded++;
    else plan.keptYours++;
  }
  return plan;
}
