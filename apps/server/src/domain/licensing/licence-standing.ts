import type { LicenceTerms } from './licence-codec.js';

/** Days an install runs without a licence, from the day it first started. */
export const TRIAL_DAYS = 30;
/** Administrators are told this many days before a licence ends. */
export const RENEWAL_NOTICE_DAYS = 30;
/** After the last day, everything keeps working this many days, with a warning to everyone. */
export const GRACE_DAYS = 14;

/**
 * - TRIAL: no licence yet, within the trial.
 * - ACTIVE: licensed.
 * - ENDING_SOON: licensed, ends within RENEWAL_NOTICE_DAYS.
 * - GRACE: ended, within GRACE_DAYS: still works, everyone is warned.
 * - LOCKED: the trial or the grace period is over: read-only until a licence is installed.
 */
export type LicenceState =
  'TRIAL' | 'ACTIVE' | 'ENDING_SOON' | 'GRACE' | 'LOCKED';

export interface LicenceStanding {
  state: LicenceState;
  /** Nothing can be changed; signing in and installing a licence still work. */
  readOnly: boolean;
  /** Last working day of the trial or licence; null = never ends. */
  endsOn: string | null;
  /** Days from today to endsOn (0 = ends today, negative = ended); null when it never ends. */
  daysLeft: number | null;
  /** The first read-only day, when one is coming; null otherwise. */
  readOnlyFrom: string | null;
}

const DAY_MS = 86_400_000;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

/** Today's calendar day in UTC: licences end at the same moment everywhere. */
export const utcDay = (now: Date) => now.toISOString().slice(0, 10);

/**
 * Where an install stands, from its licence (null = none, or one that does
 * not check out) and the day it first started.
 */
export function licenceStanding(
  terms: LicenceTerms | null,
  installedOn: string,
  today: string,
): LicenceStanding {
  if (!terms) {
    // A start in the future (a clock set wrong) never lengthens the trial.
    const startedOn = installedOn > today ? today : installedOn;
    const endsOn = addDays(startedOn, TRIAL_DAYS - 1);
    const daysLeft = dayNumber(endsOn) - dayNumber(today);
    const locked = daysLeft < 0;
    return {
      state: locked ? 'LOCKED' : 'TRIAL',
      readOnly: locked,
      endsOn,
      daysLeft,
      readOnlyFrom: addDays(endsOn, 1),
    };
  }
  if (terms.expiresOn === null) {
    return {
      state: 'ACTIVE',
      readOnly: false,
      endsOn: null,
      daysLeft: null,
      readOnlyFrom: null,
    };
  }
  const daysLeft = dayNumber(terms.expiresOn) - dayNumber(today);
  const readOnlyFrom = addDays(terms.expiresOn, GRACE_DAYS + 1);
  const state: LicenceState =
    daysLeft >= RENEWAL_NOTICE_DAYS
      ? 'ACTIVE'
      : daysLeft >= 0
        ? 'ENDING_SOON'
        : daysLeft >= -GRACE_DAYS
          ? 'GRACE'
          : 'LOCKED';
  return {
    state,
    readOnly: state === 'LOCKED',
    endsOn: terms.expiresOn,
    daysLeft,
    readOnlyFrom,
  };
}
