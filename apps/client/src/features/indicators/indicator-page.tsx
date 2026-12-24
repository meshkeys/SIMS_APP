import {
  INDICATOR_CATEGORY_LABELS,
  INDICATOR_FEED_DETAILS,
  INDICATOR_FREQUENCY_LABELS,
  type IndicatorDetail,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { BackLink } from '@/components/ui/back-link';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useApiMutation, useApiQuery } from '@/lib/api/query';
import { formatDate, formatInstantDate } from '@/lib/format';
import { IndicatorChart } from './indicator-chart';
import { IndicatorDialog } from './indicator-dialog';
import {
  ASSUMPTION_STATE_DISPLAY,
  assumptionSentence,
  BENCHMARK_DISPLAY,
  describeIndicatorChange,
  fetchResultSentence,
  formatIndicatorChange,
  formatIndicatorValue,
} from './labels';

const route = getRouteApi('/app/indicators/$id');

/** One indicator: its trend, every value, and recording new ones (ADR-056). */
export function IndicatorPage() {
  const { id } = route.useParams();
  const indicator = useApiQuery('getIndicator', { params: { id } });
  if (indicator.isPending) return <Skeleton className="h-96" />;
  if (indicator.isError)
    return (
      <Card>
        <ErrorState
          error={indicator.error}
          onRetry={() => void indicator.refetch()}
        />
      </Card>
    );
  return <IndicatorView indicator={indicator.data} />;
}

