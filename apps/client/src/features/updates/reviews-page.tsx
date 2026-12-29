import type { UpdateListItem, UpdateStatus } from '@sims/contracts';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useSession } from '@/auth/use-auth';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { hasAnyRole } from '@/lib/access';
import { useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { formatInstantDate, formatPercent } from '@/lib/format';
import { CycleActions, OpenCycleButton } from './cycle-control';
import { ReviewPanel } from './review-panel';
import {
  REVIEW_STAGE_KEYS,
  REVIEW_STAGES,
  type ReviewStage,
} from './review-stages';

const route = getRouteApi('/app/reviews');

const STATUS: Record<UpdateStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  SUBMITTED: { label: 'To verify', tone: 'info' },
  CHALLENGED: { label: 'Challenged', tone: 'warning' },
  REVIEWED: { label: 'Waiting for sponsor', tone: 'info' },
  APPROVED: { label: 'Approved', tone: 'success' },
};

/** The status a row shows: a submitted update may still be with the line manager. */
function statusOf(u: UpdateListItem) {
  return u.awaitingLineManager
    ? { label: 'With line manager', tone: 'neutral' as Tone }
    : STATUS[u.status];
}

/**
 * Reviewing this cycle's updates: line managers check their people's updates
 * first when the cycle asks for it; the Strategy Office verifies or
 * challenges; sponsors confirm verified ones for their initiatives.
 */
export function ReviewsPage() {
  const session = useSession();
  const isOffice = hasAnyRole(session, ['STRATEGY_OFFICE', 'SYSTEM_ADMIN']);
  const search = route.useSearch();
  const navigate = useNavigate();
  const go = (next: {
    stage?: ReviewStage;
    initiative?: string;
    period?: string;
  }) =>
    void navigate({
      from: '/reviews',
      to: '/reviews',
      search: (prev) => ({ ...prev, ...next }),
      replace: true,
    });

  // Cycles may overlap (slice 56g): the one picked, else the oldest open.
  const periods = useApiQuery('listPeriods', {});
  const open = (periods.data ?? [])
    .filter((p) => p.status !== 'LOCKED')
    .reverse();
  const period = {
    data: periods.data
      ? (open.find((p) => p.id === search.period) ?? open[0] ?? null)
      : undefined,
    isPending: periods.isPending,
    isError: periods.isError,
    error: periods.error,
    refetch: periods.refetch,
  };
  const updates = useApiQuery(
    'listUpdates',
    { params: { id: period.data?.id ?? '' }, query: {} },
    { enabled: !!period.data },
  );

  const me = session.membership.id;
  const toCheck = (updates.data ?? []).filter(
    (u) => u.awaitingLineManager && u.lineManager?.membershipId === me,
  ).length;
  const stage: ReviewStage =
    search.stage ??
    (isOffice
      ? 'to-verify'
      : toCheck > 0
        ? 'with-line-manager'
        : 'with-sponsor');

  const header = (
    <PageHeader
      eyebrow={
        period.data ? `Reporting · ${period.data.name} cycle` : 'Reporting'
      }
      title="Update reviews"
      description={
        isOffice
          ? 'Verify the figures owners claimed, or send them back with a challenge.'
          : toCheck > 0
            ? 'Check the updates of the people who report to you before the Strategy Office verifies them.'
            : 'Confirm the verified status of the initiatives you sponsor.'
      }
      actions={
        isOffice && period.data ? (
          <CycleActions period={period.data} />
        ) : undefined
      }
    />
  );

  if (period.isPending || (period.data && updates.isPending)) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <output className="sr-only">Loading the review queue…</output>
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (period.isError || updates.isError) {
    const error = period.error ?? updates.error;
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Card>
          <ErrorState
            error={error}
            onRetry={() =>
              void (period.isError ? period.refetch() : updates.refetch())
            }
          />
        </Card>
      </div>
    );
  }
  if (!period.data) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Card>
          <EmptyState
            title="No reporting cycle is open"
            description={
              isOffice
                ? 'Open the next cycle: owners can submit from its opening day.'
                : 'Reviews start once owners submit their updates.'
            }
            action={isOffice ? <OpenCycleButton /> : undefined}
          />
        </Card>
      </div>
    );
  }

  const switcher = open.length > 1 && (
    <label className="flex items-center gap-2 text-sm font-medium text-ink">
      Cycle
      <Select
        className="w-auto min-w-48"
        value={period.data.id}
        onChange={(e) => go({ period: e.target.value, initiative: undefined })}
      >
        {open.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </Select>
      <span className="font-normal text-ink-muted">
        {open.length} cycles open
      </span>
    </label>
  );

  const all = updates.data ?? [];
  const items = all.filter(REVIEW_STAGES[stage].shows);
  // The line manager's tab only when the cycle has that step.
  const stages = REVIEW_STAGE_KEYS.filter(
    (key) =>
      key !== 'with-line-manager' ||
      period.data?.reviewLine.lineManagerFirst ||
      all.some((u) => u.awaitingLineManager),
  );
  const selected = all.find((u) => u.initiativeId === search.initiative);

  return (
    <div className="flex flex-col gap-6">
      {header}
      {switcher}
      <fieldset className="m-0 flex min-w-0 gap-1 overflow-x-auto border-0 border-b border-border p-0">
        <legend className="sr-only">Stage</legend>
        {stages.map((key) => {
          const count = all.filter(REVIEW_STAGES[key].shows).length;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={key === stage}
              onClick={() => go({ stage: key, initiative: undefined })}
              className={cn(
                '-mb-px border-b-2 px-3 py-2.5 text-sm whitespace-nowrap',
                key === stage
                  ? 'border-impact font-semibold text-ink'
                  : 'border-transparent text-ink-muted hover:text-ink',
              )}
            >
              {key === 'with-sponsor' && !isOffice && toCheck === 0
                ? 'Waiting for you'
                : REVIEW_STAGES[key].label}{' '}
              · {count}
            </button>
          );
        })}
      </fieldset>

      <Card>
        {items.length === 0 ? (
          <EmptyState
            title="Nothing here"
            description={
              stage === 'with-line-manager'
                ? 'No updates are waiting for a line manager.'
                : stage === 'to-verify'
                  ? 'No updates are waiting for verification.'
                  : stage === 'with-sponsor'
                    ? 'No verified updates are waiting for confirmation.'
                    : 'No updates at this stage.'
            }
          />
        ) : (
          <Queue
            items={items}
            selectedId={selected?.initiativeId}
            onOpen={(id) => go({ initiative: id })}
          />
        )}
      </Card>

      {selected && (
        <SelectedReview
          periodId={period.data.id}
          initiativeId={selected.initiativeId}
          title={`${selected.code} · ${selected.title}`}
        />
      )}
    </div>
  );
}

