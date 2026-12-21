/**
 * When an organisation's reminders are due (ADR-043). Pure: the timer
 * passes the clock and what it read; this says which runs to claim.
 */

export interface LocalClock {
  /** "2026-12-21" in the organisation's time zone. */
  date: string;
  /** 1 = Monday … 7 = Sunday. */
  weekday: number;
  hour: number;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** The organisation's local date, weekday and hour at `now`. */
export function localClock(now: Date, timeZone: string): LocalClock {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
  } catch {
    // An unknown zone is treated as UTC rather than stopping every reminder.
    return localClock(now, 'UTC');
  }
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    weekday: WEEKDAYS.indexOf(get('weekday')) + 1,
    hour: Number(get('hour')),
  };
}

/** "2026-12-21" plus `days`. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Which runs are due now. The daily run goes out once a day from the set
 * hour; the weekly run once a week from the set day and hour. A run missed
 * while the app was asleep goes out when it wakes: the daily one the same
 * day, the weekly one any later day of that week.
 */
export function dueRuns(input: {
  clock: LocalClock;
  /** 1 = Monday … 7 = Sunday. */
  day: number;
  hour: number;
  dailyOn: string | null;
  weeklyOn: string | null;
}): { daily: string | null; weekly: string | null } {
  const { clock } = input;
  const daily =
    clock.hour >= input.hour && (input.dailyOn ?? '') < clock.date
      ? clock.date
      : null;
  const reached =
    clock.weekday > input.day ||
    (clock.weekday === input.day && clock.hour >= input.hour);
  const weekStart = reached
    ? addDays(clock.date, input.day - clock.weekday)
    : null;
  const weekly =
    weekStart && (input.weeklyOn ?? '') < weekStart ? weekStart : null;
  return { daily, weekly };
}
