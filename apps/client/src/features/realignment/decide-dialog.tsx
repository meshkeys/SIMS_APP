import {
  PRIORITY_MAX,
  PRIORITY_MIN,
  REALIGNMENT_DECISION_LABELS,
  REALIGNMENT_DECISIONS,
  type RealignmentDecisionKind,
  type RealignmentRow,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, Textarea } from '@/components/ui/form';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useApiMutation } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { decisionEffect } from './labels';

const PRIORITIES = Array.from(
  { length: PRIORITY_MAX - PRIORITY_MIN + 1 },
  (_, i) => PRIORITY_MIN + i,
);

/** The priority and decision for one initiative; carried out when the review closes. */
export function DecideDialog({
  reviewId,
  row,
  onClose,
}: {
  reviewId: string;
  row: RealignmentRow;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { initiative, decision } = row;
  const [priority, setPriority] = useState(
    decision?.priority ?? initiative.priority,
  );
  const [choice, setChoice] = useState<RealignmentDecisionKind>(
    decision?.decision ?? 'CONTINUE',
  );
  const [reason, setReason] = useState(decision?.reason ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const name = useId();

  const decide = useApiMutation('decideRealignment', {
    onError: (error: ApiError) => setErrors(error.fieldErrors),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onClose();
    },
  });
  const fieldNamed =
    decide.error instanceof ApiError &&
    Object.keys(decide.error.fieldErrors).length > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (choice !== 'CONTINUE' && !reason.trim()) {
      setErrors({ reason: 'Say why: the owner and sponsor are told' });
      return;
    }
    setErrors({});
    decide.mutate({
      params: { id: reviewId, initiativeId: initiative.id },
      body: { priority, decision: choice, reason: reason.trim() || null },
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`${initiative.code} ${initiative.title}`}
      description="Nothing changes on the initiative until the review is closed."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="decide" loading={decide.isPending}>
            Save decision
          </Button>
        </>
      }
    >
      <form
        id="decide"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {decide.error && !fieldNamed && (
          <Alert tone="danger">{errorMessage(decide.error)}</Alert>
        )}
        <fieldset>
          <legend className="text-sm font-medium text-ink">
            Decision{' '}
            <span aria-hidden="true" className="text-danger">
              *
            </span>
          </legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {REALIGNMENT_DECISIONS.map((d) => (
              <label
                key={d}
                className={cn(
                  'cursor-pointer rounded-md border p-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary',
                  choice === d
                    ? 'border-primary bg-primary-soft'
                    : 'border-border hover:border-border-strong',
                )}
              >
                <input
                  type="radio"
                  name={name}
                  value={d}
                  className="sr-only"
                  checked={choice === d}
                  onChange={() => setChoice(d)}
                />
                <span className="block font-medium text-ink">
                  {REALIGNMENT_DECISION_LABELS[d]}
                  <span className="sr-only">.</span>
                </span>{' '}
                <span className="block text-xs text-ink-muted">
                  {decisionEffect(d, initiative.status)}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field
          label="Priority"
          hint={`1 is the highest. Now ${initiative.priority}.`}
          error={errors.priority}
          required
        >
          {(c) => (
            <Select
              {...c}
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value))}
              className="w-32"
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Reason"
          hint={
            choice === 'CONTINUE'
              ? 'Optional when it continues.'
              : 'The owner and sponsor are told.'
          }
          error={errors.reason}
          required={choice !== 'CONTINUE'}
        >
          {(c) => (
            <Textarea
              {...c}
              rows={3}
              maxLength={2000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
