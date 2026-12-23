import {
  DEFAULT_DECISION_RIGHTS,
  type DecisionRights,
  decisionRightsWords,
  describeRulesetChanges,
  routeChange,
} from '@sims/contracts';
import {
  DEFAULT_RULESET_CONFIG,
  parseRulesetConfig,
} from '../rulesets/ruleset-config.js';

const money = (n: number) => `₦${n / 1_000_000}m`;
const rights: DecisionRights = {
  budget: {
    sponsorMaxPct: 10,
    sponsorMaxAmount: 50_000_000,
    ceoMaxPct: 25,
    ceoMaxAmount: null,
  },
  dates: { sponsorMaxDays: 30, ceoMaxDays: 90 },
  scope: 'CEO',
};
const budget = (before: number | null, after: number | null) =>
  routeChange(rights, { kind: 'BUDGET', before, after }, money);
const dates = (endBefore: string | null, endAfter: string | null) =>
  routeChange(rights, { kind: 'DATES', endBefore, endAfter }, money);

describe('decision rights (ADR-063)', () => {
  it('keeps a small rise with the sponsor, within both the share and the amount', () => {
    expect(budget(400_000_000, 440_000_000)).toEqual({
      level: 'SPONSOR',
      reason:
        "The budget rises by ₦40m (10%), within the sponsor's limit of 10% and ₦50m",
    });
  });

  it('sends a rise over either sponsor limit to the MD/CEO, and beyond the MD/CEO to the Board', () => {
    // 6% but ₦60m: over the sponsor's amount.
    expect(budget(1_000_000_000, 1_060_000_000)).toMatchObject({
      level: 'CEO',
      reason:
        "The budget rises by ₦60m (6%), above the sponsor's limit of 10% and ₦50m",
    });
    expect(budget(100_000_000, 130_000_000)).toMatchObject({
      level: 'BOARD',
      reason: "The budget rises by ₦30m (30%), above the MD/CEO's limit of 25%",
    });
  });

  it('leaves cuts with the sponsor', () => {
    expect(budget(100_000_000, 60_000_000).level).toBe('SPONSOR');
  });

  it('judges a first budget by amount only', () => {
    expect(budget(null, 40_000_000)).toMatchObject({
      level: 'SPONSOR',
      reason:
        "A budget of ₦40m is set where there was none, so only an amount limit applies, within the sponsor's limit of 10% and ₦50m",
    });
    // The MD/CEO has only a share limit, so a first budget above ₦50m goes to the Board.
    expect(budget(null, 80_000_000).level).toBe('BOARD');
  });

  it('routes date moves by days later, at the limit staying below', () => {
    expect(dates('2026-12-31', '2026-12-01').level).toBe('SPONSOR');
    expect(dates('2026-12-31', '2027-01-30').level).toBe('SPONSOR');
    expect(dates('2026-12-31', '2027-01-31').level).toBe('CEO');
    expect(dates('2026-12-31', '2027-03-31')).toMatchObject({ level: 'CEO' });
    expect(dates('2026-12-31', '2027-04-01')).toMatchObject({
      level: 'BOARD',
      reason:
        "The end date moves 91 days later, more than the MD/CEO's 90 days",
    });
  });

  it('with no MD/CEO limit, never goes to the Board', () => {
    const open = {
      ...rights,
      dates: { sponsorMaxDays: 30, ceoMaxDays: null },
    };
    expect(
      routeChange(
        open,
        { kind: 'DATES', endBefore: '2026-01-01', endAfter: '2030-01-01' },
        money,
      ).level,
    ).toBe('CEO');
  });

  it('sends scope to the level chosen', () => {
    expect(routeChange(rights, { kind: 'SCOPE' }, money)).toEqual({
      level: 'CEO',
      reason: 'Scope changes go to the MD/CEO',
    });
  });

  it('gives stored rules from before decision rights the defaults', () => {
    const { decisionRights: _omitted, ...older } = DEFAULT_RULESET_CONFIG;
    expect(parseRulesetConfig(older).decisionRights).toEqual(
      DEFAULT_DECISION_RIGHTS,
    );
  });

  it('refuses an MD/CEO limit below the sponsor', () => {
    expect(() =>
      parseRulesetConfig({
        ...DEFAULT_RULESET_CONFIG,
        decisionRights: {
          ...DEFAULT_DECISION_RIGHTS,
          dates: { sponsorMaxDays: 60, ceoMaxDays: 30 },
        },
      }),
    ).toThrow("The MD/CEO's limit must be at least the sponsor's");
  });

  it('describes the rights, and changes to them, in words', () => {
    expect(decisionRightsWords(rights, money)).toEqual({
      budget: 'Sponsor up to 10% and ₦50m; MD/CEO up to 25%, Board above',
      dates: 'Sponsor up to 30 days later; MD/CEO up to 90 days, Board above',
      scope: 'MD/CEO',
    });
    const after = structuredClone(DEFAULT_RULESET_CONFIG);
    after.decisionRights.scope = 'BOARD';
    expect(describeRulesetChanges(DEFAULT_RULESET_CONFIG, after)).toEqual([
      'Scope changes: Executive sponsor → Board',
    ]);
  });
});
