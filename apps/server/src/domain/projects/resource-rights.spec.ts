import {
  DEFAULT_RULESET_CONFIG,
  describeRulesetChanges,
  projectRightsWords,
  routeResource,
} from '@sims/contracts';
import { parseRulesetConfig } from '../rulesets/ruleset-config.js';

const money = (n: number) => `₦${n / 1_000_000}m`;

/** Resource requests: the project's approver, then the MD/CEO (ADR-079). */
describe('project resource rights', () => {
  const rights = { approverMaxPct: 10, approverMaxAmount: 5_000_000 };

  it('keeps a request with the approver within both limits', () => {
    expect(
      routeResource(rights, { cost: 4_000_000, budget: 50_000_000 }, money),
    ).toEqual({
      level: 'APPROVER',
      reason:
        'It costs ₦4m (8% of the project’s budget), within the approver’s limit of 10% and ₦5m',
    });
    expect(routeResource(rights, { cost: null, budget: 0 }, money)).toEqual({
      level: 'APPROVER',
      reason: 'No cost is given',
    });
  });

  it('sends it to the MD/CEO past either limit', () => {
    expect(
      routeResource(rights, { cost: 6_000_000, budget: 100_000_000 }, money)
        .level,
    ).toBe('CEO');
    expect(
      routeResource(rights, { cost: 4_000_000, budget: 20_000_000 }, money),
    ).toEqual({
      level: 'CEO',
      reason:
        'It costs ₦4m (20% of the project’s budget), above the approver’s limit of 10% and ₦5m',
    });
  });

  it('with no budget yet, only an amount limit keeps it with the approver', () => {
    expect(
      routeResource(rights, { cost: 1_000_000, budget: 0 }, money).level,
    ).toBe('APPROVER');
    expect(
      routeResource(
        { approverMaxPct: 10, approverMaxAmount: null },
        { cost: 1_000_000, budget: 0 },
        money,
      ).level,
    ).toBe('CEO');
  });

  it('with no limits, the approver decides everything', () => {
    const open = { approverMaxPct: null, approverMaxAmount: null };
    expect(
      routeResource(open, { cost: 90_000_000, budget: 10_000_000 }, money)
        .level,
    ).toBe('APPROVER');
    expect(projectRightsWords(open, money)).toBe(
      'Project approver decides every request',
    );
  });

  it('defaults to 10% for rules saved before, and describes changes', () => {
    const { projectRights: _, ...older } = DEFAULT_RULESET_CONFIG;
    expect(parseRulesetConfig(older).projectRights).toEqual({
      approverMaxPct: 10,
      approverMaxAmount: null,
    });
    expect(projectRightsWords(rights, money)).toBe(
      'Project approver up to 10% and ₦5m of the project’s budget; MD/CEO above',
    );
    const after = structuredClone(DEFAULT_RULESET_CONFIG);
    after.projectRights.approverMaxPct = 15;
    expect(describeRulesetChanges(DEFAULT_RULESET_CONFIG, after)).toEqual([
      'Project resource requests: Project approver up to 10% of the project’s budget; MD/CEO above → Project approver up to 15% of the project’s budget; MD/CEO above',
    ]);
  });
});
