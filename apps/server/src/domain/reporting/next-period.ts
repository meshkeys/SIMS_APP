import type { CycleCadence, NextPeriod } from '@sims/contracts';

/**
 * The next reporting cycle to open (slice 56f): the period straight after the
 * last one, as long as the cadence says, and opening as many days into it as
 * the last one did — so a company that reports on the 8th keeps doing so.
 * With no cycle yet, the period that today falls in. Dates are "YYYY-MM-DD".
 */
export function suggestNextPeriod(
  cadence: CycleCadence,
  last: { startDate: string; endDate: string; opensOn: string | null } | null,
  today: string,
): NextPeriod {
  const { startDate, endDate } = last
    ? periodFrom(cadence, addDays(last.endDate, 1))
    : periodAround(cadence, today);
  const length = daysBetween(startDate, endDate) + 1;
  const offset =
    last?.opensOn !== null && last?.opensOn !== undefined
      ? Math.max(0, daysBetween(last.startDate, last.opensOn))
      : 0;
  return {
    cadence,
    name: periodName(cadence, startDate, endDate),
    startDate,
    endDate,
    // Never later than the day after the period ends.
    opensOn: addDays(startDate, Math.min(offset, length)),
  };
}

/** The period that starts on (or, for months and quarters, after) `from`. */
function periodFrom(cadence: CycleCadence, from: string) {
  if (cadence === 'FORTNIGHTLY')
    return { startDate: from, endDate: addDays(from, 13) };
  // A month or quarter starts on its first day: round up to the next one.
  const span = cadence === 'MONTHLY' ? 1 : 3;
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const day = Number(from.slice(8, 10));
  const aligned = (month - 1) % span === 0 && day === 1;
  if (!aligned) {
    month = Math.floor((month - 1) / span) * span + 1 + span;
    if (month > 12) {
      month -= 12;
      year += 1;
    }
  }
  return monthSpan(year, month, span);
}

/** The period `today` falls in: this month, this quarter, or the two weeks from this Monday. */
function periodAround(cadence: CycleCadence, today: string) {
  if (cadence === 'FORTNIGHTLY') {
    const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
    const monday = addDays(today, -weekday);
    return { startDate: monday, endDate: addDays(monday, 13) };
  }
  const span = cadence === 'MONTHLY' ? 1 : 3;
  const month = Number(today.slice(5, 7));
  return monthSpan(
    Number(today.slice(0, 4)),
    Math.floor((month - 1) / span) * span + 1,
    span,
  );
}

function monthSpan(year: number, firstMonth: number, span: number) {
  const lastMonth = firstMonth + span - 1;
  const lastDay = new Date(Date.UTC(year, lastMonth, 0)).getUTCDate();
  return {
    startDate: iso(year, firstMonth, 1),
    endDate: iso(year, lastMonth, lastDay),
  };
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "November 2026", "Q4 2026", or "2–15 Nov 2026" for two weeks. */
export function periodName(
  cadence: CycleCadence,
  startDate: string,
  endDate: string,
): string {
  const [y1, m1, d1] = parts(startDate);
  const [y2, m2, d2] = parts(endDate);
  if (cadence === 'MONTHLY') return `${LONG_MONTHS[m1 - 1]} ${y1}`;
  if (cadence === 'QUARTERLY') return `Q${Math.floor((m1 - 1) / 3) + 1} ${y1}`;
  if (y1 !== y2)
    return `${d1} ${MONTHS[m1 - 1]} ${y1} – ${d2} ${MONTHS[m2 - 1]} ${y2}`;
  if (m1 !== m2)
    return `${d1} ${MONTHS[m1 - 1]} – ${d2} ${MONTHS[m2 - 1]} ${y1}`;
  return `${d1}–${d2} ${MONTHS[m1 - 1]} ${y1}`;
}

const parts = (date: string) =>
  [
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)),
    Number(date.slice(8, 10)),
  ] as const;
const iso = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
const addDays = (date: string, days: number) =>
  new Date(new Date(`${date}T00:00:00Z`).getTime() + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
const daysBetween = (from: string, to: string) =>
  Math.round(
    (new Date(`${to}T00:00:00Z`).getTime() -
      new Date(`${from}T00:00:00Z`).getTime()) /
      86_400_000,
  );
