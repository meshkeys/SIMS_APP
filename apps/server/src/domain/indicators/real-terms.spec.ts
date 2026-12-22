import { inBasePrices, priceFactor } from './real-terms.js';

describe('real terms', () => {
  it('compounds a twelfth of the annual rate each month', () => {
    const rates = [{ date: '2025-12-31', value: 24 }];
    // A full year at 24% a year: prices up 24%.
    expect(priceFactor(rates, '2026-01-01', '2026-12-31')).toBeCloseTo(1.24, 10);
    // One month, and none.
    expect(priceFactor(rates, '2026-01-01', '2026-01-31')).toBeCloseTo(1.24 ** (1 / 12), 10);
    expect(priceFactor(rates, '2026-01-31', '2026-01-31')).toBe(1);
    expect(priceFactor(rates, '2026-01-01', '2026-01-15')).toBe(1);
    expect(priceFactor(rates, '2026-06-30', '2026-01-31')).toBe(1);
  });

  it('uses the rate in force at each month end, the earliest before the first', () => {
    const rates = [
      { date: '2026-04-15', value: 12 },
      { date: '2026-01-15', value: 24 },
    ];
    // Jan–Mar at 24% (the January value), Apr–Jun at 12%.
    const expected = 1.24 ** (3 / 12) * 1.12 ** (3 / 12);
    expect(priceFactor(rates, '2026-01-01', '2026-06-30')).toBeCloseTo(expected, 10);
    // Before the first value, the first value applies.
    expect(priceFactor(rates, '2025-10-01', '2025-12-31')).toBeCloseTo(
      1.24 ** (3 / 12),
      10,
    );
  });

  it('leaves amounts alone without rates', () => {
    expect(priceFactor([], '2026-01-01', '2026-12-31')).toBeNull();
    expect(inBasePrices(100, [], '2026-01-01', '2026-12-31')).toBe(100);
    expect(
      inBasePrices(124, [{ date: '2025-01-01', value: 24 }], '2026-01-01', '2026-12-31'),
    ).toBeCloseTo(100, 8);
  });
});
