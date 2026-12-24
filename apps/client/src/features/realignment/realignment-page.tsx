import {
  EARLY_WARNING_LABELS,
  REALIGNMENT_DECISION_LABELS,
  type RealignmentReview,
  type RealignmentRow,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router';
import { CalendarCheck, Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useApiMutation, useApiQuery } from '@/lib/api/query';
import { formatInstantDay, formatPercent } from '@/lib/format';
import { HEALTH_DISPLAY } from '@/lib/health';
import { STATUS_LABELS } from '../initiative/labels';
import { DecideDialog } from './decide-dialog';
import { closingSummary, countsLine, DECISION_TONES } from './labels';

const route = getRouteApi('/app/realignment');

/**
 * The quarterly realignment review (slice 51f, ADR-061): every initiative in
 * delivery with what has changed, each given a priority and a decision. The
 * open review shows first; past ones stay to read.
 */
export function RealignmentPage() {
  const search = route.useSearch();
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);
  const list = useApiQuery('listRealignmentReviews', {});
  const reviews = list.data?.reviews ?? [];
  const selected =
    search.review ??
    (reviews.find((r) => r.status === 'OPEN') ?? reviews[0])?.id;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Command"
        title="Quarterly review"
        description="Each quarter, every initiative in delivery against what has changed, with a priority and a decision: continue, speed up, pause or stop."
        actions={
          list.data?.can.open && (
            <Button onClick={() => setStarting(true)}>
              <Plus aria-hidden="true" />
              Start the {list.data.suggestedTitle}
            </Button>
          )
        }
      />

      {list.isPending ? (
        <Skeleton className="h-64" />
      ) : list.isError ? (
        <Card>
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        </Card>
      ) : !selected ? (
        <Card>
          <EmptyState
            icon={<CalendarCheck />}
            title="No reviews yet"
            description={
              list.data.can.open
                ? 'Start one to look at every initiative in delivery: its health, early warnings and broken assumptions, then decide its priority and whether it continues, speeds up, pauses or stops.'
                : 'The Strategy Office or the MD/CEO starts one each quarter.'
            }
            action={
              list.data.can.open && (
                <Button onClick={() => setStarting(true)}>
                  Start the {list.data.suggestedTitle}
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <>
          {reviews.length > 1 && (
            <Field label="Review" className="max-w-sm">
              {(c) => (
                <Select
                  {...c}
                  value={selected}
                  onChange={(e) =>
                    void navigate({
                      to: '/realignment',
                      search: { review: e.target.value },
                    })
                  }
                >
                  {reviews.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title} · {r.status === 'OPEN' ? 'open' : 'closed'}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <ReviewView id={selected} />
        </>
      )}

      {starting && list.data && (
        <StartDialog
          suggested={list.data.suggestedTitle}
          onClose={() => setStarting(false)}
          onStarted={(id) =>
            void navigate({ to: '/realignment', search: { review: id } })
          }
        />
      )}
    </div>
  );
}

function ReviewView({ id }: { id: string }) {
  const timeZone = useSession().organisation.timezone;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const review = useApiQuery('getRealignmentReview', { params: { id } });
  const [deciding, setDeciding] = useState<RealignmentRow | null>(null);
  const [closing, setClosing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const continueRest = useApiMutation('continueRestOfRealignment', {
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const discard = useApiMutation('removeRealignmentReview', {
    onSuccess: async () => {
      setDiscarding(false);
      await navigate({ to: '/realignment', search: {} });
      await queryClient.invalidateQueries();
    },
  });

  if (review.isPending) return <Skeleton className="h-96" />;
  if (review.isError)
    return (
      <Card>
        <ErrorState
          error={review.error}
          onRetry={() => void review.refetch()}
        />
      </Card>
    );
  const r = review.data;
  const open = r.status === 'OPEN';
  const missing = r.counts.initiatives - r.counts.decided;
  const canContinue = open && missing > 0 && r.can.decide;

  return (
    <>
      <Card aria-labelledby="review-title">
        <CardHeader
          titleId="review-title"
          title={r.title}
          description={
            open
              ? `Open · started by ${r.openedBy?.name ?? 'someone'} on ${formatInstantDay(r.openedAt, timeZone)} · ${r.plan.name}`
              : `Closed by ${r.closedBy?.name ?? 'someone'} on ${formatInstantDay(r.closedAt!, timeZone)} · ${r.plan.name}`
          }
          action={
            (r.can.close || r.can.remove || canContinue) && (
              <div className="flex flex-wrap justify-end gap-2">
                {canContinue && (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={continueRest.isPending}
                    onClick={() =>
                      continueRest.mutate({ params: { id: r.id } })
                    }
                  >
                    Continue the rest ({missing})
                  </Button>
                )}
                {r.can.remove && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setDiscarding(true)}
                  >
                    Discard
                  </Button>
                )}
                {r.can.close && (
                  <Button size="sm" onClick={() => setClosing(true)}>
                    Close the review
                  </Button>
                )}
              </div>
            )
          }
        />
        <CardBody className="flex flex-col gap-3 pt-0">
          <p className="text-sm text-ink">{countsLine(r.counts)}</p>
          {canContinue && (
            <p className="max-w-2xl text-sm text-ink-muted">
              Decide on each initiative, then close the review: priorities are
              set, paused work goes on hold, stopped work is cancelled, and
              owners and sponsors are told. Continue the rest marks every
              initiative not yet decided as continue.
            </p>
          )}
          {continueRest.isError && (
            <Alert tone="danger">{errorMessage(continueRest.error)}</Alert>
          )}
          {r.summary && (
            <blockquote className="border-l-4 border-gold pl-3 text-sm text-ink">
              {r.summary}
            </blockquote>
          )}
        </CardBody>
      </Card>

      {r.gaps.length > 0 && (
        <Card aria-labelledby="gaps-title">
          <CardHeader
            titleId="gaps-title"
            title={`Objectives with nothing in delivery · ${r.gaps.length}`}
            description="No initiative running or paused delivers them. Start one, or decide they wait."
          />
          <CardBody className="pt-0">
            <ul className="divide-y divide-border">
              {r.gaps.map((g) => (
                <li key={g.id} className="py-2">
                  <Link
                    to="/strategy"
                    search={{ element: g.id }}
                    className="font-medium text-ink underline-offset-4 hover:text-primary hover:underline"
                  >
                    <span className="mr-2 font-mono text-xs text-ink-muted">
                      {g.code}
                    </span>
                    {g.title}
                  </Link>
                  {g.pillar && (
                    <p className="text-xs text-ink-muted">
                      {g.pillar.code} · {g.pillar.title}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}

      <Card aria-labelledby="rows-title">
        <CardHeader
          titleId="rows-title"
          title={`Initiatives in delivery · ${r.rows.length}`}
          description={
            open
              ? 'Those needing attention first: red, broken assumptions or heading for red, then other early warnings, then amber.'
              : 'As they were when the review closed.'
          }
        />
        <CardBody className="pt-0">
          {r.rows.length === 0 ? (
            <EmptyState title="Nothing in delivery" />
          ) : (
            <ul className="divide-y divide-border">
              {r.rows.map((row) => (
                <ReviewRow
                  key={row.initiative.id}
                  row={row}
                  open={open}
                  canDecide={r.can.decide}
                  onDecide={() => setDeciding(row)}
                />
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {deciding && (
        <DecideDialog
          reviewId={r.id}
          row={deciding}
          onClose={() => setDeciding(null)}
        />
      )}
      {closing && <CloseDialog review={r} onClose={() => setClosing(false)} />}
      {discarding && (
        <Dialog
          open
          onOpenChange={(o) => !o && setDiscarding(false)}
          title={`Discard the ${r.title}?`}
          description="Its decisions go with it. Nothing has changed on the initiatives."
          footer={
            <>
              <Button variant="secondary" onClick={() => setDiscarding(false)}>
                Keep it
              </Button>
              <Button
                variant="danger"
                loading={discard.isPending}
                onClick={() => discard.mutate({ params: { id: r.id } })}
              >
                Discard
              </Button>
            </>
          }
        >
          {discard.isError ? (
            <Alert tone="danger">{errorMessage(discard.error)}</Alert>
          ) : (
            <p className="text-sm text-ink">
              {countsLine(r.counts)}. You can start another at any time.
            </p>
          )}
        </Dialog>
      )}
    </>
  );
}

function ReviewRow({
  row,
  open,
  canDecide,
  onDecide,
}: {
  row: RealignmentRow;
  open: boolean;
  canDecide: boolean;
  onDecide: () => void;
}) {
  const { initiative, signals, decision } = row;
  const health = HEALTH_DISPLAY[signals.health];
  const behind = signals.plannedProgress - signals.verifiedProgress;
  return (
    <li className="grid gap-3 py-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/initiatives/$id"
            params={{ id: initiative.id }}
            className="font-medium text-ink underline-offset-4 hover:text-primary hover:underline"
          >
            <span className="mr-2 font-mono text-xs text-ink-muted">
              {initiative.code}
            </span>
            {initiative.title}
          </Link>
          <Badge tone={health.tone}>{health.label}</Badge>
          {initiative.status === 'ON_HOLD' && (
            <Badge tone="neutral">On hold</Badge>
          )}
        </div>
        <p className="text-xs text-ink-muted">
          {[
            initiative.pillar &&
              `${initiative.pillar.code} · ${initiative.pillar.title}`,
            initiative.owner?.name,
            `Priority ${initiative.priority}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className="mt-1 text-sm text-ink">
          {formatPercent(signals.verifiedProgress)} done vs{' '}
          {formatPercent(signals.plannedProgress)} planned
          {behind >= 0.5 && (
            <span className="text-ink-muted">
              {' '}
              · {Math.round(behind)} pp behind
            </span>
          )}
        </p>
        {(signals.brokenAssumptions.length > 0 ||
          signals.earlyWarnings.length > 0) && (
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {signals.brokenAssumptions.map((a) => (
              <li key={a} className="text-danger">
                <span className="font-semibold">Assumption broken:</span> {a}
              </li>
            ))}
            {signals.earlyWarnings.map((w) => (
              <li key={w.kind} className="text-ink">
                <span className="font-semibold">
                  {EARLY_WARNING_LABELS[w.kind]}:
                </span>{' '}
                {w.detail}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-col items-start gap-2 lg:items-end lg:text-right">
        {decision ? (
          <>
            <div className="flex flex-wrap items-center gap-2 lg:justify-end">
              <Badge tone={DECISION_TONES[decision.decision]}>
                {REALIGNMENT_DECISION_LABELS[decision.decision]}
              </Badge>
              <span className="text-sm text-ink">
                Priority {decision.priority}
                {decision.priority !== initiative.priority &&
                  ` (was ${initiative.priority})`}
              </span>
            </div>
            {decision.reason && (
              <p className="text-sm text-ink-muted">{decision.reason}</p>
            )}
            {row.statusAfter && (
              <p className="text-xs text-ink-muted">
                Moved to {STATUS_LABELS[row.statusAfter]}
              </p>
            )}
          </>
        ) : (
          open && <p className="text-sm text-ink-muted">Not decided yet</p>
        )}
        {canDecide && (
          <Button
            variant={decision ? 'secondary' : 'primary'}
            size="sm"
            onClick={onDecide}
            aria-label={`${decision ? 'Change the decision on' : 'Decide on'} ${initiative.code}`}
          >
            {decision ? 'Change' : 'Decide'}
          </Button>
        )}
      </div>
    </li>
  );
}

function StartDialog({
  suggested,
  onClose,
  onStarted,
}: {
  suggested: string;
  onClose: () => void;
  onStarted: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(suggested);
  const start = useApiMutation('openRealignmentReview', {
    onSuccess: async (review) => {
      await queryClient.invalidateQueries();
      onClose();
      onStarted(review.id);
    },
  });
  const fieldError =
    start.error instanceof ApiError ? start.error.fieldErrors.title : undefined;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    start.mutate({ body: { title: title.trim() || undefined } });
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Start a quarterly review"
      description="It covers every initiative running or on hold in the current plan. Nothing changes until you close it."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="start-review" loading={start.isPending}>
            Start the review
          </Button>
        </>
      }
    >
      <form
        id="start-review"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {start.error && !fieldError && (
          <Alert tone="danger">{errorMessage(start.error)}</Alert>
        )}
        <Field label="Name" error={fieldError} required>
          {(c) => (
            <Input
              {...c}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function CloseDialog({
  review,
  onClose,
}: {
  review: RealignmentReview;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [summary, setSummary] = useState('');
  const close = useApiMutation('closeRealignmentReview', {
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onClose();
    },
  });
  const missing = review.counts.initiatives - review.counts.decided;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Close the ${review.title}?`}
      description="Its decisions are carried out now and cannot be changed afterwards."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="close-review"
            loading={close.isPending}
            disabled={missing > 0}
          >
            Close and carry out
          </Button>
        </>
      }
    >
      <form
        id="close-review"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          close.mutate({
            params: { id: review.id },
            body: { summary: summary.trim() || null },
          });
        }}
        className="flex flex-col gap-4"
      >
        {close.isError && (
          <Alert tone="danger">{errorMessage(close.error)}</Alert>
        )}
        {missing > 0 ? (
          <Alert tone="warning">
            {missing === 1
              ? '1 initiative still needs a decision.'
              : `${missing} initiatives still need a decision.`}
          </Alert>
        ) : (
          <p className="text-sm text-ink">
            {closingSummary(review)} Owners and sponsors are told of every
            change.
          </p>
        )}
        <Field
          label="Summary"
          hint="What the review concluded, for the record. Optional."
        >
          {(c) => (
            <Textarea
              {...c}
              rows={3}
              maxLength={4000}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
