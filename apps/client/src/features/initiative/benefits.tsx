import type {
  BenefitTypeValue,
  BenefitView,
  InitiativeBenefits,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { TrendingUp } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Meter } from '@/components/ui/meter';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import {
  formatDate,
  formatKpiValue,
  formatMoney,
  formatPercent,
} from '@/lib/format';

type Sheet = InitiativeBenefits;

/** Shows an amount in the benefit's own terms: money, or its unit. */
function amount(value: number | null, benefit: { type: string; unit: string }) {
  if (value === null) return '—';
  return benefit.type === 'FINANCIAL'
    ? formatMoney(value, benefit.unit)
    : formatKpiValue(value, benefit.unit);
}

const pctOf = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : null;

/** Keeps the tab and Performance & benefits in step after a change. */
function useApplySheet(initiativeId: string) {
  const queryClient = useQueryClient();
  return (sheet: Sheet) => {
    queryClient.setQueryData(
      apiKey('getInitiativeBenefits', { params: { id: initiativeId } }),
      sheet,
    );
    void queryClient.invalidateQueries({ queryKey: ['getPerformance'] });
  };
}

type Dialogs =
  | { kind: 'add' }
  | { kind: 'edit'; benefit: BenefitView }
  | { kind: 'record'; benefit: BenefitView }
  | { kind: 'remove'; benefit: BenefitView }
  | null;

/**
 * The initiative's Benefits tab: what it should deliver, by quarter, and what
 * it has delivered so far. Verified figures feed Performance & benefits.
 */