function IndicatorView({ indicator }: { indicator: IndicatorDetail }) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const queryClient = useQueryClient();
  const archive = useApiMutation('updateIndicator', {
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const { organisation } = useSession();
  const [fetched, setFetched] = useState<{
    text: string;
    failed: boolean;
  } | null>(null);
  const fetchNow = useApiMutation('fetchIndicator', {
    onSuccess: async (result) => {
      setFetched({
        text: fetchResultSentence(result, indicator.unit),
        failed: result.problem !== null,
      });
      await queryClient.invalidateQueries();
    },
  });
  const { latest, previous, change, unit, can } = indicator;
  const feed = indicator.feed ? INDICATOR_FEED_DETAILS[indicator.feed] : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`Market indicators · ${INDICATOR_CATEGORY_LABELS[indicator.category]}`}
        title={indicator.name}
        description={indicator.description ?? undefined}
        back={<BackLink to="/indicators">Back to indicators</BackLink>}
      />

      {indicator.archived && (
        <Alert tone="info">
          Archived: kept with its values, but no longer watched or listed.
        </Alert>
      )}
      {archive.isError && (
        <Alert tone="danger">{errorMessage(archive.error)}</Alert>
      )}
      {fetched && (
        <Alert tone={fetched.failed ? 'warning' : 'success'}>
          {fetched.text}
        </Alert>
      )}
      {fetchNow.isError && (
        <Alert tone="danger">{errorMessage(fetchNow.error)}</Alert>
      )}
      {!fetched && indicator.feedProblem && !indicator.archived && (
        <Alert tone="warning" title="The last automatic fetch did not work">
          {indicator.feedProblem}
        </Alert>
      )}
      {indicator.usedForInflation && (
        <Alert tone="info" title="The inflation measure">
          Realised benefits are also shown after inflation, in the prices of the
          plan's start, using this rate.
        </Alert>
      )}

      <Card>
        <CardBody className="grid gap-6 md:grid-cols-[16rem_minmax(0,1fr)]">
          <dl className="flex flex-col gap-4 text-sm">
            <div>
              <dt className="text-xs text-ink-muted">Latest</dt>
              <dd className="tabular text-2xl font-semibold text-ink">
                {latest ? formatIndicatorValue(latest.value, unit) : '—'}
              </dd>
              <dd className="text-xs text-ink-muted">
                {latest ? formatDate(latest.date) : 'No value yet'}
              </dd>
            </div>
            {change !== null && previous && (
              <div>
                <dt className="text-xs text-ink-muted">
                  Change since {formatDate(previous.date)}
                </dt>
                <dd className="tabular text-ink">
                  {formatIndicatorChange(change, unit)}
                  <span className="sr-only">
                    , {describeIndicatorChange(change, unit)}
                  </span>
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-ink-muted">Published</dt>
              <dd className="text-ink">
                {INDICATOR_FREQUENCY_LABELS[indicator.frequency]}
                {indicator.stale && (
                  <Badge tone="warning" className="ml-2">
                    Needs updating
                  </Badge>
                )}
              </dd>
            </div>
            {indicator.source && (
              <div>
                <dt className="text-xs text-ink-muted">Source</dt>
                <dd className="text-ink">
                  {indicator.sourceUrl ? (
                    <a
                      href={indicator.sourceUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="font-medium text-primary underline-offset-4 hover:underline"
                    >
                      {indicator.source}
                      <ExternalLink
                        aria-hidden="true"
                        className="ml-1 inline size-3.5 align-[-2px]"
                      />
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    indicator.source
                  )}
                </dd>
              </div>
            )}
            {feed && (
              <div>
                <dt className="text-xs text-ink-muted">
                  Fetched automatically
                </dt>
                <dd className="text-ink">{feed.label}</dd>
                <dd className="text-xs text-ink-muted">
                  {indicator.feedCheckedAt
                    ? `Last checked ${formatInstantDate(indicator.feedCheckedAt, organisation.timezone)}`
                    : 'Not checked yet'}
                </dd>
                {can.manage && !indicator.archived && (
                  <dd className="mt-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={fetchNow.isPending}
                      onClick={() => {
                        setFetched(null);
                        fetchNow.mutate({ params: { id: indicator.id } });
                      }}
                    >
                      {!fetchNow.isPending && <RefreshCw aria-hidden="true" />}
                      Fetch latest values
                    </Button>
                  </dd>
                )}
              </div>
            )}
          </dl>
          {indicator.values.length >= 2 ? (
            <IndicatorChart
              values={indicator.values}
              unit={unit}
              name={indicator.name}
            />
          ) : (
            <EmptyState
              className="py-6"
              title="Not enough values for a trend yet"
              description="The line appears once two values are recorded."
            />
          )}
        </CardBody>
      </Card>

      {can.manage && !indicator.archived && (
        <RecordValue indicator={indicator} />
      )}

      {indicator.dependents.length > 0 && <Dependents indicator={indicator} />}

      {(indicator.comparedKpis.length > 0 ||
        (can.manage && !indicator.archived)) && (
        <ComparedKpis indicator={indicator} />
      )}

      <Values indicator={indicator} />

      {can.manage && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Change details
          </Button>
          <Button
            variant="secondary"
            loading={archive.isPending}
            onClick={() =>
              archive.mutate({
                params: { id: indicator.id },
                body: { archived: !indicator.archived },
              })
            }
          >
            {indicator.archived ? 'Watch it again' : 'Archive'}
          </Button>
          {unit.trim() === '%' && !indicator.archived && (
            <Button
              variant="secondary"
              loading={archive.isPending}
              onClick={() =>
                archive.mutate({
                  params: { id: indicator.id },
                  body: { usedForInflation: !indicator.usedForInflation },
                })
              }
            >
              {indicator.usedForInflation
                ? 'Stop using for inflation'
                : 'Use for inflation'}
            </Button>
          )}
          {can.delete && (
            <Button variant="ghost" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          )}
        </div>
      )}

      {editing && (
        <IndicatorDialog
          indicator={indicator}
          onClose={() => setEditing(false)}
        />
      )}
      {deleting && (
        <DeleteIndicator
          indicator={indicator}
          onClose={() => setDeleting(false)}
        />
      )}
    </div>
  );
}

function RecordValue({ indicator }: { indicator: IndicatorDetail }) {
  const queryClient = useQueryClient();
  const [date, setDate] = useState('');
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<string | null>(null);
  const record = useApiMutation('recordIndicatorValue', {
    onError: (error) => setErrors(error.fieldErrors),
    onSuccess: async () => {
      setSaved(
        `Recorded ${formatIndicatorValue(Number(value.replace(/,/g, '')), indicator.unit)} for ${formatDate(date)}.`,
      );
      setDate('');
      setValue('');
      setNote('');
      await queryClient.invalidateQueries();
    },
  });
  const failed = record.error;
  const fieldNamed =
    failed instanceof ApiError && Object.keys(failed.fieldErrors).length > 0;
  const replaces = indicator.values.find((v) => v.date === date);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSaved(null);
    const local: Record<string, string> = {};
    const number = Number(value.replace(/,/g, '').trim());
    if (!date) local.date = 'Give the date the value is for';
    if (!value.trim()) local.value = 'Give the value';
    else if (!Number.isFinite(number))
      local.value = 'Write the value as a number, e.g. 34.6 or 1520.50';
    setErrors(local);
    if (Object.keys(local).length) return;
    record.mutate({
      params: { id: indicator.id },
      body: { date, value: number, note: note.trim() || null },
    });
  };

  return (
    <Card>
      <CardHeader
        title="Record a value"
        description={
          indicator.frequency === 'MONTHLY'
            ? 'Use the last day of the month the figure is for, e.g. 30 Nov for November.'
            : indicator.frequency === 'QUARTERLY'
              ? 'Use the last day of the quarter the figure is for.'
              : indicator.frequency === 'WHEN_CHANGED'
                ? 'Use the date the change was announced.'
                : 'Use the date the figure is for.'
        }
      />
      <CardBody>
        <form
          noValidate
          onSubmit={submit}
          className="grid gap-4 sm:grid-cols-[11rem_11rem_minmax(0,1fr)_auto] sm:items-start"
        >
          {failed && !fieldNamed && (
            <Alert tone="danger" className="sm:col-span-4">
              {errorMessage(failed)}
            </Alert>
          )}
          <Field label="Date" error={errors.date} required>
            {(c) => (
              <Input
                {...c}
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            )}
          </Field>
          <Field
            label={`Value (${indicator.unit})`}
            error={errors.value}
            required
          >
            {(c) => (
              <Input
                {...c}
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Note"
            hint="Where it came from, if that helps others check it"
            error={errors.note}
          >
            {(c) => (
              <Input
                {...c}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" loading={record.isPending} className="sm:mt-6">
            {replaces ? 'Correct it' : 'Record'}
          </Button>
          {replaces && (
            <p className="text-sm text-ink-muted sm:col-span-4">
              {formatIndicatorValue(replaces.value, indicator.unit)} is already
              recorded for {formatDate(date)}; recording replaces it.
            </p>
          )}
        </form>
        {saved && (
          <Alert tone="success" className="mt-4">
            {saved}
          </Alert>
        )}
      </CardBody>
    </Card>
  );
}

/** Units match when they read the same, ignoring case and spaces. */
const sameUnit = (a: string, b: string) =>
  a.replace(/\s+/g, '').toLowerCase() === b.replace(/\s+/g, '').toLowerCase();

/**
 * KPIs compared with this indicator (slice 51c): where each stands at its
 * latest reading. The Strategy Office adds and removes them.
 */
function ComparedKpis({ indicator }: { indicator: IndicatorDetail }) {
  const queryClient = useQueryClient();
  const manage = indicator.can.manage && !indicator.archived;
  // The current plan's KPIs, with their units.
  const kpis = useApiQuery(
    'getPerformance',
    { query: {} },
    { enabled: manage },
  );
  const [kpiId, setKpiId] = useState('');
  const link = useApiMutation('updateKpi', {
    onSuccess: async () => {
      setKpiId('');
      await queryClient.invalidateQueries();
    },
  });
  const compared = new Set(indicator.comparedKpis.map((k) => k.id));
  const choices = (kpis.data?.scorecard ?? []).filter(
    (k) => sameUnit(k.unit, indicator.unit) && !compared.has(k.id),
  );
  return (
    <Card aria-labelledby="compared-title">
      <CardHeader
        titleId="compared-title"
        title="KPIs compared with it"
        description={`Each KPI's latest reading against this indicator on the same date. Only KPIs measured in ${indicator.unit} can be compared.`}
      />
      {indicator.comparedKpis.length > 0 && (
        <ul className="divide-y divide-border border-b border-border">
          {indicator.comparedKpis.map((k) => (
            <li
              key={k.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium text-ink">
                  {k.code} · {k.name}
                </p>
                <p className="text-ink-muted">
                  {k.latest
                    ? `${formatIndicatorValue(k.latest.value, indicator.unit)} on ${formatDate(k.latest.date)}`
                    : 'No verified reading yet'}
                  {k.gap !== null &&
                    ` · ${formatIndicatorChange(k.gap, indicator.unit)} against it`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {k.position && (
                  <Badge tone={BENCHMARK_DISPLAY[k.position].tone}>
                    {BENCHMARK_DISPLAY[k.position].label}
                  </Badge>
                )}
                {manage && (
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={
                      link.isPending && link.variables.params.id === k.id
                    }
                    onClick={() =>
                      link.mutate({
                        params: { id: k.id },
                        body: { benchmarkIndicatorId: null },
                      })
                    }
                  >
                    Stop comparing<span className="sr-only"> {k.name}</span>
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {manage && (
        <CardBody>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (kpiId)
                link.mutate({
                  params: { id: kpiId },
                  body: { benchmarkIndicatorId: indicator.id },
                });
            }}
          >
            <Field label="Compare a KPI" className="min-w-64 flex-1">
              {(c) => (
                <Select
                  {...c}
                  value={kpiId}
                  onChange={(e) => setKpiId(e.target.value)}
                  disabled={choices.length === 0}
                >
                  <option value="">
                    {kpis.isPending
                      ? 'Loading KPIs…'
                      : choices.length === 0
                        ? `No other KPIs measured in ${indicator.unit}`
                        : 'Choose…'}
                  </option>
                  {choices.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.code} · {k.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Button
              type="submit"
              variant="secondary"
              disabled={!kpiId}
              loading={link.isPending && !!kpiId}
            >
              Compare
            </Button>
          </form>
          {link.error && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {errorMessage(link.error)}
            </p>
          )}
        </CardBody>
      )}
    </Card>
  );
}

/** The initiatives whose assumptions rest on this indicator (slice 51b). */
function Dependents({ indicator }: { indicator: IndicatorDetail }) {
  return (
    <Card aria-labelledby="dependents-title">
      <CardHeader
        titleId="dependents-title"
        title="Initiatives that depend on it"
        description="Each is checked whenever a value is recorded, corrected or removed."
      />
      <ul className="divide-y divide-border">
        {indicator.dependents.map((d) => {
          const state = ASSUMPTION_STATE_DISPLAY[d.state];
          return (
            <li
              key={d.assumptionId}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
            >
              <div className="min-w-0">
                <Link
                  to="/initiatives/$id"
                  params={{ id: d.initiative.id }}
                  search={{ tab: 'assumptions' }}
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  {d.initiative.code} · {d.initiative.title}
                </Link>
                <p className="text-ink-muted">
                  {assumptionSentence({ ...d, indicator })}
                </p>
              </div>
              <Badge tone={state.tone} dot>
                {state.label}
              </Badge>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Values shown before "Show all": a daily feed brings hundreds. */
const FIRST_VALUES = 30;

function Values({ indicator }: { indicator: IndicatorDetail }) {
  const { organisation } = useSession();
  const queryClient = useQueryClient();
  const [all, setAll] = useState(false);
  const shown = all
    ? indicator.values
    : indicator.values.slice(0, FIRST_VALUES);
  const remove = useApiMutation('removeIndicatorValue', {
    onSuccess: () => queryClient.invalidateQueries(),
  });
  return (
    <Card>
      <CardHeader title="Values" description="Newest first." />
      {indicator.values.length === 0 ? (
        <EmptyState
          className="py-6"
          title="No values yet"
          description={
            indicator.can.manage
              ? indicator.feed
                ? 'Fetch the latest values from the source above, or record one by hand.'
                : 'Record the latest figure from the source above, or upload several at once.'
              : 'The Strategy Office records them from the source.'
          }
        />
      ) : (
        <div className="overflow-x-auto px-5 pb-5">
          {remove.isError && (
            <Alert tone="danger" className="mb-3">
              {errorMessage(remove.error)}
            </Alert>
          )}
          <table className="w-full min-w-[36rem] text-left text-sm">
            <caption className="sr-only">
              Every value of {indicator.name}, newest first
            </caption>
            <thead className="border-b border-border text-xs text-ink-muted">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Date
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  Value
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Note
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Recorded by
                </th>
                {indicator.can.manage && (
                  <th scope="col" className="py-2 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((v) => (
                <tr key={v.id} className="align-top">
                  <td className="py-2 pr-4 text-ink">{formatDate(v.date)}</td>
                  <td className="tabular py-2 pr-4 text-right text-ink">
                    {formatIndicatorValue(v.value, indicator.unit)}
                  </td>
                  <td className="py-2 pr-4 text-ink-muted">{v.note ?? '—'}</td>
                  <td className="py-2 pr-4 text-ink-muted">
                    {v.recordedBy?.name ??
                      (v.note?.includes('fetched automatically')
                        ? 'SIMS'
                        : '—')}
                    <span className="block text-xs">
                      {formatInstantDate(v.recordedAt, organisation.timezone)}
                    </span>
                  </td>
                  {indicator.can.manage && (
                    <td className="py-2 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove the value for ${formatDate(v.date)}`}
                        loading={
                          remove.isPending &&
                          remove.variables?.params.id === v.id
                        }
                        onClick={() => remove.mutate({ params: { id: v.id } })}
                      >
                        Remove
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length < indicator.values.length && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-3"
              onClick={() => setAll(true)}
            >
              Show all {indicator.values.length} values
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function DeleteIndicator({
  indicator,
  onClose,
}: {
  indicator: IndicatorDetail;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const remove = useApiMutation('deleteIndicator', {
    onSuccess: async () => {
      onClose();
      await navigate({ to: '/indicators' });
      await queryClient.invalidateQueries();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Delete ${indicator.name}?`}
      description="For an indicator added by mistake. It has no values, so nothing else is lost."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() => remove.mutate({ params: { id: indicator.id } })}
          >
            Delete
          </Button>
        </>
      }
    >
      {remove.isError ? (
        <Alert tone="danger">{errorMessage(remove.error)}</Alert>
      ) : (
        <p className="text-sm text-ink">
          To stop watching one that has values, archive it instead.
        </p>
      )}
    </Dialog>
  );
}
