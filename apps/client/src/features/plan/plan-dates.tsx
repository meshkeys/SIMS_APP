import { useQueryClient } from '@tanstack/react-query';
import { CalendarRange } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { errorMessage } from '@/lib/api/errors';
import { useApiMutation } from '@/lib/api/query';

/**
 * The plan's period, which the Strategy Office sets and may change at any
 * time (slice 56g): as long as the strategy runs, not a fixed length.
 */
export function PlanDatesButton({
  plan,
}: {
  plan: { id: string; name: string; startDate: string; endDate: string };
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <CalendarRange aria-hidden="true" />
        Plan dates
      </Button>
      {open && <PlanDatesDialog plan={plan} onClose={() => setOpen(false)} />}
    </>
  );
}

function PlanDatesDialog({
  plan,
  onClose,
}: {
  plan: { id: string; name: string; startDate: string; endDate: string };
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [startDate, setStartDate] = useState(plan.startDate);
  const [endDate, setEndDate] = useState(plan.endDate);
  const save = useApiMutation('updatePlan', {
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onClose();
    },
  });
  const errors = save.error?.fieldErrors ?? {};
  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title="Plan dates"
      description={`How long ${plan.name} runs. Choose any length; change it whenever the strategy needs to. Initiatives and tasks keep their own dates.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            onClick={() =>
              save.mutate({
                params: { id: plan.id },
                body: { startDate, endDate },
              })
            }
          >
            Save dates
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {save.error && !Object.keys(errors).length && (
          <Alert tone="danger">{errorMessage(save.error)}</Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts" error={errors.startDate} required>
            {(c) => (
              <Input
                {...c}
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            )}
          </Field>
          <Field label="Ends" error={errors.endDate} required>
            {(c) => (
              <Input
                {...c}
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            )}
          </Field>
        </div>
      </div>
    </Dialog>
  );
}
