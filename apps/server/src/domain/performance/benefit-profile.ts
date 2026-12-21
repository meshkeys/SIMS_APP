/**
 * Benefits entry (ADR-044): the expected profile is held by calendar quarter,
 * the same buckets as the "Expected vs realised benefits" chart.
 */

const QUARTER_ENDS = ['03-31', '06-30', '09-30', '12-31'];

/** True for the last day of a calendar quarter, e.g. "2026-09-30". */
export function isQuarterEnd(isoDate: string): boolean {
  return QUARTER_ENDS.includes(isoDate.slice(5));
}

/** The last day of the quarter a date falls in. */
export function quarterEndOf(isoDate: string): string {
  const quarter = Math.floor((Number(isoDate.slice(5, 7)) - 1) / 3);
  return `${isoDate.slice(0, 4)}-${QUARTER_ENDS[quarter]}`;
}

/** "2026-09-30" → "Q3 2026". */
export function quarterLabel(quarterEnd: string): string {
  return `Q${QUARTER_ENDS.indexOf(quarterEnd.slice(5)) + 1} ${quarterEnd.slice(0, 4)}`;
}

/** Every quarter end from the quarter holding `start` to the one holding `end`. */
export function quarterEndsBetween(start: string, end: string): string[] {
  const out: string[] = [];
  let year = Number(start.slice(0, 4));
  let quarter = Math.floor((Number(start.slice(5, 7)) - 1) / 3);
  const last = quarterEndOf(end);
  for (let guard = 0; guard < 200; guard++) {
    const current = `${year}-${QUARTER_ENDS[quarter]}`;
    out.push(current);
    if (current >= last) break;
    quarter = (quarter + 1) % 4;
    if (quarter === 0) year++;
  }
  return out;
}

export interface ProfileRow {
  periodEnd: string;
  expected: number;
  forecast: number | null;
}

export interface ProfileTotals {
  expected: number;
  /** Expected, with re-forecast quarters at their forecast. */
  forecast: number;
  /** Last quarter with something expected; null when nothing is. */
  expectedBy: string | null;
}

export function profileTotals(rows: readonly ProfileRow[]): ProfileTotals {
  let expected = 0;
  let forecast = 0;
  let expectedBy: string | null = null;
  for (const row of rows) {
    expected += row.expected;
    forecast += row.forecast ?? row.expected;
    if (row.expected > 0 && (!expectedBy || row.periodEnd > expectedBy))
      expectedBy = row.periodEnd;
  }
  return { expected, forecast, expectedBy };
}

/**
 * True when `next` changes an expected amount of `current` (adding,
 * removing or changing a quarter's expected value). Forecasts are ignored.
 */
export function changesExpected(
  current: readonly ProfileRow[],
  next: readonly ProfileRow[],
): boolean {
  const before = new Map(
    current.filter((r) => r.expected !== 0).map((r) => [r.periodEnd, r]),
  );
  const after = next.filter((r) => r.expected !== 0);
  if (before.size !== after.length) return true;
  return after.some((r) => before.get(r.periodEnd)?.expected !== r.expected);
}
