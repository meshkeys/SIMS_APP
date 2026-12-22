import {
  type AssumptionDirection,
  type AssumptionView,
  type InitiativeAssumptions,
  type Severity,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Anchor } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { formatDate, formatMoney } from '@/lib/format';
import { SEVERITY_DISPLAY } from '@/lib/health';
import {
  ASSUMPTION_STATE_DISPLAY,
  assumptionSentence,
  formatIndicatorValue,
} from '../indicators/labels';

function useApply(initiativeId: string) {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      queryKey: apiKey('listInitiativeAssumptions', {
        params: { id: initiativeId },
      }),
    });
}

type Dialogs =
  | { kind: 'add' }
  | { kind: 'edit'; assumption: AssumptionView }
  | { kind: 'remove'; assumption: AssumptionView }
  | null;

/**
 * The initiative's Assumptions tab (slice 51b, ADR-057): what it depends on
 * in the market, against the indicators the Strategy Office keeps. A new
 * value that breaks one alerts the owner and sponsor and opens an escalation.
 */
export function AssumptionsTab({ initiativeId }: { initiativeId: string }) {
  const query = useApiQuery('listInitiativeAssumptions', {
    params: { id: initiativeId },
  });
  const [dialog, setDialog] = useState<Dialogs>(null);
  const close = () => setDialog(null);

  if (query.isPending)
    return (
      <div className="flex flex-col gap-4">
        <output className="sr-only">Loading assumptions…</output>
        <Skeleton className="h-32" />
      </div>
    );
  if (query.isError)
    return (
      <Card>
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          title="The assumptions could not be loaded"
        />
      </Card>
    );

  const sheet = query.data;
  const broken = sheet.items.filter((a) => a.state === 'BROKEN').length;

  return (
    <div className="flex flex-col gap-5">
      {broken > 0 && (
        <Alert
          tone="danger"
          title={
            broken === 1
              ? 'An assumption is broken'
              : `${broken} assumptions are broken`
          }
        >
          The market has moved past what this initiative was planned on. An
          escalation asks for a decision: go on, change course or pause.
        </Alert>
      )}
      {sheet.items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Anchor />}
            title="No assumptions yet"
            description={
              sheet.can.add
                ? 'State what this initiative depends on outside the company, e.g. the naira stays at or below 1,600 per dollar. When a new value breaks it, the owner and sponsor are told and an escalation asks for a decision.'
                : 'Nobody has stated what this initiative depends on in the market yet.'
            }
            action={
              sheet.can.add && (
                <Button onClick={() => setDialog({ kind: 'add' })}>
                  Add assumption
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-4">
            {sheet.items.map((assumption) => (
              <li key={assumption.id}>
                <AssumptionCard
                  assumption={assumption}
                  currency={sheet.currency}
                  onEdit={() => setDialog({ kind: 'edit', assumption })}
                  onRemove={() => setDialog({ kind: 'remove', assumption })}
                />
              </li>
            ))}
          </ul>
          {sheet.can.add && (
            <div className="flex justify-end">
              <Button
                variant="secondary"
                onClick={() => setDialog({ kind: 'add' })}
              >
                Add assumption
              </Button>
            </div>
          )}
        </>
      )}

      {dialog?.kind === 'add' && (
        <AssumptionDialog
          initiativeId={initiativeId}
          sheet={sheet}
          onClose={close}
        />
      )}
      {dialog?.kind === 'edit' && (
        <AssumptionDialog
          initiativeId={initiativeId}
          sheet={sheet}
          assumption={dialog.assumption}
          onClose={close}
        />
      )}
      {dialog?.kind === 'remove' && (
        <RemoveAssumptionDialog
          initiativeId={initiativeId}
          assumption={dialog.assumption}
          onClose={close}
        />
      )}
    </div>
  );
}

