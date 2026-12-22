import { CalendarClock } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/form';
import { errorMessage } from '@/lib/api/errors';
import { formatDate } from '@/lib/format';

/** The icon button that opens the dialog. */
export function MoveDueDateButton({
  title,
  onClick,
}: {
  title: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Change the due date of ${title}`}
      onClick={onClick}
    >
      <CalendarClock aria-hidden="true" />
    </Button>
  );
}

/**
 * Moves a task's or action item's due date, with an optional reason kept in
 * the audit log. The first date stays on record and overdue follow-up starts
 * again from the new date.
 */
export function MoveDueDateDialog({
  title,
  dueDate,
  followUp = true,
  pending,
  error,
  onSave,
  onClose,
}: {
  title: string;
  dueDate: string | null;
  /** Project tasks and action items: overdue follow-up restarts. */
  followUp?: boolean;
  pending: boolean;
  error: unknown;
  onSave: (body: { dueDate: string; dueDateReason?: string }) => void;
  onClose: () => void;
}) {
  const [date, setDate] = useState(dueDate ?? '');
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!date) {
      setMissing(true);
      return;
    }
    onSave({
      dueDate: date,
      ...(reason.trim() ? { dueDateReason: reason.trim() } : {}),
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Change the due date"
      description={
        dueDate
          ? `${title}, due ${formatDate(dueDate)}. The first date stays on record${followUp ? ', and overdue follow-up starts again from the new date' : ''}.`
          : title
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="move-due-date" loading={pending}>
            Save the new date
          </Button>
        </>
      }
    >
      <form
        id="move-due-date"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {Boolean(error) && <Alert tone="danger">{errorMessage(error)}</Alert>}
        <Field
          label="New due date"
          required
          error={missing && !date ? 'Choose the new date' : undefined}
        >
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
          label="Why it moved"
          hint="Optional. Kept with the change in the audit log."
        >
          {(c) => (
            <Textarea
              {...c}
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
