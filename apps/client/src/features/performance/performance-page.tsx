import type { Performance } from '@sims/contracts';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { SearchCheck, Target, TrendingUp, Wallet } from 'lucide-react';
import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/form';
import { HeroBanner } from '@/components/ui/hero-banner';
import { PageHeader } from '@/components/ui/page-header';
import { StatTileBody } from '@/components/ui/stat-tile';
import { heroSelect, statTileFrame } from '@/components/ui/styles';
import { ErrorState, Skeleton } from '@/components/ui/states';
import { useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { formatDate, formatMoney, formatPercent } from '@/lib/format';
import { BenefitsChart } from './benefits-chart';
import { KpiScorecard } from './kpi-scorecard';
import { LowValuePanel } from './low-value-panel';

const route = getRouteApi('/app/performance');

const HEADER = {
  eyebrow: 'Performance · Strategic impact lens',
  title: 'KPIs & benefits realisation',
  description:
    'Completion is not success. This view tracks whether delivered work is creating the value it promised.',
};

/** The strategic impact lens: benefits, KPI trajectories and low-value work. */
export function PerformancePage() {
  const { year } = route.useSearch();
  const performance = useApiQuery(
    'getPerformance',
    { query: { year } },
    // Keep showing the previous year while switching.
    { placeholderData: (previous) => previous },
  );

  if (performance.isPending) return <PerformanceSkeleton />;
  if (performance.isError) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader {...HEADER} />
        <Card>
          <ErrorState
            error={performance.error}
            onRetry={() => void performance.refetch()}
            title="KPIs and benefits could not be loaded"
          />
        </Card>
      </div>
    );
  }

  const data = performance.data;
  return (
    <div
      className="flex flex-col gap-6"
      aria-busy={performance.isFetching || undefined}
    >
      <HeroBanner
        context={HEADER.eyebrow}
        title={HEADER.title}
        description={HEADER.description}
        documentTitle="KPIs & benefits"
        actions={
          <>
            <YearSelect data={data} />
            {data.can.recordKpiActuals && (
              <Button asChild className="bg-gold text-sidebar hover:bg-gold/90">
                <Link to="/performance/actuals">Record KPI actuals</Link>
              </Button>
            )}
          </>
        }
      >
        <ValueCapture data={data} />
      </HeroBanner>

      <HeadlineTiles data={data} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <BenefitsChart
          benefits={data.benefits}
          year={data.year}
          currency={data.currency}
        />
        <LowValuePanel lowValue={data.lowValue} />
      </div>

      <KpiScorecard rows={data.scorecard} kpis={data.kpis} year={data.year} />
    </div>
  );
}

/** The year on show, kept in the URL; the current year reads "FY2026 YTD". */
function YearSelect({ data }: { data: Performance }) {
  const navigate = useNavigate();
  const currentYear = Number(data.asAt.slice(0, 4));
  return (
    <label className="flex items-center gap-2 text-sm text-sidebar-muted">
      Period
      <Select
        value={data.year}
        className={cn(heroSelect, 'min-w-36')}
        onChange={(event) =>
          void navigate({
            to: '/performance',
            search: { year: Number(event.target.value) },
          })
        }
      >
        {[...data.years].reverse().map((y) => (
          <option key={y} value={y}>
            FY{y}
            {y === currentYear ? ' YTD' : ''}
          </option>
        ))}
      </Select>
    </label>
  );
}

function HeadlineTiles({ data }: { data: Performance }) {
  const { benefits, kpis, lowValue, currency, year } = data;
  const pct = benefits.realisedPctOfExpected;
  return (
    <section aria-label="Headline figures">
      <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile
          label={`Expected benefits, FY${year}`}
          icon={Wallet}
          tint="primary"
          value={formatMoney(benefits.expected, currency)}
          note="Approved business cases"
        />
        <Tile
          label="Realised to date"
          icon={TrendingUp}
          tint="impact"
          value={formatMoney(benefits.realisedToDate, currency)}
          note={
            pct === null
              ? 'No quarter has ended yet'
              : `${pct}% of YTD expectation`
          }
          noteClassName={
            pct !== null && pct < 100 ? 'text-impact-text' : undefined
          }
        />
        <Tile
          label="KPIs on trajectory"
          icon={Target}
          tint="success"
          value={`${kpis.onTrajectory} / ${kpis.total}`}
          note={`${kpis.offTrajectory} off trajectory`}
          noteClassName={kpis.offTrajectory > 0 ? 'text-danger' : undefined}
        />
        <Tile
          label="Delivered, low value"
          icon={SearchCheck}
          tint="warning"
          value={String(lowValue.count)}
          note={
            lowValue.count > 0 ? 'Benefits review needed' : 'Nothing to review'
          }
          noteClassName={lowValue.count > 0 ? 'text-impact-text' : undefined}
        />
      </ul>
    </section>
  );
}

function Tile({
  className,
  ...body
}: ComponentProps<typeof StatTileBody> & { className?: string }) {
  return (
    <li className={cn(statTileFrame, className)}>
      <StatTileBody {...body} />
    </li>
  );
}

/**
 * The year's value capture in one line: verified realised value against
 * everything expected this year, with a tick where we should be by now.
 */
function ValueCapture({ data }: { data: Performance }) {
  const { benefits, currency, year } = data;
  if (benefits.expected <= 0) return null;
  const share = (n: number) =>
    Math.min(100, Math.round((n / benefits.expected) * 100));
  const realised = share(benefits.realisedToDate);
  const due = share(benefits.expectedToDate);
  return (
    <div>
      <p className="text-xs font-semibold tracking-[0.14em] text-sidebar-muted uppercase">
        Value captured · FY{year}
      </p>
      <p className="mt-2 text-sm text-sidebar-text">
        <span className="tabular text-2xl font-semibold text-white">
          {formatMoney(benefits.realisedToDate, currency)}
        </span>{' '}
        verified of {formatMoney(benefits.expected, currency)} expected this
        year · {realised}%
      </p>
      <div
        aria-hidden="true"
        className="relative mt-3 h-2.5 rounded-full bg-white/10"
      >
        <div
          className="h-full rounded-full bg-gold"
          style={{ width: `${realised}%` }}
        />
        {due > 0 && (
          <span
            className="absolute -top-1 h-4.5 w-0.5 rounded-full bg-white"
            style={{ left: `${due}%` }}
          />
        )}
      </div>
      {due > 0 && (
        <p className="mt-2 text-xs text-sidebar-muted">
          The white tick marks what was expected by now:{' '}
          {formatMoney(benefits.expectedToDate, currency)} ({due}% of the year).
        </p>
      )}
      {benefits.real && (
        <p className="mt-2 text-xs text-sidebar-muted">
          After inflation:{' '}
          <span className="tabular font-semibold text-white">
            {formatMoney(benefits.real.realisedToDate, currency)}
          </span>{' '}
          in the prices of {formatDate(benefits.real.since)}, when the plan
          began. Prices are up {formatPercent(benefits.real.pricesUpPct, 1)}{' '}
          since, by {benefits.real.indicator.name}
          {benefits.real.realisedPctOfExpected !== null &&
            `; that is ${benefits.real.realisedPctOfExpected}% of what was expected by now`}
          .
        </p>
      )}
    </div>
  );
}

function PerformanceSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <output className="sr-only">Loading KPIs and benefits…</output>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-72" />
        <Skeleton className="h-8 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Skeleton className="h-80" />
        <Skeleton className="h-80" />
      </div>
      <Skeleton className="h-96" />
    </div>
  );
}