function Queue({
  items,
  selectedId,
  onOpen,
}: {
  items: UpdateListItem[];
  selectedId: string | undefined;
  onOpen: (initiativeId: string) => void;
}) {
  const { organisation } = useSession();
  const th = 'px-3 py-2.5 text-left text-xs font-medium text-ink-muted';
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[48rem] text-sm">
        <caption className="sr-only">
          Updates in this stage, oldest submission first
        </caption>
        <thead className="bg-surface-muted">
          <tr>
            <th scope="col" className={cn(th, 'pl-5')}>
              Initiative
            </th>
            <th scope="col" className={th}>
              Owner
            </th>
            <th scope="col" className={th}>
              Status
            </th>
            <th scope="col" className={th}>
              Claimed
            </th>
            <th scope="col" className={th}>
              Planned
            </th>
            <th scope="col" className={th}>
              Verified
            </th>
            <th scope="col" className={th}>
              Evidence
            </th>
            <th scope="col" className={th}>
              Submitted
            </th>
            <th scope="col" className={cn(th, 'pr-5')}>
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.map((u) => {
            const behind =
              u.plannedProgress !== null &&
              u.claimedProgress < u.plannedProgress;
            return (
              <tr
                key={u.updateId}
                className={cn(
                  u.initiativeId === selectedId && 'bg-primary-soft',
                )}
              >
                <th
                  scope="row"
                  className="px-3 py-3 pl-5 text-left font-normal"
                >
                  <span className="block font-mono text-xs text-ink-muted">
                    {u.code}
                  </span>
                  <span className="block font-medium text-ink">{u.title}</span>
                </th>
                <td className="px-3 py-3">
                  {u.owner?.jobTitle ?? u.owner?.name ?? '—'}
                </td>
                <td className="px-3 py-3">
                  <Badge tone={statusOf(u).tone}>{statusOf(u).label}</Badge>
                </td>
                <td
                  className={cn('tabular px-3 py-3', behind && 'text-danger')}
                >
                  {formatPercent(u.claimedProgress)}
                </td>
                <td className="tabular px-3 py-3">
                  {formatPercent(u.plannedProgress)}
                </td>
                <td className="tabular px-3 py-3">
                  {formatPercent(u.verifiedProgress)}
                </td>
                <td className="px-3 py-3 text-xs">
                  {u.evidenceFlags > 0 ? (
                    <span className="font-medium text-danger">
                      {u.evidenceFlags} missing
                    </span>
                  ) : (
                    <span className="text-ink-muted">—</span>
                  )}
                </td>
                <td className="px-3 py-3 whitespace-nowrap text-ink-muted">
                  {u.submittedAt
                    ? formatInstantDate(u.submittedAt, organisation.timezone)
                    : '—'}
                </td>
                <td className="px-3 py-3 pr-5">
                  <Button
                    variant={
                      u.initiativeId === selectedId ? 'primary' : 'secondary'
                    }
                    size="sm"
                    aria-label={`Review ${u.code}`}
                    onClick={() => onOpen(u.initiativeId)}
                  >
                    Review
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SelectedReview({
  periodId,
  initiativeId,
  title,
}: {
  periodId: string;
  initiativeId: string;
  title: string;
}) {
  const form = useApiQuery('getUpdate', { params: { periodId, initiativeId } });
  return (
    <section aria-label={`Review of ${title}`} className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {form.isPending ? (
        <Skeleton className="h-96" />
      ) : form.isError ? (
        <Card>
          <ErrorState error={form.error} onRetry={() => void form.refetch()} />
        </Card>
      ) : (
        <ReviewPanel key={initiativeId} form={form.data} />
      )}
    </section>
  );
}