function AssumptionCard({
  assumption: a,
  currency,
  onEdit,
  onRemove,
}: {
  assumption: AssumptionView;
  currency: string;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const state = ASSUMPTION_STATE_DISPLAY[a.state];
  const titleId = `assumption-${a.id}`;
  const unit = a.indicator.unit;
  return (
    <Card aria-labelledby={titleId}>
      <CardHeader
        titleId={titleId}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {assumptionSentence(a)}
            <Badge tone={state.tone} dot>
              {state.label}
            </Badge>
          </span>
        }
        description={a.impact ?? undefined}
        action={
          a.can.edit && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="secondary" onClick={onEdit}>
                Change
              </Button>
              <Button size="sm" variant="ghost" onClick={onRemove}>
                Remove
              </Button>
            </div>
          )
        }
      />
      <CardBody className="flex flex-col gap-3 text-sm">
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium tracking-wide text-ink-muted uppercase">
              Latest value
            </dt>
            <dd className="mt-1 text-ink">
              {a.indicator.latest ? (
                <>
                  <span className="font-semibold tabular-nums">
                    {formatIndicatorValue(a.indicator.latest.value, unit)}
                  </span>{' '}
                  <span className="text-ink-muted">
                    on {formatDate(a.indicator.latest.date)}
                  </span>
                </>
              ) : (
                <span className="text-ink-muted">None recorded</span>
              )}
              {a.indicator.stale && (
                <Badge tone="warning" className="ml-2">
                  Needs updating
                </Badge>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium tracking-wide text-ink-muted uppercase">
              If it breaks
            </dt>
            <dd className="mt-1 text-ink">
              {SEVERITY_DISPLAY[a.severity].label} escalation
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium tracking-wide text-ink-muted uppercase">
              Benefit at risk
            </dt>
            <dd className="mt-1 text-ink tabular-nums">
              {a.benefitAtRisk === null
                ? '—'
                : formatMoney(a.benefitAtRisk, currency)}
            </dd>
          </div>
        </dl>
        {a.broken && (
          <p className="text-danger">
            Broken by {formatIndicatorValue(a.broken.value, unit)} on{' '}
            {formatDate(a.broken.date)}.
          </p>
        )}
        {a.escalation && (
          <p className="text-ink-muted">
            {a.escalation.status === 'OPEN'
              ? 'Waiting for a decision: '
              : 'Escalated as '}
            <Link
              to="/risks"
              search={{ escalation: a.escalation.id }}
              className="font-medium text-primary underline underline-offset-4 hover:no-underline"
            >
              {a.escalation.reference}
            </Link>
          </p>
        )}
        <p>
          <Link
            to="/indicators/$id"
            params={{ id: a.indicator.id }}
            className="text-primary underline underline-offset-4 hover:no-underline"
          >
            See {a.indicator.name}
          </Link>
        </p>
      </CardBody>
    </Card>
  );
}

const toNumber = (text: string) => {
  const cleaned = text.replace(/[,\s₦$%]/g, '');
  return cleaned === '' ? null : Number(cleaned);
};

/** Add an assumption, or change one (its threshold after a decision, say). */
function AssumptionDialog({
  initiativeId,
  sheet,
  assumption,
  onClose,
}: {
  initiativeId: string;
  sheet: InitiativeAssumptions;
  assumption?: AssumptionView;
  onClose: () => void;
}) {
  const apply = useApply(initiativeId);
  const indicators = useApiQuery(
    'listIndicators',
    { query: { archived: 'false' } },
    { enabled: !assumption },
  );
  const [indicatorId, setIndicatorId] = useState(
    assumption?.indicator.id ?? '',
  );
  const [direction, setDirection] = useState<AssumptionDirection>(
    assumption?.direction ?? 'AT_MOST',
  );
  const [threshold, setThreshold] = useState(
    assumption ? String(assumption.threshold) : '',
  );
  const [severity, setSeverity] = useState<Severity>(
    assumption?.severity ?? 'HIGH',
  );
  const [benefit, setBenefit] = useState(
    assumption?.benefitAtRisk == null ? '' : String(assumption.benefitAtRisk),
  );
  const [impact, setImpact] = useState(assumption?.impact ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onError = (error: ApiError) => setErrors(error.fieldErrors);
  const onSuccess = async () => {
    await apply();
    onClose();
  };
  const create = useApiMutation('addInitiativeAssumption', {
    onError,
    onSuccess,
  });
  const update = useApiMutation('updateAssumption', { onError, onSuccess });
  const saving = create.isPending || update.isPending;
  const failed = create.error ?? update.error;
  const fieldNamed =
    failed instanceof ApiError && Object.keys(failed.fieldErrors).length > 0;

  const chosen = assumption
    ? assumption.indicator
    : indicators.data?.items.find((i) => i.id === indicatorId);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const local: Record<string, string> = {};
    const value = toNumber(threshold);
    const atRisk = toNumber(benefit);
    if (!assumption && !indicatorId) local.indicatorId = 'Choose an indicator';
    if (value === null || !Number.isFinite(value))
      local.threshold = 'Enter a number';
    if (atRisk !== null && (!Number.isFinite(atRisk) || atRisk < 0))
      local.benefitAtRisk = 'Enter an amount of 0 or more';
    setErrors(local);
    if (Object.keys(local).length) return;
    const body = {
      direction,
      threshold: value!,
      severity,
      benefitAtRisk: atRisk,
      impact: impact.trim() || null,
    };
    if (assumption) update.mutate({ params: { id: assumption.id }, body });
    else
      create.mutate({ params: { id: initiativeId }, body: { ...body, indicatorId } });
  };

  const noIndicators =
    !assumption && indicators.data && indicators.data.items.length === 0;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={assumption ? 'Change the assumption' : 'Add an assumption'}
      description="Something outside the company this initiative depends on, against an indicator the Strategy Office keeps."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="assumption"
            loading={saving}
            disabled={!!noIndicators}
          >
            {assumption ? 'Save' : 'Add assumption'}
          </Button>
        </>
      }
    >
      <form
        id="assumption"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {failed && !fieldNamed && (
          <Alert tone="danger">{errorMessage(failed)}</Alert>
        )}
        {noIndicators && (
          <Alert tone="info">
            No market indicators are being watched yet. The Strategy Office
            adds them under Market indicators.
          </Alert>
        )}
        {assumption ? (
          <p className="text-sm text-ink">
            <span className="text-ink-muted">Indicator: </span>
            {assumption.indicator.name}
          </p>
        ) : (
          <Field label="Indicator" error={errors.indicatorId} required>
            {(c) => (
              <Select
                {...c}
                value={indicatorId}
                onChange={(e) => setIndicatorId(e.target.value)}
              >
                <option value="">Choose…</option>
                {indicators.data?.items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                    {i.latest
                      ? ` (now ${formatIndicatorValue(i.latest.value, i.unit)})`
                      : ''}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="It stays" error={errors.direction} required>
            {(c) => (
              <Select
                {...c}
                value={direction}
                onChange={(e) =>
                  setDirection(e.target.value as AssumptionDirection)
                }
              >
                <option value="AT_MOST">At or below</option>
                <option value="AT_LEAST">At or above</option>
              </Select>
            )}
          </Field>
          <Field
            label="Threshold"
            hint={chosen ? `In ${chosen.unit}` : undefined}
            error={errors.threshold}
            required
          >
            {(c) => (
              <Input
                {...c}
                inputMode="decimal"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="If it breaks"
            hint="How serious the escalation starts"
            error={errors.severity}
            required
          >
            {(c) => (
              <Select
                {...c}
                value={severity}
                onChange={(e) => setSeverity(e.target.value as Severity)}
              >
                {(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY_DISPLAY[s].label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label="Benefit at risk"
            hint={`Optional, in ${sheet.currency}`}
            error={errors.benefitAtRisk}
          >
            {(c) => (
              <Input
                {...c}
                inputMode="decimal"
                value={benefit}
                onChange={(e) => setBenefit(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field
          label="Why it matters"
          hint="e.g. Imported servers are priced in dollars"
          error={errors.impact}
        >
          {(c) => (
            <Textarea
              {...c}
              rows={3}
              maxLength={1000}
              value={impact}
              onChange={(e) => setImpact(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function RemoveAssumptionDialog({
  initiativeId,
  assumption,
  onClose,
}: {
  initiativeId: string;
  assumption: AssumptionView;
  onClose: () => void;
}) {
  const apply = useApply(initiativeId);
  const remove = useApiMutation('removeAssumption', {
    onSuccess: async () => {
      await apply();
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Remove this assumption?"
      description={assumptionSentence(assumption)}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() => remove.mutate({ params: { id: assumption.id } })}
          >
            Remove
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink">
        SIMS stops checking it.
        {assumption.escalation?.status === 'OPEN' &&
          ` ${assumption.escalation.reference} stays open for whoever must decide.`}
      </p>
      {remove.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage(remove.error)}
        </p>
      )}
    </Dialog>
  );
}
