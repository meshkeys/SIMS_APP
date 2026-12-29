import {
  DECISION_LEVEL_LABELS,
  DECISION_LEVEL_WORDS,
  type DecisionLevel,
  type DecisionRights,
  type ProjectDecisionLevel,
  type ProjectRights,
} from './rulesets.js';

/** What a change request alters, measured for the decision rights. */
export type ChangeMeasure =
  | { kind: 'BUDGET'; before: number | null; after: number | null }
  | { kind: 'DATES'; endBefore: string | null; endAfter: string | null }
  | { kind: 'SCOPE' };

export interface RightsRoute {
  level: DecisionLevel;
  /** Why it goes there, in plain words. */
  reason: string;
}

const DAY = 86_400_000;
const pct = (n: number) => `${Number(n.toFixed(1))}%`;
const dayWords = (n: number) => (n === 1 ? '1 day' : `${n} days`);

/** "10% and ₦50m", "10%", "₦50m". */
function limitWords(
  maxPct: number | null,
  maxAmount: number | null,
  money: (value: number) => string,
): string {
  return [
    maxPct === null ? null : pct(maxPct),
    maxAmount === null ? null : money(maxAmount),
  ]
    .filter(Boolean)
    .join(' and ');
}

/** Days the end date moves later (0 when earlier, unchanged or unknown). */
export function slipDays(before: string | null, after: string | null): number {
  if (!before || !after) return 0;
  return Math.max(
    0,
    Math.round(
      (Date.parse(`${after}T00:00:00Z`) - Date.parse(`${before}T00:00:00Z`)) /
        DAY,
    ),
  );
}

/**
 * Who approves a change under the organisation's decision rights (ADR-063):
 * the lowest level whose limits the change stays within. A rise in budget is
 * measured both as a share of the baseline and as an amount, and must be
 * within both of a level's limits; moving the end date later is measured in
 * days. Cuts, earlier dates and milestone changes that keep the end date stay
 * with the sponsor.
 */
export function routeChange(
  rights: DecisionRights,
  measure: ChangeMeasure,
  money: (value: number) => string,
): RightsRoute {
  const route = (level: DecisionLevel, reason: string): RightsRoute => ({
    level,
    reason,
  });

  if (measure.kind === 'SCOPE') {
    return route(
      rights.scope,
      `Scope changes go to the ${DECISION_LEVEL_WORDS[rights.scope]}`,
    );
  }

  if (measure.kind === 'DATES') {
    const days = slipDays(measure.endBefore, measure.endAfter);
    const { sponsorMaxDays, ceoMaxDays } = rights.dates;
    if (days === 0) {
      return route('SPONSOR', 'The end date does not move later');
    }
    const moves = `The end date moves ${dayWords(days)} later`;
    if (days <= sponsorMaxDays) {
      return route(
        'SPONSOR',
        `${moves}, within the sponsor's ${dayWords(sponsorMaxDays)}`,
      );
    }
    if (ceoMaxDays === null || days <= ceoMaxDays) {
      return route(
        'CEO',
        `${moves}, more than the sponsor's ${dayWords(sponsorMaxDays)}`,
      );
    }
    return route(
      'BOARD',
      `${moves}, more than the MD/CEO's ${dayWords(ceoMaxDays)}`,
    );
  }

  const before = measure.before ?? 0;
  const after = measure.after ?? 0;
  const rise = after - before;
  if (rise <= 0) {
    return route('SPONSOR', 'The budget does not rise');
  }
  const share = before > 0 ? (rise / before) * 100 : null;
  const rises =
    share === null
      ? `A budget of ${money(rise)} is set where there was none, so only an amount limit applies`
      : `The budget rises by ${money(rise)} (${pct(share)})`;
  const b = rights.budget;
  const within = (maxPct: number | null, maxAmount: number | null) => {
    // With no baseline a share cannot be measured: only an amount limit can clear it.
    const pctOk =
      maxPct === null ||
      (share === null ? maxAmount !== null : share <= maxPct);
    return pctOk && (maxAmount === null || rise <= maxAmount);
  };
  const limit = (maxPct: number | null, maxAmount: number | null) =>
    limitWords(maxPct, maxAmount, money);

  if (within(b.sponsorMaxPct, b.sponsorMaxAmount)) {
    return route(
      'SPONSOR',
      `${rises}, within the sponsor's limit of ${limit(b.sponsorMaxPct, b.sponsorMaxAmount)}`,
    );
  }
  if (within(b.ceoMaxPct, b.ceoMaxAmount)) {
    return route(
      'CEO',
      `${rises}, above the sponsor's limit of ${limit(b.sponsorMaxPct, b.sponsorMaxAmount)}`,
    );
  }
  return route(
    'BOARD',
    `${rises}, above the MD/CEO's limit of ${limit(b.ceoMaxPct, b.ceoMaxAmount)}`,
  );
}

