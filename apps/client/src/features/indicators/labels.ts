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
