import {
  CYCLE_CADENCE_LABELS,
  type NextPeriod,
  type PeriodStatus,
  type PeriodSummary,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/states';
import { type ApiError, errorMessage } from '@/lib/api/errors';
import { useApiMutation, useApiQuery } from '@/lib/api/query';

/** The button that moves a cycle on, by the stage it is in. */
const NEXT_STEP: Partial<Record<PeriodStatus, string>> = {
  OPEN: 'Start owner submission',
  OWNER_SUBMISSION: 'Move to Strategy Office review',
  STRATEGY_REVIEW: 'Move to sponsor review',
};

/**
 * Running the cycle (Strategy Office, slice 56f): move it from stage to stage,
 * then lock it into the report. Sits on the Update reviews title row.
 */
export function CycleActions({ period }: { period: PeriodSummary }) {
  const queryClient = useQueryClient();
  const [locking, setLocking] = useState(false);
  const advance = useApiMutation('advancePeriod', {
    onSuccess: () => queryClient.invalidateQueries(),
  });
  const next = NEXT_STEP[period.status];
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        {/* Between cycles' stages or straight to the end: the Office decides. */}
        <OpenCycleButton variant="secondary" />
        {next && (
          <Button
            variant="secondary"
            loading={advance.isPending}
            onClick={() => advance.mutate({ params: { id: period.id } })}
          >
            {next}
          </Button>
        )}
        <Button onClick={() => setLocking(true)}>Lock the period…</Button>
      </div>
      {advance.error && (
        <p className="text-sm text-danger">{errorMessage(advance.error)}</p>
      )}
      {locking && (
        <LockDialog period={period} onClose={() => setLocking(false)} />
      )}
    </div>
  );
}

/** Lock the period, optionally approving what still waits for its sponsor. */
function LockDialog({
  period,
  onClose,
}: {
  period: PeriodSummary;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [approveAwaitingSponsor, setApprove] = useState(false);
  const [lockUnfinished, setLockUnfinished] = useState(false);
  const lock = useApiMutation('lockPeriod', {
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onClose();
    },
  });
  const waiting = period.counts.awaitingSponsor;
  // Still with the owner, their line manager or the Strategy Office.
  const unfinished =
    period.counts.awaitingLineManager +
    period.counts.awaitingVerification +
    period.counts.challenged;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Lock ${period.name}`}
      description="Locking freezes the period's figures into the report and the Board pack. Nothing in it can change afterwards. You can lock at any stage."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={lock.isPending}
            onClick={() =>
              lock.mutate({
                params: { id: period.id },
                body: { approveAwaitingSponsor, lockUnfinished },
              })
            }
          >
            Lock the period
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        {lock.error && <PendingUpdates error={lock.error} />}
        <p className="text-ink">
          {period.counts.approved} of {period.counts.owed} updates approved.
          Initiatives that never reported turn Unknown.
        </p>
        {waiting > 0 && (
          <label className="flex items-center gap-2 text-ink">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={approveAwaitingSponsor}
              onChange={(e) => setApprove(e.target.checked)}
            />
            Approve the {waiting === 1 ? 'update' : `${waiting} updates`} still
            waiting for the sponsor (recorded as approved at lock)
          </label>
        )}
        {unfinished > 0 && (
          <label className="flex items-center gap-2 text-ink">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={lockUnfinished}
              onChange={(e) => setLockUnfinished(e.target.checked)}
            />
            Lock even though{' '}
            {unfinished === 1 ? 'one update is' : `${unfinished} updates are`}{' '}
            not finished: they stay as they are, and the report marks them
            “update not finished”
          </label>
        )}
      </div>
    </Dialog>
  );
}

/** "Some updates are not finished", naming each one. */
function PendingUpdates({ error }: { error: ApiError }) {
  const items = error.problem?.errors ?? [];
  return (
    <Alert
      tone="danger"
      title={
        items.length
          ? (error.problem?.detail ?? error.message)
          : errorMessage(error)
      }
    >
      {items.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {items.map((item) => (
            <li key={item.path}>
              <span className="font-mono">{item.path}</span>: {item.message}
            </li>
          ))}
        </ul>
      )}
    </Alert>
  );
}

/**
 * Open the next cycle, its dates suggested from the cadence (the period after
 * the last, opening as far into it as the last did). Cycles may overlap
 * (slice 56g), so this is offered while one runs too.
 */
export function OpenCycleButton({
  variant = 'primary',
}: {
  variant?: 'primary' | 'secondary';
}) {
  const [opening, setOpening] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpening(true)}>
        Open the next cycle
      </Button>
      {opening && <OpenCycleDialog onClose={() => setOpening(false)} />}
    </>
  );
}

function OpenCycleDialog({ onClose }: { onClose: () => void }) {
  const suggestion = useApiQuery('getNextPeriod', {});
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Open the next cycle"
      description="Owners can submit from the opening day; each stage's deadline follows in working days, as set in Administration → Reporting cycles."
    >
      {suggestion.isPending ? (
        <Skeleton className="h-48" />
      ) : suggestion.isError ? (
        <Alert tone="danger">{errorMessage(suggestion.error)}</Alert>
      ) : (
        <OpenCycleForm suggestion={suggestion.data} onClose={onClose} />
      )}
    </Dialog>
  );
}

function OpenCycleForm({
  suggestion,
  onClose,
}: {
  suggestion: NextPeriod;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: suggestion.name,
    startDate: suggestion.startDate,
    endDate: suggestion.endDate,
    opensOn: suggestion.opensOn,
  });
  const open = useApiMutation('openPeriod', {
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onClose();
    },
  });
  const errors = open.error?.fieldErrors ?? {};
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }));
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        open.mutate({ body: form });
      }}
    >
      <p className="text-sm text-ink-muted">
        Owners report {CYCLE_CADENCE_LABELS[suggestion.cadence].toLowerCase()}.
        These dates follow the last cycle; change any of them.
      </p>
      {open.error && !Object.keys(errors).length && (
        <Alert tone="danger">{errorMessage(open.error)}</Alert>
      )}
      <Field label="Name" error={errors.name} required>
        {(c) => (
          <Input
            {...c}
            value={form.name}
            onChange={(e) => set('name')(e.target.value)}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Covers from" error={errors.startDate} required>
          {(c) => (
            <Input
              {...c}
              type="date"
              value={form.startDate}
              onChange={(e) => set('startDate')(e.target.value)}
            />
          )}
        </Field>
        <Field label="Covers to" error={errors.endDate} required>
          {(c) => (
            <Input
              {...c}
              type="date"
              value={form.endDate}
              onChange={(e) => set('endDate')(e.target.value)}
            />
          )}
        </Field>
        <Field label="Owners submit from" error={errors.opensOn} required>
          {(c) => (
            <Input
              {...c}
              type="date"
              value={form.opensOn}
              onChange={(e) => set('opensOn')(e.target.value)}
            />
          )}
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={open.isPending}>
          Open the cycle
        </Button>
      </div>
    </form>
  );
}
