import {
  INDICATOR_CATEGORY_LABELS,
  INDICATOR_FREQUENCY_LABELS,
  type IndicatorDetail,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { ExternalLink } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useApiMutation, useApiQuery } from '@/lib/api/query';
import { formatDate, formatInstantDate } from '@/lib/format';
import { IndicatorChart } from './indicator-chart';
import { IndicatorDialog } from './indicator-dialog';
import {
  describeIndicatorChange,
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
  const { latest, previous, change, unit, can } = indicator;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`Market indicators · ${INDICATOR_CATEGORY_LABELS[indicator.category]}`}
        title={indicator.name}
        description={indicator.description ?? undefined}
        actions={
          <Link
            to="/indicators"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            All indicators
          </Link>
        }
      />

      {indicator.archived && (
        <Alert tone="info">
          Archived: kept with its values, but no longer watched or listed.
        </Alert>
      )}
      {archive.isError && (
        <Alert tone="danger">{errorMessage(archive.error)}</Alert>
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

function Values({ indicator }: { indicator: IndicatorDetail }) {
  const { organisation } = useSession();
  const queryClient = useQueryClient();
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
              ? 'Record the latest figure from the source above, or upload several at once.'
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
              {indicator.values.map((v) => (
                <tr key={v.id} className="align-top">
                  <td className="py-2 pr-4 text-ink">{formatDate(v.date)}</td>
                  <td className="tabular py-2 pr-4 text-right text-ink">
                    {formatIndicatorValue(v.value, indicator.unit)}
                  </td>
                  <td className="py-2 pr-4 text-ink-muted">{v.note ?? '—'}</td>
                  <td className="py-2 pr-4 text-ink-muted">
                    {v.recordedBy?.name ?? '—'}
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
