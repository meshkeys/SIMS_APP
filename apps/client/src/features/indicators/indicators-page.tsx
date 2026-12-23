import {
  INDICATOR_CATEGORIES,
  INDICATOR_CATEGORY_LABELS,
  INDICATOR_FREQUENCY_LABELS,
  type IndicatorSummary,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ListPlus, Plus, RefreshCw, Upload } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { errorMessage } from '@/lib/api/errors';
import { useApiMutation, useApiQuery } from '@/lib/api/query';
import { formatDate, plural } from '@/lib/format';
import { IndicatorDialog } from './indicator-dialog';
import {
  describeIndicatorChange,
  fetchAllSummary,
  formatIndicatorChange,
  formatIndicatorValue,
} from './labels';

/**
 * What the organisation watches outside (slice 51a, ADR-056): the economy,
 * its sector and competitors, each with its latest value and whether a new
 * one is due. Everyone reads it; the Strategy Office keeps it.
 */
export function IndicatorsPage() {
  const [archived, setArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const list = useApiQuery('listIndicators', {
    query: { archived: archived ? 'true' : 'false' },
  });
  const starter = useApiMutation('addStarterIndicators', {
    onSuccess: async ({ added }) => {
      setNotice(
        added === 0
          ? 'All the usual indicators are already here.'
          : `Added ${plural(added, 'indicator')}. Press Fetch latest values to bring in their figures from the official sources.`,
      );
      await queryClient.invalidateQueries();
    },
  });

  const [fetched, setFetched] = useState<ReturnType<
    typeof fetchAllSummary
  > | null>(null);
  const fetchAll = useApiMutation('fetchAllIndicators', {
    onSuccess: async (result) => {
      setNotice(null);
      setFetched(fetchAllSummary(result));
      await queryClient.invalidateQueries();
    },
  });

  const manage = list.data?.can.manage ?? false;
  const items = list.data?.items ?? [];
  const due = items.filter((i) => i.stale).length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Command"
        title="Market indicators"
        description="The economy, the sector and competitors: what the plan depends on, with the latest figures."
        actions={
          manage && (
            <div className="flex flex-wrap gap-2">
              {items.some((i) => i.feed) && (
                <Button
                  variant="secondary"
                  loading={fetchAll.isPending}
                  onClick={() => {
                    setFetched(null);
                    fetchAll.mutate({});
                  }}
                >
                  {!fetchAll.isPending && <RefreshCw aria-hidden="true" />}
                  Fetch latest values
                </Button>
              )}
              <Button variant="secondary" asChild>
                <Link to="/indicators/bulk">
                  <Upload aria-hidden="true" />
                  Upload values
                </Link>
              </Button>
              <Button onClick={() => setAdding(true)}>
                <Plus aria-hidden="true" />
                Add indicator
              </Button>
            </div>
          )
        }
      />

      {notice && <Alert tone="success">{notice}</Alert>}
      {fetched && (
        <Alert
          tone={fetched.problems.length > 0 ? 'warning' : 'success'}
          title={fetched.summary}
        >
          {fetched.problems.length > 0 && (
            <ul className="list-disc pl-5">
              {fetched.problems.map((p) => (
                <li key={p.name}>
                  {p.name}: {p.problem}
                </li>
              ))}
            </ul>
          )}
        </Alert>
      )}
      {fetchAll.isError && (
        <Alert tone="danger">{errorMessage(fetchAll.error)}</Alert>
      )}
      {starter.isError && (
        <Alert tone="danger">{errorMessage(starter.error)}</Alert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <fieldset className="flex flex-wrap gap-1">
          <legend className="sr-only">Show indicators</legend>
          {[
            { value: false, label: 'Watching' },
            { value: true, label: 'Archived' },
          ].map((option) => (
            <Button
              key={option.label}
              size="sm"
              variant={archived === option.value ? 'primary' : 'secondary'}
              aria-pressed={archived === option.value}
              onClick={() => setArchived(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </fieldset>
        {!archived && due > 0 && (
          <p className="text-sm text-ink-muted">
            {plural(due, 'indicator')} {due === 1 ? 'needs' : 'need'} a new
            value.
          </p>
        )}
        {manage && !archived && (
          <Button
            variant="ghost"
            size="sm"
            loading={starter.isPending}
            onClick={() => starter.mutate({})}
          >
            {!starter.isPending && <ListPlus aria-hidden="true" />}
            Add the usual indicators
          </Button>
        )}
      </div>

      {list.isPending ? (
        <Skeleton className="h-64" />
      ) : list.isError ? (
        <Card>
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            title={archived ? 'Nothing archived' : 'No indicators yet'}
            description={
              archived
                ? 'Indicators you stop watching are kept here with their values.'
                : manage
                  ? 'Start with the usual ones for Nigeria (exchange rate, inflation, the policy rate, GDP growth and oil), then add your sector’s figures and competitors’ results.'
                  : 'The Strategy Office has not added any yet.'
            }
            action={
              manage &&
              !archived && (
                <Button
                  loading={starter.isPending}
                  onClick={() => starter.mutate({})}
                >
                  Add the usual indicators
                </Button>
              )
            }
          />
        </Card>
      ) : (
        INDICATOR_CATEGORIES.map((category) => {
          const group = items.filter((i) => i.category === category);
          if (group.length === 0) return null;
          return (
            <Card key={category}>
              <CardHeader title={INDICATOR_CATEGORY_LABELS[category]} />
              <ul
                aria-label={INDICATOR_CATEGORY_LABELS[category]}
                className="divide-y divide-border"
              >
                {group.map((indicator) => (
                  <IndicatorRow key={indicator.id} indicator={indicator} />
                ))}
              </ul>
            </Card>
          );
        })
      )}

      {adding && <IndicatorDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

function IndicatorRow({ indicator }: { indicator: IndicatorSummary }) {
  const { latest, previous, change, unit } = indicator;
  return (
    <li>
      <Link
        to="/indicators/$id"
        params={{ id: indicator.id }}
        className="grid gap-2 px-5 py-4 hover:bg-surface-muted sm:grid-cols-[minmax(0,1fr)_12rem_9rem] sm:items-center"
      >
        <span className="min-w-0">
          <span className="block font-medium text-ink">{indicator.name}</span>
          <span className="block text-xs text-ink-muted">
            {INDICATOR_FREQUENCY_LABELS[indicator.frequency]}
            {indicator.source && ` · ${indicator.source}`}
            {indicator.feed && ' · Fetched automatically'}
          </span>
        </span>
        <span className="sm:text-right">
          {latest ? (
            <>
              <span className="tabular block text-lg font-semibold text-ink">
                {formatIndicatorValue(latest.value, unit)}
              </span>
              <span className="block text-xs text-ink-muted">
                {formatDate(latest.date)}
              </span>
            </>
          ) : (
            <span className="text-sm text-ink-muted">No value yet</span>
          )}
        </span>
        <span className="flex flex-col items-start gap-1 sm:items-end">
          {change !== null && previous && (
            <span
              className="tabular text-sm text-ink"
              title={`${describeIndicatorChange(change, unit)} since ${formatDate(previous.date)}`}
            >
              {formatIndicatorChange(change, unit)}
              <span className="sr-only">
                , {describeIndicatorChange(change, unit)} since{' '}
                {formatDate(previous.date)}
              </span>
            </span>
          )}
          {indicator.stale && <Badge tone="warning">Needs updating</Badge>}
          {indicator.usedForInflation && (
            <Badge tone="info">Inflation measure</Badge>
          )}
        </span>
      </Link>
    </li>
  );
}
