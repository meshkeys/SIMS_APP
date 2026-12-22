import {
  benchmarkPoint,
  compareWithBenchmark,
  sameUnit,
} from './benchmarks.js';

describe('benchmarks', () => {
  const values = [
    { date: '2026-09-30', value: 18 },
    { date: '2026-06-30', value: 15 },
  ];

  it('takes the benchmark at the KPI reading date', () => {
    expect(benchmarkPoint(values, '2026-08-31')).toEqual(values[1]);
    expect(benchmarkPoint(values, '2026-12-31')).toEqual(values[0]);
    expect(benchmarkPoint(values, '2026-01-31')).toBeNull();
    expect(benchmarkPoint(values, null)).toEqual(values[0]);
  });

  it('is ahead or behind by the KPI direction', () => {
    const kpi = { date: '2026-09-30', value: 21.5 };
    const sector = { date: '2026-09-30', value: 18 };
    expect(compareWithBenchmark('HIGHER_IS_BETTER', kpi, sector)).toEqual({
      gap: 3.5,
      position: 'AHEAD',
    });
    expect(compareWithBenchmark('LOWER_IS_BETTER', kpi, sector)).toEqual({
      gap: 3.5,
      position: 'BEHIND',
    });
    expect(compareWithBenchmark('WITHIN_RANGE', kpi, sector).position).toBeNull();
    expect(compareWithBenchmark('HIGHER_IS_BETTER', sector, sector).position).toBe(
      'LEVEL',
    );
    expect(compareWithBenchmark('HIGHER_IS_BETTER', null, sector)).toEqual({
      gap: null,
      position: null,
    });
  });

  it('matches units loosely', () => {
    expect(sameUnit('%', ' % ')).toBe(true);
    expect(sameUnit('Million users', 'million users')).toBe(true);
    expect(sameUnit('%', 'NGN')).toBe(false);
  });
});
