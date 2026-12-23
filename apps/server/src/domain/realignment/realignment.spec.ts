import type { RealignmentSignals } from '@sims/contracts';
import {
  attentionRank,
  decisionWords,
  statusAfter,
  suggestedTitle,
} from './realignment.js';

const signals = (s: Partial<RealignmentSignals> = {}): RealignmentSignals => ({
  health: 'GREEN',
  verifiedProgress: 50,
  plannedProgress: 50,
  earlyWarnings: [],
  brokenAssumptions: [],
  ...s,
});

describe('realignment review', () => {
  it('names the review after the calendar quarter', () => {
    expect(suggestedTitle('2026-12-23')).toBe('Q4 2026 review');
    expect(suggestedTitle('2027-01-02')).toBe('Q1 2027 review');
    expect(suggestedTitle('2027-06-30')).toBe('Q2 2027 review');
  });

  it('puts what needs attention first', () => {
    const ranks = [
      attentionRank('ACTIVE', signals()),
      attentionRank('ACTIVE', signals({ health: 'AMBER' })),
      attentionRank(
        'ACTIVE',
        signals({
          earlyWarnings: [{ kind: 'STALLED', detail: 'x', date: null }],
        }),
      ),
      attentionRank('ACTIVE', signals({ brokenAssumptions: ['x'] })),
      attentionRank(
        'ACTIVE',
        signals({
          earlyWarnings: [{ kind: 'HEADING_FOR_RED', detail: 'x', date: null }],
        }),
      ),
      attentionRank('ACTIVE', signals({ health: 'RED' })),
      attentionRank('ON_HOLD', signals({ health: 'RED' })),
    ];
    expect(ranks).toEqual([10, 6, 4, 2, 2, 0, 1]);
  });

  it('pauses, stops and resumes through the lifecycle', () => {
    expect(statusAfter('ACTIVE', 'CONTINUE')).toBeNull();
    expect(statusAfter('ACTIVE', 'SPEED_UP')).toBeNull();
    expect(statusAfter('ACTIVE', 'PAUSE')).toBe('ON_HOLD');
    expect(statusAfter('ACTIVE', 'STOP')).toBe('CANCELLED');
    expect(statusAfter('ON_HOLD', 'CONTINUE')).toBe('ACTIVE');
    expect(statusAfter('ON_HOLD', 'SPEED_UP')).toBe('ACTIVE');
    expect(statusAfter('ON_HOLD', 'PAUSE')).toBeNull();
    expect(statusAfter('ON_HOLD', 'STOP')).toBe('CANCELLED');
  });

  it('tells the owner what was decided and why', () => {
    expect(
      decisionWords({
        title: 'Q1 2027 review',
        decision: 'PAUSE',
        reason: 'funding moved to DIG-004',
        priorityBefore: 2,
        priority: 3,
      }),
    ).toBe(
      'Q1 2027 review decided to pause it (funding moved to DIG-004); priority 2 → 3',
    );
    expect(
      decisionWords({
        title: 'Q1 2027 review',
        decision: 'CONTINUE',
        reason: null,
        priorityBefore: 2,
        priority: 2,
      }),
    ).toBe('Q1 2027 review decided to continue');
  });
});