/** The rights in a sentence each, for the Administration screen and rule changes. */
export function decisionRightsWords(
  rights: DecisionRights,
  money: (value: number) => string,
): { budget: string; dates: string; scope: string } {
  const b = rights.budget;
  const cap = (maxPct: number | null, maxAmount: number | null) =>
    limitWords(maxPct, maxAmount, money);
  const ceoBudget =
    b.ceoMaxPct === null && b.ceoMaxAmount === null
      ? 'MD/CEO above that'
      : `MD/CEO up to ${cap(b.ceoMaxPct, b.ceoMaxAmount)}, Board above`;
  const d = rights.dates;
  return {
    budget: `Sponsor up to ${cap(b.sponsorMaxPct, b.sponsorMaxAmount)}; ${ceoBudget}`,
    dates: `Sponsor up to ${dayWords(d.sponsorMaxDays)} later; ${
      d.ceoMaxDays === null
        ? 'MD/CEO above that'
        : `MD/CEO up to ${dayWords(d.ceoMaxDays)}, Board above`
    }`,
    scope: DECISION_LEVEL_LABELS[rights.scope],
  };
}

/**
 * Who approves a project's resource request (slice 51i, ADR-079): the
 * project's approver while its cost stays within both the amount and the
 * share of the project's budget, else the MD/CEO. A request with no cost
 * stays with the approver; on a project with no budget a share cannot be
 * measured, so only an amount limit can keep it with the approver.
 */
export function routeResource(
  rights: ProjectRights,
  measure: { cost: number | null; budget: number },
  money: (value: number) => string,
): { level: ProjectDecisionLevel; reason: string } {
  const { cost, budget } = measure;
  if (cost === null || cost <= 0)
    return { level: 'APPROVER', reason: 'No cost is given' };
  const share = budget > 0 ? (cost / budget) * 100 : null;
  const costs =
    share === null
      ? `It costs ${money(cost)} and the project has no budget yet, so only an amount limit applies`
      : `It costs ${money(cost)} (${pct(share)} of the project’s budget)`;
  const { approverMaxPct: maxPct, approverMaxAmount: maxAmount } = rights;
  const pctOk =
    maxPct === null || (share === null ? maxAmount !== null : share <= maxPct);
  const limit = limitWords(maxPct, maxAmount, money);
  if (pctOk && (maxAmount === null || cost <= maxAmount))
    return {
      level: 'APPROVER',
      reason: limit
        ? `${costs}, within the approver’s limit of ${limit}`
        : costs,
    };
  return {
    level: 'CEO',
    reason: `${costs}, above the approver’s limit of ${limit}`,
  };
}

/** The project rights in a sentence, for Administration and rule changes. */
export function projectRightsWords(
  rights: ProjectRights,
  money: (value: number) => string,
): string {
  const limit = limitWords(
    rights.approverMaxPct,
    rights.approverMaxAmount,
    money,
  );
  return limit
    ? `Project approver up to ${limit} of the project’s budget; MD/CEO above`
    : 'Project approver decides every request';
}
