/**
 * KPIs against the sector or competitors (slice 51c, ADR-058): a KPI is
 * compared with an indicator in the same unit, at the date of the KPI's
 * latest reading, so "our deposit growth" meets "the sector's" for the same
 * time.
 */

export type BenchmarkPosition = 'AHEAD' | 'BEHIND' | 'LEVEL';
type Point = { date: string; value: number };

/** Units match when they read the same, ignoring case and spaces. */
export const sameUnit = (a: string, b: string) =>
  a.replace(/\s+/g, '').toLowerCase() === b.replace(/\s+/g, '').toLowerCase();

/** The indicator value to compare with: on or before `at`, else (no date) the latest. */
export function benchmarkPoint(
  values: readonly Point[],
  at: string | null,
): Point | null {
  const sorted = [...values].sort((a, b) => b.date.localeCompare(a.date));
  if (at === null) return sorted[0] ?? null;
  return sorted.find((v) => v.date <= at) ?? null;
}

export function compareWithBenchmark(
  direction: 'HIGHER_IS_BETTER' | 'LOWER_IS_BETTER' | 'WITHIN_RANGE',
  kpi: Point | null,
  benchmark: Point | null,
): { gap: number | null; position: BenchmarkPosition | null } {
  if (!kpi || !benchmark) return { gap: null, position: null };
  const gap = Math.round((kpi.value - benchmark.value) * 10_000) / 10_000;
  if (direction === 'WITHIN_RANGE') return { gap, position: null };
  if (gap === 0) return { gap, position: 'LEVEL' };
  const better = direction === 'HIGHER_IS_BETTER' ? gap > 0 : gap < 0;
  return { gap, position: better ? 'AHEAD' : 'BEHIND' };
}
