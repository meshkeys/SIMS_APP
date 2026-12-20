import type { OnboardingState } from '@sims/contracts';
import type { FormEvent } from 'react';

/**
 * The wizard's steps, in order: the organisation, where it is going, the
 * pillars it is built around, and the heads of unit who take it from there.
 */
export const STEPS = [
  {
    key: 'organisation',
    title: 'Organisation',
    note: 'Name, sector, currency',
  },
  { key: 'vision', title: 'Vision', note: 'Where you are going' },
  {
    key: 'pillars',
    title: 'Strategic pillars',
    note: 'The big areas of focus',
  },
  { key: 'team', title: 'Your team', note: 'Invite the heads of unit' },
] as const;
export type StepNumber = 1 | 2 | 3 | 4;

/** After go-live only the vision and pillars reopen; the rest live in Administration. */
export const LIVE_STEPS: readonly StepNumber[] = [2, 3];

/** The workspace is live: the wizard is being revisited to update the strategy. */
export const isLive = (state: OnboardingState) => state.status === 'ACTIVE';

/** Where to resume: the step after the last one saved. */
export const resumeStep = (state: OnboardingState): StepNumber =>
  Math.min(STEPS.length, Math.max(1, state.step + 1)) as StepNumber;

/** What to do once a step is saved: go on, or stop for now. */
export type Intent = 'continue' | 'later';

/** Which footer button submitted the form. */
export function intentOf(event: FormEvent): Intent {
  const submitter = (event.nativeEvent as SubmitEvent).submitter;
  return submitter instanceof HTMLButtonElement && submitter.value === 'later'
    ? 'later'
    : 'continue';
}

/** Props every step receives. */
export interface StepProps {
  state: OnboardingState;
  /** Called with the saved state; the wizard moves on or stops. */
  onSaved: (state: OnboardingState, intent: Intent) => void;
  onBack?: () => void;
}

/** "Strategic objective" → "Strategic objectives"; "Priority" → "Priorities". */
export function pluralise(label: string): string {
  const text = label.trim();
  if (/[^aeiou]y$/i.test(text)) return `${text.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/i.test(text)) return `${text}es`;
  return `${text}s`;
}

/**
 * A level's name is the word for all its items: never one item's title, or
 * numbered, or every pillar is labelled as if it belonged to the first.
 * The server refuses the same (NAME_IS_AN_ITEM, NAME_HAS_NUMBER).
 */
export function levelNameProblem(
  name: string,
  itemTitles: readonly string[],
): string | undefined {
  const text = name.trim().toLowerCase();
  if (!text) return undefined;
  if (itemTitles.some((title) => title.trim().toLowerCase() === text)) {
    return `“${name.trim()}” is one of your pillars. Use the word for all of them, e.g. “Theme”.`;
  }
  if (/\d\s*$/.test(text)) {
    return 'Leave the number out: each one is numbered for you.';
  }
  return undefined;
}

/** Field errors from a zod result, keyed by dotted path ("levels.0.label"). */
export function issuesByPath(
  issues: readonly { path: PropertyKey[]; message: string }[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const path = issue.path.map(String).join('.');
    errors[path] ??= issue.message;
  }
  return errors;
}

/**
 * The first plan's period until one is chosen: three financial years from
 * the start of the current one (as the server would).
 */
export function defaultPeriod(
  fiscalYearStartMonth: number,
  today = new Date(),
) {
  const month = fiscalYearStartMonth - 1;
  const year =
    today.getMonth() >= month ? today.getFullYear() : today.getFullYear() - 1;
  const pad = (n: number) => String(n).padStart(2, '0');
  const end = new Date(Date.UTC(year + 3, month, 0));
  return {
    name: `Strategic plan ${year}–${end.getUTCFullYear()}`,
    startDate: `${year}-${pad(month + 1)}-01`,
    endDate: end.toISOString().slice(0, 10),
  };
}
