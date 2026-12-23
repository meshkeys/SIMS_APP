import { INDICATOR_FEED_DETAILS } from '@sims/contracts';
import {
  cellNumber,
  indicatorImport,
  isStale,
  STARTER_INDICATORS,
} from './indicators.js';

describe('isStale', () => {
  it('allows for publishing delays, by frequency', () => {
    // November inflation, dated 30 Nov, is not overdue before the end of January.
    expect(isStale('MONTHLY', '2026-11-30', '2027-01-30')).toBe(false);
    expect(isStale('MONTHLY', '2026-11-30', '2027-02-01')).toBe(true);
    expect(isStale('DAILY', '2026-12-15', '2026-12-22')).toBe(false);
    expect(isStale('DAILY', '2026-12-14', '2026-12-22')).toBe(true);
    expect(isStale('QUARTERLY', '2026-09-30', '2027-03-08')).toBe(false);
  });

  it('wants a first value, but never chases a rate that changes only when announced', () => {
    expect(isStale('MONTHLY', null, '2026-12-22')).toBe(true);
    expect(isStale('WHEN_CHANGED', null, '2026-12-22')).toBe(false);
    expect(isStale('WHEN_CHANGED', '2020-01-01', '2026-12-22')).toBe(false);
  });
});

describe('cellNumber', () => {
  it('reads numbers written the ways people write them', () => {
    expect(cellNumber(34.6)).toBe(34.6);
    expect(cellNumber('1,520.50')).toBe(1520.5);
    expect(cellNumber('34.6%')).toBe(34.6);
    expect(cellNumber('-0.4')).toBe(-0.4);
    expect(cellNumber('₦1,480')).toBe(1480);
    expect(cellNumber(null)).toBeNull();
    expect(cellNumber('about 30')).toBeUndefined();
  });
});

describe('STARTER_INDICATORS', () => {
  it('has distinct names and never carries values', () => {
    const names = STARTER_INDICATORS.map((i) => i.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    for (const i of STARTER_INDICATORS) expect(i).not.toHaveProperty('value');
  });

  it('uses each feed in the unit it gives values in', () => {
    for (const i of STARTER_INDICATORS.filter((s) => s.feed)) {
      expect(i.unit).toBe(INDICATOR_FEED_DETAILS[i.feed!].unit);
      expect(i.sourceUrl).toBe(INDICATOR_FEED_DETAILS[i.feed!].pageUrl);
    }
  });
});

describe('indicatorImport', () => {
  const context = {
    today: '2026-12-22',
    indicators: [
      {
        id: 'i-fx',
        name: 'Exchange rate, naira per US dollar (official market)',
        unit: '₦ per $',
        values: new Map([['2026-12-19', 1520.5]]),
      },
      {
        id: 'i-cpi',
        name: 'Headline inflation (year on year)',
        unit: '%',
        values: new Map<string, number>(),
      },
    ],
  };

  it('adds new values, skips the same value again, and matches names loosely', () => {
    const { preview, values } = indicatorImport(
      [
        { row: 2, cells: ['headline inflation (year on year)', '30/11/2026', '34.6%', 'NBS CPI report'] },
        { row: 3, cells: ['Exchange rate, naira per US dollar (official market)', '2026-12-19', 1520.5, null] },
      ],
      context,
    );

    expect(preview).toMatchObject({ create: 1, existing: 1, errors: 0 });
    expect(values).toEqual([
      { indicatorId: 'i-cpi', date: '2026-11-30', value: 34.6, note: 'NBS CPI report' },
    ]);
    expect(preview.rows[0]!.details).toBe('30 Nov 2026 · 34.6 %');
  });

  it('says what is wrong with each row', () => {
    const { preview } = indicatorImport(
      [
        { row: 2, cells: ['Unknown thing', '30/11/2026', 1, null] },
        { row: 3, cells: ['Headline inflation (year on year)', '2027-01-31', 30, null] },
        { row: 4, cells: ['Headline inflation (year on year)', '31/10/2026', 'high', null] },
        { row: 5, cells: ['Exchange rate, naira per US dollar (official market)', '2026-12-19', 1600, null] },
        { row: 6, cells: ['Headline inflation (year on year)', '2026-10-31', 33.1, null] },
        { row: 7, cells: ['Headline inflation (year on year)', '2026-10-31', 33.1, null] },
      ],
      context,
    );

    expect(preview.errors).toBe(5);
    expect(preview.rows[0]!.problems[0]).toContain('no indicator called “Unknown thing”');
    expect(preview.rows[1]!.problems).toEqual(['The date is in the future']);
    expect(preview.rows[2]!.problems[0]).toContain('as a number');
    expect(preview.rows[3]!.problems[0]).toContain('1,520.5 is already recorded');
    expect(preview.rows[4]!.status).toBe('CREATE');
    expect(preview.rows[5]!.problems).toEqual([
      'Row 6 already gives a value for this indicator and date',
    ]);
  });
});
