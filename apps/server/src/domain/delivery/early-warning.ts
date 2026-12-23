/**
 * Early warning of slipping work (slice 51e, ADR-060): signs that an active
 * initiative still Green or Amber is heading for trouble, read from its
 * progress history, milestones and tasks. Health says where it is; this says
 * where it is going. Pure: the loader gathers the facts.
 */
import type {
  EarlyWarning,
  EarlyWarningKind,
  Health,
  InitiativeStatus,
} from '@sims/contracts';

/** How far back the pace and the trend are read. */
export const LOOKBACK_DAYS = 90;
/** The shortest stretch a pace or a trend is read from. */
export const MIN_SPAN_DAYS = 28;
/** Warn when, at this pace, the gap reaches Red within this many days. */
export const RED_HORIZON_DAYS = 60;
/** Warn when, at this pace, it finishes this many days or more after its end date. */
export const LATE_FINISH_DAYS = 30;
/** A milestone due within this many days … */
export const MILESTONE_SOON_DAYS = 21;
/** … and less than this share done is slipping. */
export const MILESTONE_SOON_DONE_BELOW = 50;
/** A task moved this many times or more. */
export const TASK_MOVES = 2;

export interface EarlyWarningFacts {
  /** YYYY-MM-DD. */
  today: string;
  status: InitiativeStatus;
  health: Health;
  /** Red beyond this many percentage points behind plan (the ruleset). */
  amberMaxPpBehind: number;
  /** Planned and verified progress by date, any order; today's figures included. */
  history: { asOf: string; planned: number; verified: number }[];
  baselineEnd: string | null;
  milestones: {
    title: string;
    isCritical: boolean;
    baselineDate: string;
    forecastDate: string | null;
    verified: number;
    complete: boolean;
  }[];
  /** Open plan tasks whose due date has moved TASK_MOVES times or more. */
  tasksMovedOften: number;
}

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;
const between = (from: string, to: string) =>
  Math.round(dayNumber(to) - dayNumber(from));
const addDays = (iso: string, days: number) =>
  new Date((dayNumber(iso) + days) * DAY_MS).toISOString().slice(0, 10);

const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const MONTH = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const day = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));
const month = (iso: string) => MONTH.format(new Date(`${iso}T00:00:00Z`));
const pp = (n: number) => `${Number(n.toFixed(1))} pp`;
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;
const lateness = (days: number) =>
  days >= 60
    ? plural(Math.round(days / 30), 'month')
    : days >= 14
      ? plural(Math.round(days / 7), 'week')
      : plural(days, 'day');

/** The order warnings are shown in: the most serious first. */
export const EARLY_WARNING_ORDER: readonly EarlyWarningKind[] = [
  'HEADING_FOR_RED',
  'MILESTONE_SLIPPING',
  'STALLED',
  'FINISHING_LATE',
  'DATES_KEEP_MOVING',
];

/**
 * Every early warning for one initiative, most serious first. None for work
 * not active, already Red (it is acted on as Red) or Unknown (its figures
 * are stale, which health already says).
 */
