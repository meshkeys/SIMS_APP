import { periodName, suggestNextPeriod } from './next-period.js';

const OCTOBER = {
  startDate: '2026-10-01',
  endDate: '2026-10-31',
  opensOn: '2026-10-08',
};

describe('the next reporting cycle (slice 56f)', () => {
  it('follows a month with the next month, opening as far into it', () => {
    expect(suggestNextPeriod('MONTHLY', OCTOBER, '2026-11-02')).toEqual({
      cadence: 'MONTHLY',
      name: 'November 2026',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      opensOn: '2026-11-08',
    });
  });

  it('crosses the year', () => {
    const december = {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      opensOn: '2026-12-08',
    };
    expect(suggestNextPeriod('MONTHLY', december, '2027-01-04')).toMatchObject({
      name: 'January 2027',
      startDate: '2027-01-01',
      endDate: '2027-01-31',
    });
    expect(
      suggestNextPeriod('QUARTERLY', december, '2027-01-04'),
    ).toMatchObject({
      name: 'Q1 2027',
      startDate: '2027-01-01',
      endDate: '2027-03-31',
    });
  });

  it('runs two weeks after two weeks, the day after the last ends', () => {
    const last = {
      startDate: '2026-11-02',
      endDate: '2026-11-15',
      opensOn: '2026-11-02',
    };
    expect(suggestNextPeriod('FORTNIGHTLY', last, '2026-11-16')).toEqual({
      cadence: 'FORTNIGHTLY',
      name: '16–29 Nov 2026',
      startDate: '2026-11-16',
      endDate: '2026-11-29',
      opensOn: '2026-11-16',
    });
  });

  it('switching from months to two weeks starts where the month ended', () => {
    expect(suggestNextPeriod('FORTNIGHTLY', OCTOBER, '2026-11-02')).toEqual({
      cadence: 'FORTNIGHTLY',
      name: '1–14 Nov 2026',
      startDate: '2026-11-01',
      endDate: '2026-11-14',
      // Seven days in, as October opened.
      opensOn: '2026-11-08',
    });
  });

  it('never opens later than the day after the period ends', () => {
    const late = { ...OCTOBER, opensOn: '2026-10-25' };
    expect(suggestNextPeriod('FORTNIGHTLY', late, '2026-11-02').opensOn).toBe(
      '2026-11-15',
    );
  });

  it('with no cycle yet, suggests the one today falls in', () => {
    // Wednesday 18 November 2026.
    expect(suggestNextPeriod('MONTHLY', null, '2026-11-18')).toMatchObject({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      opensOn: '2026-11-01',
    });
    expect(suggestNextPeriod('FORTNIGHTLY', null, '2026-11-18')).toMatchObject({
      startDate: '2026-11-16',
      endDate: '2026-11-29',
    });
    expect(suggestNextPeriod('QUARTERLY', null, '2026-11-18')).toMatchObject({
      name: 'Q4 2026',
      startDate: '2026-10-01',
    });
  });

  it('names two weeks that cross a month or a year', () => {
    expect(periodName('FORTNIGHTLY', '2026-11-30', '2026-12-13')).toBe(
      '30 Nov – 13 Dec 2026',
    );
    expect(periodName('FORTNIGHTLY', '2026-12-28', '2027-01-10')).toBe(
      '28 Dec 2026 – 10 Jan 2027',
    );
  });
});
