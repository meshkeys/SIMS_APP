import type {
  AssumptionDirection,
  BenchmarkPosition,
  IndicatorFetchAllResult,
  IndicatorFetchResult,
  KpiBenchmark,
} from '@sims/contracts';
import { formatDate } from '@/lib/format';

const NUMBER = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 4 });

/** 34.6 "%" → "34.6%", 1520.5 "₦ per $" → "1,520.5 ₦ per $". */
export function formatIndicatorValue(value: number, unit: string): string {
  return unit === '%'
    ? `${NUMBER.format(value)}%`
    : `${NUMBER.format(value)} ${unit}`;
}

/**
 * The change since the previous value, signed: "+22.25", "−0.4 pts" for a
 * percentage (a fall of 0.4 percentage points, not 0.4%), "No change".
 */
export function formatIndicatorChange(change: number, unit: string): string {
  if (change === 0) return 'No change';
  const sign = change > 0 ? '+' : '−';
  const amount = NUMBER.format(Math.abs(change));
  return unit === '%' ? `${sign}${amount} pts` : `${sign}${amount}`;
}

/** For screen readers and tooltips: "up 22.25 since 18 Dec 2026". */
export function describeIndicatorChange(change: number, unit: string): string {
  if (change === 0) return 'no change';
  const amount = NUMBER.format(Math.abs(change));
  return `${change > 0 ? 'up' : 'down'} ${amount}${unit === '%' ? ' percentage points' : ''}`;
}

// Assumptions (slice 51b)

const BOUND: Record<AssumptionDirection, string> = {
  AT_MOST: 'at or below',
  AT_LEAST: 'at or above',
};

/** "Naira per US dollar stays at or below 1,600 ₦ per $". */
export function assumptionSentence(a: {
  indicator: { name: string; unit: string };
  direction: AssumptionDirection;
  threshold: number;
}) {
  return `${a.indicator.name} stays ${BOUND[a.direction]} ${formatIndicatorValue(a.threshold, a.indicator.unit)}`;
}

export const ASSUMPTION_STATE_DISPLAY = {
  HOLDS: { label: 'Holds', tone: 'success' },
  BROKEN: { label: 'Broken', tone: 'danger' },
  NO_DATA: { label: 'No value yet', tone: 'neutral' },
} as const;

// Benchmarks (slice 51c)

export const BENCHMARK_DISPLAY: Record<
  BenchmarkPosition,
  { label: string; tone: 'success' | 'danger' | 'neutral' }
> = {
  AHEAD: { label: 'Ahead', tone: 'success' },
  BEHIND: { label: 'Behind', tone: 'danger' },
  LEVEL: { label: 'Level', tone: 'neutral' },
};

/** "+2 pts against Sector deposit growth", or why there is no gap. */
export function benchmarkWords(benchmark: KpiBenchmark): string {
  const name = benchmark.indicator.name;
  if (benchmark.gap === null)
    return benchmark.value
      ? `No reading yet to compare with ${name}`
      : `No value of ${name} for the latest reading`;
  return `${formatIndicatorChange(benchmark.gap, benchmark.indicator.unit).replace('No change', 'Level')} against ${name}`;
}

// Fetched from official feeds (slice 51d)

const count = (n: number, one: string, many: string) =>
  `${NUMBER.format(n)} ${n === 1 ? one : many}`;

/** What one fetch did, in a sentence or two. */
export function fetchResultSentence(
  result: IndicatorFetchResult,
  unit: string,
): string {
  if (result.problem) return result.problem;
  const latest = result.latest
    ? ` The latest is ${formatIndicatorValue(result.latest.value, unit)} for ${formatDate(result.latest.date)}.`
    : '';
  const added =
    result.added === 0
      ? 'Nothing new: every value the source has is already here.'
      : `Added ${count(result.added, 'new value', 'new values')}.`;
  const kept =
    result.keptYours > 0
      ? ` ${count(result.keptYours, 'date recorded here differs', 'dates recorded here differ')} from the source; what was recorded was kept.`
      : '';
  return `${added}${latest}${kept}`;
}

/** What fetching every feed did: one line, and the ones that failed. */
export function fetchAllSummary(result: IndicatorFetchAllResult): {
  summary: string;
  problems: { name: string; problem: string }[];
} {
  const worked = result.items.filter((i) => !i.problem);
  const added = worked.reduce((sum, i) => sum + i.added, 0);
  const problems = result.items
    .filter((i) => i.problem)
    .map((i) => ({ name: i.name, problem: i.problem! }));
  if (result.items.length === 0)
    return {
      summary:
        'No indicator has an automatic source yet. Choose one under Change details on an indicator.',
      problems,
    };
  const summary =
    worked.length === 0
      ? 'No source could be read.'
      : added === 0
        ? `Checked ${count(worked.length, 'source', 'sources')}: nothing new.`
        : `Added ${count(added, 'new value', 'new values')} from ${count(worked.length, 'source', 'sources')}.`;
  return { summary, problems };
}