export function earlyWarnings(facts: EarlyWarningFacts): EarlyWarning[] {
  if (facts.status !== 'ACTIVE') return [];
  if (facts.health !== 'GREEN' && facts.health !== 'AMBER') return [];
  const out: EarlyWarning[] = [];
  const { today } = facts;

  // Progress over the last LOOKBACK_DAYS, oldest first; the newest is now.
  const points = [...facts.history]
    .filter((p) => p.asOf <= today && between(p.asOf, today) <= LOOKBACK_DAYS)
    .sort((a, b) => a.asOf.localeCompare(b.asOf));
  const now = points.at(-1);
  const then = points[0];
  const span = now && then ? between(then.asOf, now.asOf) : 0;

  if (now && then && span >= MIN_SPAN_DAYS) {
    const gapNow = now.planned - now.verified;
    const gapThen = then.planned - then.verified;
    const widening = (gapNow - gapThen) / span; // pp a day
    const gained = now.verified - then.verified;

    // Heading for Red: the gap grows, and reaches the Red line soon.
    if (widening > 0 && gapNow <= facts.amberMaxPpBehind) {
      const days = Math.ceil((facts.amberMaxPpBehind - gapNow) / widening);
      if (days <= RED_HORIZON_DAYS) {
        const date = addDays(today, Math.max(days, 1));
        out.push({
          kind: 'HEADING_FOR_RED',
          detail: `Falling further behind plan by about ${pp(widening * 30)} a month: at this pace it turns Red around ${day(date)}`,
          date,
        });
      }
    }

    // Stalled: verified progress has not moved, for weeks, while the plan
    // kept going. Counted from when it last reached today's figure.
    const since = points.find((p) => p.verified >= now.verified)!;
    const stalled =
      now.verified < 100 &&
      between(since.asOf, today) >= MIN_SPAN_DAYS &&
      now.planned > since.planned;
    if (stalled)
      out.push({
        kind: 'STALLED',
        detail: `No verified progress since ${day(since.asOf)}, though ${pp(now.planned - since.planned)} more was planned`,
        date: since.asOf,
      });

    // Finishing late: behind plan, and at the pace of verified progress the
    // end moves out. Work ahead of plan is left alone: its pace may rise.
    if (
      !stalled &&
      gained > 0 &&
      now.verified < now.planned &&
      facts.baselineEnd
    ) {
      const finish = addDays(
        today,
        Math.ceil((100 - now.verified) / (gained / span)),
      );
      const late = between(facts.baselineEnd, finish);
      if (late >= LATE_FINISH_DAYS)
        out.push({
          kind: 'FINISHING_LATE',
          detail: `At the current pace it finishes around ${month(finish)}, ${lateness(late)} after its end date of ${day(facts.baselineEnd)}`,
          date: finish,
        });
    }
  }

  // Milestones: overdue, forecast late by the owner, or due soon and far from done.
  const slipping = facts.milestones
    .filter((m) => !m.complete)
    .map((m) => {
      const forecastLate =
        m.forecastDate && m.forecastDate > m.baselineDate
          ? between(m.baselineDate, m.forecastDate)
          : 0;
      const dueIn = between(today, m.baselineDate);
      const soonAndBehind =
        dueIn >= 0 &&
        dueIn <= MILESTONE_SOON_DAYS &&
        m.verified < MILESTONE_SOON_DONE_BELOW;
      const overdue = (m.forecastDate ?? m.baselineDate) < today;
      return { ...m, forecastLate, dueIn, soonAndBehind, overdue };
    })
    .filter((m) => m.overdue || m.forecastLate > 0 || m.soonAndBehind)
    // Critical first (an overdue one turns the initiative Red), then the nearest.
    .sort(
      (a, b) =>
        Number(b.isCritical) - Number(a.isCritical) ||
        a.baselineDate.localeCompare(b.baselineDate),
    );
  const first = slipping[0];
  if (first) {
    const name = `${first.isCritical ? 'Critical milestone' : 'Milestone'} “${first.title}”`;
    const expected = first.forecastDate ?? first.baselineDate;
    const why =
      first.overdue
        ? `is ${lateness(between(expected, today))} overdue and not done (${first.forecastDate && first.forecastDate !== first.baselineDate ? `forecast ${day(first.forecastDate)}, ` : ''}due ${day(first.baselineDate)})`
        : first.forecastLate > 0
        ? first.baselineDate < today
          ? `was due ${day(first.baselineDate)}; now forecast for ${day(first.forecastDate!)}`
          : `is forecast ${lateness(first.forecastLate)} late (due ${day(first.baselineDate)})`
        : `is due ${first.dueIn === 0 ? 'today' : `in ${plural(first.dueIn, 'day')}`} and is ${Math.round(first.verified)}% done`;
    const others = slipping.length - 1;
    const more =
      others > 0
        ? ` (and ${others} more ${others === 1 ? 'milestone' : 'milestones'})`
        : '';
    out.push({
      kind: 'MILESTONE_SLIPPING',
      detail: `${name} ${why}${more}`,
      date: first.baselineDate,
    });
  }

  if (facts.tasksMovedOften > 0)
    out.push({
      kind: 'DATES_KEEP_MOVING',
      detail: `${plural(facts.tasksMovedOften, 'open task has', 'open tasks have')} had ${facts.tasksMovedOften === 1 ? 'its' : 'their'} due date moved ${TASK_MOVES} or more times`,
      date: null,
    });

  return out.sort(
    (a, b) =>
      EARLY_WARNING_ORDER.indexOf(a.kind) - EARLY_WARNING_ORDER.indexOf(b.kind),
  );
}
