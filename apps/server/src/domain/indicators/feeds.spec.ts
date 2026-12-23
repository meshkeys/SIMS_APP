import {
  FEEDS,
  FeedFormatError,
  historyFrom,
  monthEnd,
  planFetch,
} from './feeds.js';

describe('indicator feeds', () => {
  it('reads each feed the way its publisher writes it', () => {
    const usd = FEEDS.CBN_USD_OFFICIAL.sources[0]!.parse(
      JSON.stringify([
        { id: 1, currency: 'EURO', ratedate: '2026-12-22', centralrate: '1640.1' },
        { id: 2, currency: 'US DOLLAR', ratedate: '2026-12-22', centralrate: '1398.0854' },
        { id: 3, currency: 'US DOLLAR ', ratedate: '2026-12-22', centralrate: '1398.5' },
        { id: 4, currency: 'US DOLLAR', ratedate: '2026-12-21', centralrate: '' },
      ]),
    );
    // The later entry for a date wins; blanks and other currencies are left out.
    expect(usd).toEqual([{ date: '2026-12-22', value: 1398.5, note: null }]);

    const inflation = JSON.stringify([
      { tyear: 2026, tmonth: 11, allItemsYearOn: '13.92', foodYearOn: '17.94' },
      { tyear: 2026, tmonth: 2, allItemsYearOn: '15.1', foodYearOn: '' },
    ]);
    expect(FEEDS.CBN_HEADLINE_INFLATION.sources[0]!.parse(inflation)).toEqual([
      { date: '2026-11-30', value: 13.92, note: null },
      { date: '2026-02-28', value: 15.1, note: null },
    ]);
    expect(FEEDS.CBN_FOOD_INFLATION.sources[0]!.parse(inflation)).toHaveLength(1);

    expect(
      FEEDS.CBN_POLICY_RATE.sources[0]!.parse(
        JSON.stringify([{ tyear: 2026, tmonth: 5, mpr: '23.00' }]),
      ),
    ).toEqual([
      { date: '2026-05-31', value: 23, note: 'In force at the end of May 2026' },
    ]);

    // Day first: 11/12/2026 is 11 December.
    expect(
      FEEDS.CBN_CRUDE_OIL.sources[0]!.parse(
        JSON.stringify([
          { id: 5034, postDate: '11/12/2026', crudeOilPrice: '90.4400' },
          { id: 5025, postDate: '30/11/2026', crudeOilPrice: '105.39' },
          { id: 5024, postDate: '2026-11-27', crudeOilPrice: '102.05' },
          { id: 5023, postDate: '26/11/2026', crudeOilPrice: '' },
        ]),
      ),
    ).toEqual([
      { date: '2026-12-11', value: 90.44, note: null },
      { date: '2026-11-30', value: 105.39, note: null },
    ]);

    expect(
      FEEDS.WORLD_BANK_NGA_GDP_GROWTH.sources[0]!.parse(
        JSON.stringify([
          { page: 1 },
          [
            { date: '2025', value: 4.01336180702789 },
            { date: '2024', value: null },
          ],
        ]),
      ),
    ).toEqual([{ date: '2025-12-31', value: 4.01336180702789, note: null }]);

    expect(monthEnd(2024, 2)).toBe('2024-02-29');
  });

  it('refuses an answer in another shape', () => {
    expect(() => FEEDS.CBN_USD_OFFICIAL.sources[0]!.parse('<html>')).toThrow(
      FeedFormatError,
    );
    expect(() => FEEDS.CBN_CRUDE_OIL.sources[0]!.parse('[]')).toThrow(
      FeedFormatError,
    );
    expect(() =>
      FEEDS.WORLD_BANK_NGA_GDP_GROWTH.sources[0]!.parse(
        JSON.stringify([{ message: [{ key: 'Invalid value' }] }]),
      ),
    ).toThrow(FeedFormatError);
  });

  it('adds only new dates in the window and keeps what is recorded', () => {
    const plan = planFetch({
      points: [
        { date: '2020-06-30', value: 1, note: null },
        { date: '2024-01-31', value: 2, note: null },
        { date: '2024-02-29', value: 3, note: null },
        { date: '2024-03-31', value: 4, note: null },
        { date: '2027-01-31', value: 5, note: null },
      ],
      existing: new Map([
        ['2024-02-29', 3],
        ['2024-03-31', 4.5],
      ]),
      from: '2021-01-01',
      today: '2026-12-23',
      changesOnly: false,
    });
    expect(plan.add.map((p) => p.date)).toEqual(['2024-01-31']);
    expect(plan.alreadyRecorded).toBe(1);
    expect(plan.keptYours).toBe(1);

    // A decided rate: only its changes, and the one in force at the start.
    const rate = planFetch({
      points: [
        { date: '2020-09-30', value: 11.5, note: null },
        { date: '2020-10-31', value: 11.5, note: null },
        { date: '2022-05-31', value: 13, note: null },
        { date: '2022-06-30', value: 13, note: null },
        { date: '2022-07-31', value: 14, note: null },
      ],
      existing: new Map(),
      from: '2021-01-01',
      today: '2026-12-23',
      changesOnly: true,
    });
    expect(rate.add.map((p) => [p.date, p.value])).toEqual([
      ['2020-09-30', 11.5],
      ['2022-05-31', 13],
      ['2022-07-31', 14],
    ]);

    expect(historyFrom('DAILY', '2026-12-23')).toBe('2024-01-01');
    expect(historyFrom('MONTHLY', '2026-12-23')).toBe('2021-01-01');
  });
});
