import {
  boardPeriodStart,
  describeRulesetChanges,
  parseRulesetConfig,
} from '@sims/contracts';
import { DEFAULT_RULESET_CONFIG } from './ruleset-config.js';

const base = DEFAULT_RULESET_CONFIG;

describe('describeRulesetChanges', () => {
  it('says nothing when nothing changed', () => {
    expect(describeRulesetChanges(base, structuredClone(base))).toEqual([]);
  });

  it('lists each changed setting in plain words', () => {
    const after = structuredClone(base);
    after.rag.greenMaxPpBehind = 6;
    after.healthModifiers.missedUpdateMakesUnknown = false;
    after.overrides.expiryDays = 45;
    after.overrides.minimumRole = 'CEO';
    after.impact.lowValueThresholdPct = 40;

    expect(describeRulesetChanges(base, after)).toEqual([
      'Green up to: 5 pp → 6 pp',
      'Missed update makes health Unknown: on → off',
      'Overrides expire after: 30 days → 45 days',
      'Who can override: Head of unit (executive sponsor) or above → MD/CEO or above',
      'Low-value threshold: 50% → 40%',
    ]);
  });

  it('describes ladder and cycle changes as a whole', () => {
    const after = structuredClone(base);
    after.escalation.levels[1]!.autoEscalateAfterDays = 10;
    after.reportingCycle.reminderDaysBeforeDue = [];
    const lines = describeRulesetChanges(base, after);
    expect(lines[0]).toMatch(
      /^Escalation ladder: .*L2 Executive sponsor \(Initiative sponsor, after 7 days\).* → .*L2 Executive sponsor \(Initiative sponsor, after 10 days\)/,
    );
    expect(lines[1]).toBe(
      'Reminders (working days before the deadline): 2, 0 → none',
    );
  });

  it('describes board oversight changes', () => {
    const after = structuredClone(base);
    after.oversight.boardReview = 'HALF_YEARLY';
    after.oversight.groupExecutivesMayIntervene = false;
    after.oversight.answerInterventionsWithinDays = 3;
    expect(describeRulesetChanges(base, after)).toEqual([
      'Board reviews: every quarter → every six months',
      'Group executives may intervene: yes → no',
      'Answer an intervention within: 7 days → 3 days',
    ]);
  });
});

describe('board oversight rules (slice 56e)', () => {
  it('gives rules stored before them the defaults', () => {
    const { oversight: _oversight, ...stored } = structuredClone(base);
    expect(parseRulesetConfig(stored).oversight).toEqual({
      boardReview: 'QUARTERLY',
      groupExecutivesMayIntervene: true,
      answerQuestionsWithinDays: 14,
      answerInterventionsWithinDays: 7,
    });
  });

  it('finds where the board period began', () => {
    expect(boardPeriodStart('2026-09-30', 'QUARTERLY')).toBe('2026-07-01');
    expect(boardPeriodStart('2026-08-31', 'QUARTERLY')).toBe('2026-07-01');
    expect(boardPeriodStart('2026-12-31', 'HALF_YEARLY')).toBe('2026-07-01');
    expect(boardPeriodStart('2026-03-31', 'HALF_YEARLY')).toBe('2026-01-01');
    expect(boardPeriodStart('2026-11-30', 'MONTHLY')).toBe('2026-11-01');
  });
});

describe('the reporting line (slice 56e2)', () => {
  it('gives rules stored before it the old order: Strategy Office, then sponsor', () => {
    const { reviewLine: _line, ...stored } = structuredClone(base);
    expect(parseRulesetConfig(stored).reviewLine).toEqual({
      lineManagerFirst: false,
      sponsorConfirms: true,
    });
  });

  it('describes its changes', () => {
    const after = structuredClone(base);
    after.reviewLine = { lineManagerFirst: true, sponsorConfirms: false };
    expect(describeRulesetChanges(base, after)).toEqual([
      'Line manager checks an update first: no → yes',
      'Sponsor confirms an update: yes → no',
    ]);
  });
});

describe('cycles every two weeks (slice 56f)', () => {
  it('impose no length: the Strategy Office decides (slice 56g)', () => {
    const config = structuredClone(base);
    config.reportingCycle.cadence = 'FORTNIGHTLY';
    expect(() => parseRulesetConfig(config)).not.toThrow();
    config.reportingCycle.reportIssueDay = 15;
    expect(() => parseRulesetConfig(config)).not.toThrow();
  });

  it('describe the cadence in plain words', () => {
    const after = structuredClone(base);
    after.reportingCycle.cadence = 'FORTNIGHTLY';
    expect(describeRulesetChanges(base, after)[0]).toMatch(
      /^Reporting cycle: every month; .* → every two weeks; /,
    );
  });
});
