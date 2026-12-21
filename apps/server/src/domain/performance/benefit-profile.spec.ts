import { describe, expect, it } from 'vitest';
import {
  changesExpected,
  isQuarterEnd,
  profileTotals,
  quarterEndOf,
  quarterEndsBetween,
  quarterLabel,
} from './benefit-profile.js';

describe('benefit quarters', () => {
  it('knows quarter ends and labels', () => {
    expect(isQuarterEnd('2026-09-30')).toBe(true);
    expect(isQuarterEnd('2026-09-29')).toBe(false);
    expect(quarterEndOf('2026-10-16')).toBe('2026-12-31');
    expect(quarterLabel('2027-03-31')).toBe('Q1 2027');
  });

  it('lists every quarter of a plan', () => {
    expect(quarterEndsBetween('2026-01-01', '2027-06-30')).toEqual([
      '2026-03-31',
      '2026-06-30',
      '2026-09-30',
      '2026-12-31',
      '2027-03-31',
      '2027-06-30',
    ]);
    expect(quarterEndsBetween('2026-05-10', '2026-05-20')).toEqual([
      '2026-06-30',
    ]);
  });
});

describe('profileTotals', () => {
  it('adds expected, counts re-forecast quarters at their forecast', () => {
    expect(
      profileTotals([
        { periodEnd: '2026-09-30', expected: 50, forecast: null },
        { periodEnd: '2026-12-31', expected: 100, forecast: 80 },
        { periodEnd: '2027-03-31', expected: 0, forecast: 20 },
      ]),
    ).toEqual({ expected: 150, forecast: 150, expectedBy: '2026-12-31' });
    expect(profileTotals([])).toEqual({
      expected: 0,
      forecast: 0,
      expectedBy: null,
    });
  });
});

describe('changesExpected', () => {
  const current = [
    { periodEnd: '2026-09-30', expected: 50, forecast: null },
    { periodEnd: '2026-12-31', expected: 100, forecast: null },
  ];

  it('ignores forecasts and zero rows', () => {
    expect(
      changesExpected(current, [
        { periodEnd: '2026-09-30', expected: 50, forecast: 40 },
        { periodEnd: '2026-12-31', expected: 100, forecast: 90 },
        { periodEnd: '2027-03-31', expected: 0, forecast: 30 },
      ]),
    ).toBe(false);
  });

  it('sees changed, added and removed expected amounts', () => {
    expect(
      changesExpected(current, [
        { periodEnd: '2026-09-30', expected: 60, forecast: null },
        { periodEnd: '2026-12-31', expected: 100, forecast: null },
      ]),
    ).toBe(true);
    expect(changesExpected(current, current.slice(0, 1))).toBe(true);
    expect(
      changesExpected(current, [
        ...current,
        { periodEnd: '2027-03-31', expected: 10, forecast: null },
      ]),
    ).toBe(true);
  });
});