export function BenefitsTab({ initiativeId }: { initiativeId: string }) {
  const query = useApiQuery('getInitiativeBenefits', {
    params: { id: initiativeId },
  });
  const [dialog, setDialog] = useState<Dialogs>(null);
  const close = () => setDialog(null);

  if (query.isPending)
    return (
      <div className="flex flex-col gap-4">
        <output className="sr-only">Loading benefits…</output>
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    );
  if (query.isError)
    return (
      <Card>
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          title="The benefits could not be loaded"
        />
      </Card>
    );

  const sheet = query.data;
  const hasFinancial = sheet.benefits.some((b) => b.type === 'FINANCIAL');

  return (
    <div className="flex flex-col gap-5">
      {hasFinancial && <Totals sheet={sheet} />}
      {sheet.can.expectedLocked && sheet.benefits.some((b) => b.can.edit) && (
        <Alert tone="info" title="Expected amounts are locked">
          Delivery has started, so what was expected stays as agreed. You can
          re-forecast each quarter and record what has been realised; the
          Strategy Office can change the expected amounts or add a benefit.
        </Alert>
      )}

      {sheet.benefits.length === 0 ? (
        <Card>
          <EmptyState
            icon={<TrendingUp />}
            title="No benefits yet"
            description={
              sheet.can.add
                ? 'Add what this initiative should deliver: money earned or saved, or a measure such as customer satisfaction. Verified figures show on Performance & benefits.'
                : 'Nobody has added the benefits this initiative should deliver yet.'
            }
            action={
              sheet.can.add && (
                <Button onClick={() => setDialog({ kind: 'add' })}>
                  Add benefit
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <>
          {sheet.benefits.map((benefit) => (
            <BenefitCard
              key={benefit.id}
              benefit={benefit}
              initiativeId={initiativeId}
              onEdit={() => setDialog({ kind: 'edit', benefit })}
              onRecord={() => setDialog({ kind: 'record', benefit })}
              onRemove={() => setDialog({ kind: 'remove', benefit })}
            />
          ))}
          {sheet.can.add && (
            <div className="flex justify-end">
              <Button
                variant="secondary"
                onClick={() => setDialog({ kind: 'add' })}
              >
                Add benefit
              </Button>
            </div>
          )}
        </>
      )}

      {dialog?.kind === 'add' && (
        <BenefitDialog sheet={sheet} onClose={close} />
      )}
      {dialog?.kind === 'edit' && (
        <BenefitDialog sheet={sheet} benefit={dialog.benefit} onClose={close} />
      )}
      {dialog?.kind === 'record' && (
        <RecordDialog sheet={sheet} benefit={dialog.benefit} onClose={close} />
      )}
      {dialog?.kind === 'remove' && (
        <RemoveDialog
          initiativeId={initiativeId}
          benefit={dialog.benefit}
          onClose={close}
        />
      )}
    </div>
  );
}

function Totals({ sheet }: { sheet: Sheet }) {
  const { totals, currency } = sheet;
  const items = [
    { label: 'Expected', value: totals.expected },
    { label: 'Forecast', value: totals.forecast },
    { label: 'Realised (verified)', value: totals.realisedToDate },
    { label: 'Waiting for verification', value: totals.awaitingVerification },
  ];
  return (
    <Card>
      <CardBody className="grid gap-4 sm:grid-cols-4">
        {items.map((item) => (
          <div key={item.label}>
            <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">
              {item.label}
            </p>
            <p className="mt-1 text-xl font-semibold text-ink tabular-nums">
              {formatMoney(item.value, currency)}
            </p>
          </div>
        ))}
        <p className="text-xs text-ink-muted sm:col-span-4">
          Money benefits only. Verified figures count on Performance &amp;
          benefits.
        </p>
        {sheet.real && (
          <p className="text-sm text-ink sm:col-span-4">
            After inflation, what has been realised is worth{' '}
            <span className="tabular font-semibold">
              {formatMoney(sheet.real.realisedToDate, currency)}
            </span>{' '}
            in the prices of {formatDate(sheet.real.since)}, when the plan
            began: prices are up {formatPercent(sheet.real.pricesUpPct, 1)}{' '}
            since, by {sheet.real.indicator.name}.
          </p>
        )}
      </CardBody>
    </Card>
  );
}

function BenefitCard({
  benefit,
  initiativeId,
  onEdit,
  onRecord,
  onRemove,
}: {
  benefit: BenefitView;
  initiativeId: string;
  onEdit: () => void;
  onRecord: () => void;
  onRemove: () => void;
}) {
  const apply = useApplySheet(initiativeId);
  const verify = useApiMutation('verifyBenefitActual', { onSuccess: apply });
  const captured = pctOf(benefit.realisedToDate, benefit.expected);
  const titleId = `benefit-${benefit.id}`;

  return (
    <Card aria-labelledby={titleId}>
      <CardHeader
        titleId={titleId}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {benefit.name}
            <Badge tone={benefit.type === 'FINANCIAL' ? 'info' : 'neutral'}>
              {benefit.type === 'FINANCIAL' ? 'Money' : benefit.unit}
            </Badge>
          </span>
        }
        description={benefit.description ?? undefined}
        action={
          <div className="flex flex-wrap justify-end gap-2">
            {benefit.can.record && (
              <Button size="sm" onClick={onRecord}>
                Record realised value
              </Button>
            )}
            {benefit.can.edit && (
              <Button size="sm" variant="secondary" onClick={onEdit}>
                {benefit.can.editExpected ? 'Edit' : 'Re-forecast'}
              </Button>
            )}
            {benefit.can.remove && (
              <Button size="sm" variant="ghost" onClick={onRemove}>
                Remove
              </Button>
            )}
          </div>
        }
      />
      <CardBody className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Figure label="Expected" value={amount(benefit.expected, benefit)}>
            {benefit.expectedBy &&
              `by ${benefit.quarters.find((q) => q.periodEnd === benefit.expectedBy)?.label ?? benefit.expectedBy}`}
          </Figure>
          <Figure label="Forecast" value={amount(benefit.forecast, benefit)}>
            {benefit.forecast !== benefit.expected &&
              (benefit.forecast < benefit.expected
                ? 'below what was expected'
                : 'above what was expected')}
          </Figure>
          <Figure
            label="Realised (verified)"
            value={amount(benefit.realisedToDate, benefit)}
          >
            {benefit.awaitingVerification !== 0 &&
              `${amount(benefit.awaitingVerification, benefit)} waiting for verification`}
          </Figure>
        </div>
        <div>
          <Meter
            value={captured}
            tone="impact"
            label={`Realised of expected, ${benefit.name}`}
          />
          <p className="mt-1.5 text-xs text-ink-muted">
            {captured === null
              ? 'Nothing expected yet'
              : `${captured}% of what was expected has been realised`}
          </p>
        </div>

        {benefit.quarters.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{benefit.name} by quarter</caption>
              <thead>
                <tr className="border-b border-border text-left text-xs text-ink-muted">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Quarter
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">
                    Expected
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">
                    Forecast
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Realised
                  </th>
                </tr>
              </thead>
              <tbody>
                {benefit.quarters.map((q) => (
                  <tr
                    key={q.periodEnd}
                    className="border-b border-border last:border-0"
                  >
                    <th scope="row" className="py-2 pr-4 text-left font-normal">
                      {q.label}
                    </th>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {amount(q.expected, benefit)}
                    </td>
                    <td className="py-2 pr-4 text-right text-ink-muted tabular-nums">
                      {q.forecast === null ? '—' : amount(q.forecast, benefit)}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {q.realised ? amount(q.realised, benefit) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {benefit.actuals.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Realised by reporting period
            </h3>
            <ul className="mt-2 divide-y divide-border rounded-md border border-border">
              {benefit.actuals.map((actual) => (
                <li
                  key={actual.period.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-ink">
                      {actual.period.name} ·{' '}
                      <span className="tabular-nums">
                        {amount(actual.realised, benefit)}
                      </span>
                    </p>
                    <p className="text-xs text-ink-muted">
                      {[
                        actual.recordedBy &&
                          `Recorded by ${actual.recordedBy.name}`,
                        actual.evidence,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  {actual.verified ? (
                    <Badge tone="success" dot>
                      Verified
                      {actual.verifiedBy && ` by ${actual.verifiedBy.name}`}
                    </Badge>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Badge tone="warning" dot>
                        Waiting for verification
                      </Badge>
                      {benefit.can.verify &&
                        actual.period.status !== 'LOCKED' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={
                              verify.isPending &&
                              verify.variables.body.periodId ===
                                actual.period.id
                            }
                            onClick={() =>
                              verify.mutate({
                                params: { id: benefit.id },
                                body: { periodId: actual.period.id },
                              })
                            }
                          >
                            Verify {actual.period.name}
                          </Button>
                        )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {verify.error && (
              <p role="alert" className="mt-2 text-sm text-danger">
                {errorMessage(verify.error)}
              </p>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function Figure({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children?: React.ReactNode;
}) {
  return (
    <div>
      <p className="text-xs font-medium tracking-wide text-ink-muted uppercase">
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold text-ink tabular-nums">
        {value}
      </p>
      {children && <p className="text-xs text-ink-muted">{children}</p>}
    </div>
  );
}

const BLANK = { expected: '', forecast: '' };

const toNumber = (text: string) => {
  const cleaned = text.replace(/[,\s]/g, '');
  return cleaned === '' ? null : Number(cleaned);
};

/** Add a benefit, or edit and re-forecast one (expected amounts may be locked). */
function BenefitDialog({
  sheet,
  benefit,
  onClose,
}: {
  sheet: Sheet;
  benefit?: BenefitView;
  onClose: () => void;
}) {
  const apply = useApplySheet(sheet.initiative.id);
  const editingExpected = benefit ? benefit.can.editExpected : sheet.can.add;
  const [name, setName] = useState(benefit?.name ?? '');
  const [type, setType] = useState<BenefitTypeValue>(
    benefit?.type ?? 'FINANCIAL',
  );
  const [unit, setUnit] = useState(
    benefit?.type === 'NON_FINANCIAL' ? benefit.unit : '',
  );
  const [description, setDescription] = useState(benefit?.description ?? '');

  // The plan's quarters (and any the benefit has outside it), from the
  // benefit's first quarter or the current reporting period, whichever is
  // earlier: past quarters with nothing in them need no entry.
  const firstUsed = benefit?.quarters[0]?.periodEnd;
  const current = sheet.openPeriods[0]?.endDate;
  const from = [firstUsed, current].filter(Boolean).sort()[0] ?? '';
  const quarterEnds = [
    ...new Set([
      ...sheet.planQuarters.map((q) => q.periodEnd),
      ...(benefit?.quarters.map((q) => q.periodEnd) ?? []),
    ]),
  ]
    .sort()
    .filter((end) => end >= from.slice(0, 7));
  const labelOf = (end: string) =>
    sheet.planQuarters.find((q) => q.periodEnd === end)?.label ??
    benefit?.quarters.find((q) => q.periodEnd === end)?.label ??
    end;
  const [rows, setRows] = useState(() =>
    Object.fromEntries(
      quarterEnds.map((end) => {
        const q = benefit?.quarters.find((x) => x.periodEnd === end);
        return [
          end,
          {
            expected: q && q.expected ? String(q.expected) : '',
            forecast: q && q.forecast !== null ? String(q.forecast) : '',
          },
        ];
      }),
    ),
  );

  const rowOf = (end: string) => rows[end] ?? BLANK;

  const onSuccess = (next: Sheet) => {
    apply(next);
    onClose();
  };
  const create = useApiMutation('createBenefit', { onSuccess });
  const update = useApiMutation('updateBenefit', { onSuccess });
  const error = create.error ?? update.error;
  const pending = create.isPending || update.isPending;

  const profile = quarterEnds.flatMap((periodEnd) => {
    const expected = toNumber(rowOf(periodEnd).expected) ?? 0;
    const forecast = toNumber(rowOf(periodEnd).forecast);
    return expected === 0 && forecast === null
      ? []
      : [{ periodEnd, expected, forecast }];
  });
  const invalid = profile.some(
    (r) =>
      !Number.isFinite(r.expected) ||
      r.expected < 0 ||
      (r.forecast !== null && (!Number.isFinite(r.forecast) || r.forecast < 0)),
  );
  const shown = { type, unit: type === 'FINANCIAL' ? sheet.currency : unit };
  const total = profile.reduce((sum, r) => sum + r.expected, 0);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid) return;
    const body = {
      name,
      description: description.trim() || null,
      profile,
    };
    if (benefit) {
      update.mutate({
        params: { id: benefit.id },
        body: {
          ...body,
          ...(benefit.type === 'NON_FINANCIAL' ? { unit } : {}),
        },
      });
    } else {
      create.mutate({
        params: { id: sheet.initiative.id },
        body: { ...body, type, unit: type === 'FINANCIAL' ? '' : unit },
      });
    }
  };

  const set = (end: string, field: 'expected' | 'forecast', value: string) =>
    setRows((current) => ({
      ...current,
      [end]: { ...(current[end] ?? BLANK), [field]: value },
    }));

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={
        benefit
          ? editingExpected
            ? `Edit ${benefit.name}`
            : `Re-forecast ${benefit.name}`
          : 'Add benefit'
      }
      description={
        editingExpected
          ? 'Enter what you expect in each quarter. Leave a quarter empty when nothing is expected.'
          : 'Expected amounts are locked while the initiative is delivered. Enter a forecast for quarters you now expect to differ.'
      }
      className="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="benefit-form" loading={pending}>
            {benefit ? 'Save changes' : 'Add benefit'}
          </Button>
        </>
      }
    >
      <form id="benefit-form" onSubmit={submit} className="flex flex-col gap-4">
        {error && (
          <Alert tone="danger" title="Not saved">
            {errorMessage(error)}
          </Alert>
        )}
        <Field label="Name" required error={error?.fieldErrors.name}>
          {(control) => (
            <Input
              {...control}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Branch operating cost savings"
              required
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kind of benefit">
            {(control) => (
              <Select
                {...control}
                value={type}
                disabled={!!benefit}
                onChange={(e) => setType(e.target.value as BenefitTypeValue)}
              >
                <option value="FINANCIAL">Money ({sheet.currency})</option>
                <option value="NON_FINANCIAL">Another measure</option>
              </Select>
            )}
          </Field>
          {type === 'NON_FINANCIAL' && (
            <Field label="Measured in" required error={error?.fieldErrors.unit}>
              {(control) => (
                <Input
                  {...control}
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="e.g. NPS points"
                  required
                />
              )}
            </Field>
          )}
        </div>
        <Field
          label="How it is measured"
          hint="Where the figure comes from, so it can be checked."
        >
          {(control) => (
            <Textarea
              {...control}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Finance ledger, cost centre 4100, against the 2025 run rate"
            />
          )}
        </Field>

        <fieldset>
          <legend className="text-sm font-medium text-ink">
            By quarter
            <span className="ml-2 font-normal text-ink-muted">
              Total expected {amount(total, shown)}
            </span>
          </legend>
          <div className="mt-2 max-h-72 overflow-y-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-muted">
                <tr className="text-left text-xs text-ink-muted">
                  <th scope="col" className="px-3 py-2 font-medium">
                    Quarter
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Expected
                  </th>
                  {benefit && (
                    <th scope="col" className="px-3 py-2 font-medium">
                      Forecast
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {quarterEnds.map((end) => (
                  <tr key={end} className="border-t border-border">
                    <th
                      scope="row"
                      className="px-3 py-1.5 text-left font-normal"
                    >
                      {labelOf(end)}
                    </th>
                    <td className="px-3 py-1.5">
                      <Input
                        inputMode="decimal"
                        aria-label={`Expected, ${labelOf(end)}`}
                        value={rowOf(end).expected}
                        disabled={!editingExpected}
                        onChange={(e) => set(end, 'expected', e.target.value)}
                        className="h-8"
                      />
                    </td>
                    {benefit && (
                      <td className="px-3 py-1.5">
                        <Input
                          inputMode="decimal"
                          aria-label={`Forecast, ${labelOf(end)}`}
                          value={rowOf(end).forecast}
                          onChange={(e) => set(end, 'forecast', e.target.value)}
                          className="h-8"
                        />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {invalid && (
            <p role="alert" className="mt-2 text-sm text-danger">
              Enter amounts as numbers of zero or more.
            </p>
          )}
          {type === 'FINANCIAL' && (
            <p className="mt-2 text-xs text-ink-muted">
              In {sheet.currency}, in full (e.g. 25000000 for{' '}
              {formatMoney(25_000_000, sheet.currency)}).
            </p>
          )}
        </fieldset>
      </form>
    </Dialog>
  );
}

/** Record what a benefit realised in one reporting period. */
function RecordDialog({
  sheet,
  benefit,
  onClose,
}: {
  sheet: Sheet;
  benefit: BenefitView;
  onClose: () => void;
}) {
  const apply = useApplySheet(sheet.initiative.id);
  const [periodId, setPeriodId] = useState(sheet.openPeriods[0]?.id ?? '');
  const existing = (id: string) =>
    benefit.actuals.find((a) => a.period.id === id);
  const [realised, setRealised] = useState(
    String(existing(periodId)?.realised ?? ''),
  );
  const [evidence, setEvidence] = useState(existing(periodId)?.evidence ?? '');
  const record = useApiMutation('recordBenefitActual', {
    onSuccess: (next) => {
      apply(next);
      onClose();
    },
  });
  const value = toNumber(realised);
  const valid = value !== null && Number.isFinite(value);

  const choose = (id: string) => {
    setPeriodId(id);
    setRealised(String(existing(id)?.realised ?? ''));
    setEvidence(existing(id)?.evidence ?? '');
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Record ${benefit.name}`}
      description="What this benefit delivered in the period. It counts once the Strategy Office verifies it."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="record-benefit-form"
            loading={record.isPending}
            disabled={!valid}
          >
            Save
          </Button>
        </>
      }
    >
      <form
        id="record-benefit-form"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          record.mutate({
            params: { id: benefit.id },
            body: {
              periodId,
              realised: value,
              evidence: evidence.trim() || null,
            },
          });
        }}
      >
        {record.error && (
          <Alert tone="danger" title="Not saved">
            {errorMessage(record.error)}
          </Alert>
        )}
        <Field label="Reporting period">
          {(control) => (
            <Select
              {...control}
              value={periodId}
              onChange={(e) => choose(e.target.value)}
            >
              {sheet.openPeriods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label={`Realised${benefit.type === 'FINANCIAL' ? ` (${benefit.unit})` : `, in ${benefit.unit}`}`}
          required
          hint={
            valid && value !== null ? `= ${amount(value, benefit)}` : undefined
          }
        >
          {(control) => (
            <Input
              {...control}
              inputMode="decimal"
              value={realised}
              onChange={(e) => setRealised(e.target.value)}
              required
            />
          )}
        </Field>
        <Field
          label="Evidence"
          hint="Where the figure comes from, e.g. the finance ledger or a survey."
        >
          {(control) => (
            <Textarea
              {...control}
              rows={2}
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function RemoveDialog({
  initiativeId,
  benefit,
  onClose,
}: {
  initiativeId: string;
  benefit: BenefitView;
  onClose: () => void;
}) {
  const apply = useApplySheet(initiativeId);
  const remove = useApiMutation('deleteBenefit', {
    onSuccess: (next) => {
      apply(next);
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Remove ${benefit.name}?`}
      description="Its expected profile and any recorded figures are removed too."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() => remove.mutate({ params: { id: benefit.id } })}
          >
            Remove benefit
          </Button>
        </>
      }
    >
      {remove.error ? (
        <Alert tone="danger" title="Not removed">
          {errorMessage(remove.error)}
        </Alert>
      ) : (
        <p className="text-sm text-ink-muted">This cannot be undone.</p>
      )}
    </Dialog>
  );
}
