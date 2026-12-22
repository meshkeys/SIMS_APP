/**
 * Real terms (slice 51c, ADR-058): money realised later is worth less than
 * money expected when the plan was made. With an annual inflation rate
 * (year-on-year %, e.g. headline inflation), SIMS builds a price level month
 * by month and divides later amounts by how far prices have risen since the
 * plan's start.
 */

export type RatePoint = { date: string; value: number };

/** "2026-03-31" → months since year 0, for whole-month steps. */
const monthIndex = (date: string) =>
  Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

/** The last day of a month index, "YYYY-MM-DD". */
const monthEnd = (index: number) => {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

/**
 * How far prices rose from `from` to `to`, as a factor (1.2 = up 20%).
 * Each month ending after `from` and by `to` compounds one twelfth of the
 * annual rate in force at its end (1 Jan to 31 Dec is twelve months):
 * the latest value dated on or before it, or the earliest value for months
 * before the first. Null without rates; 1 when `to` is not after `from`.
 */
export function priceFactor(
  rates: readonly RatePoint[],
  from: string,
  to: string,
): number | null {
  if (rates.length === 0) return null;
  const sorted = [...rates].sort((a, b) => a.date.localeCompare(b.date));
  let factor = 1;
  let pointer = 0;
  const first =
    monthEnd(monthIndex(from)) > from ? monthIndex(from) : monthIndex(from) + 1;
  for (let m = first; monthEnd(m) <= to; m += 1) {
    const end = monthEnd(m);
    while (pointer + 1 < sorted.length && sorted[pointer + 1]!.date <= end)
      pointer += 1;
    const rate = sorted[pointer]!.value;
    factor *= (1 + rate / 100) ** (1 / 12);
  }
  return factor;
}

/** An amount at `on` in prices of `base`; the amount itself without rates. */
export function inBasePrices(
  amount: number,
  rates: readonly RatePoint[],
  base: string,
  on: string,
): number {
  const factor = priceFactor(rates, base, on);
  return factor === null ? amount : amount / factor;
}

/** Whole-unit rounding for money shown after inflation. */
export const roundMoney = (value: number) => Math.round(value * 100) / 100;
