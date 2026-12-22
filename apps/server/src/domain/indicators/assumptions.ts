/**
 * Assumptions (slice 51b, ADR-057): what an initiative depends on in the
 * market, against an indicator. "The naira stays at or below 1,600 per
 * dollar" holds while the indicator's latest value is at or below 1,600.
 */

export type AssumptionDirection = 'AT_MOST' | 'AT_LEAST';
export type AssumptionState = 'HOLDS' | 'BROKEN' | 'NO_DATA';

/** Whether a value keeps the assumption; the threshold itself still holds. */
export function holds(
  direction: AssumptionDirection,
  threshold: number,
  value: number,
): boolean {
  return direction === 'AT_MOST' ? value <= threshold : value >= threshold;
}

/** The state an assumption is in, given the indicator's latest value. */
export function stateFor(
  direction: AssumptionDirection,
  threshold: number,
  latest: { value: number } | null,
): AssumptionState {
  if (!latest) return 'NO_DATA';
  return holds(direction, threshold, latest.value) ? 'HOLDS' : 'BROKEN';
}

/** What a state change means, if anything worth telling. */
export function transition(
  before: AssumptionState,
  after: AssumptionState,
): 'BROKE' | 'HOLDS_AGAIN' | null {
  if (after === 'BROKEN' && before !== 'BROKEN') return 'BROKE';
  if (before === 'BROKEN' && after === 'HOLDS') return 'HOLDS_AGAIN';
  return null;
}

const NUMBER = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 4 });

/** 34.6 "%" → "34.6%", 1520.5 "₦ per $" → "1,520.5 ₦ per $" (as the client shows it). */
export function valueWords(value: number, unit: string): string {
  return unit === '%'
    ? `${NUMBER.format(value)}%`
    : `${NUMBER.format(value)} ${unit}`;
}

/** "at or below 1,600 ₦ per $". */
export function boundWords(
  direction: AssumptionDirection,
  threshold: number,
  unit: string,
): string {
  const bound = direction === 'AT_MOST' ? 'at or below' : 'at or above';
  return `${bound} ${valueWords(threshold, unit)}`;
}

/** "Naira per US dollar stays at or below 1,600 ₦ per $". */
export function assumptionWords(a: {
  indicator: { name: string; unit: string };
  direction: AssumptionDirection;
  threshold: number;
}): string {
  return `${a.indicator.name} stays ${boundWords(a.direction, a.threshold, a.indicator.unit)}`;
}
