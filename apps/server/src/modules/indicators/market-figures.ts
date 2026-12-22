import type { KpiBenchmark, RealTerms } from '@sims/contracts';
import { toIsoDate, toNumber } from '../../common/data/numbers.js';
import {
  benchmarkPoint,
  compareWithBenchmark,
} from '../../domain/indicators/benchmarks.js';
import {
  inBasePrices,
  priceFactor,
  type RatePoint,
  roundMoney,
} from '../../domain/indicators/real-terms.js';
import type { IndicatorCategory } from '@sims/contracts';
import type { TenantTransactionClient } from '../../infrastructure/database/index.js';

/**
 * Market figures other modules use (slice 51c, ADR-058): the inflation
 * measure for real terms, and an indicator a KPI is compared with. Plain
 * functions over a transaction, so Performance and Benefits need no module
 * of ours.
 */

export type Inflation = {
  indicator: { id: string; name: string };
  rates: RatePoint[];
};

/** The organisation's inflation measure with its values, or null without one or without values. */
export async function loadInflation(
  tx: TenantTransactionClient,
): Promise<Inflation | null> {
  const indicator = await tx.indicator.findFirst({
    where: { usedForInflation: true, archivedAt: null },
    select: {
      id: true,
      name: true,
      values: { select: { date: true, value: true } },
    },
  });
  if (!indicator || indicator.values.length === 0) return null;
  return {
    indicator: { id: indicator.id, name: indicator.name },
    rates: indicator.values.map((v) => ({
      date: toIsoDate(v.date),
      value: toNumber(v.value),
    })),
  };
}

/** Amounts realised on their dates, added up in the prices of `since`. */
export function realTerms(
  inflation: Inflation,
  since: string,
  asAt: string,
  amounts: readonly { on: string; amount: number }[],
): RealTerms {
  const factor = priceFactor(inflation.rates, since, asAt) ?? 1;
  return {
    indicator: inflation.indicator,
    since,
    pricesUpPct: Math.round((factor - 1) * 1000) / 10,
    realisedToDate: roundMoney(
      amounts.reduce(
        (sum, a) => sum + inBasePrices(a.amount, inflation.rates, since, a.on),
        0,
      ),
    ),
  };
}

/** The benchmark indicators of these KPIs, with their values, by id. */
export async function loadBenchmarks(
  tx: TenantTransactionClient,
  ids: (string | null)[],
) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  const rows = wanted.length
    ? await tx.indicator.findMany({
        where: { id: { in: wanted } },
        select: {
          id: true,
          name: true,
          category: true,
          unit: true,
          values: { select: { date: true, value: true } },
        },
      })
    : [];
  return new Map(
    rows.map((r) => [
      r.id,
      {
        indicator: {
          id: r.id,
          name: r.name,
          category: r.category as IndicatorCategory,
          unit: r.unit,
        },
        values: r.values.map((v) => ({
          date: toIsoDate(v.date),
          value: toNumber(v.value),
        })),
      },
    ]),
  );
}

export type LoadedBenchmark = NonNullable<
  ReturnType<Awaited<ReturnType<typeof loadBenchmarks>>['get']>
>;

/** Where a KPI stands against its benchmark. */
export function kpiBenchmark(
  kpi: {
    direction: 'HIGHER_IS_BETTER' | 'LOWER_IS_BETTER' | 'WITHIN_RANGE';
    latest: { date: string; value: number } | null;
  },
  benchmark: LoadedBenchmark,
): KpiBenchmark {
  const value = benchmarkPoint(benchmark.values, kpi.latest?.date ?? null);
  return {
    indicator: benchmark.indicator,
    value,
    ...compareWithBenchmark(kpi.direction, kpi.latest, value),
  };
}
