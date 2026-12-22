import { type FormEvent, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { refreshSession } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/errors';
import { useApiMutation } from '@/lib/api/query';

/**
 * Their own designation (job title), shown beside their name on tasks,
 * action items and attendee lists (ADR-049).
 */
export function DesignationDialog({ onClose }: { onClose: () => void }) {
  const session = useSession();
  const [jobTitle, setJobTitle] = useState(session.membership.jobTitle ?? '');
  const save = useApiMutation('updateMyDesignation', {
    onSuccess: async () => {
      // The session carries it to the account menu.
      await refreshSession();
      onClose();
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({ body: { jobTitle: jobTitle.trim() || null } });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Your designation"
      description="It shows beside your name on tasks, action items and meetings."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="designation" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="designation"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {save.error && <Alert tone="danger">{errorMessage(save.error)}</Alert>}
        <Field label="Designation" hint="e.g. Head, Human Resources">
          {(c) => (
            <Input
              {...c}
              autoComplete="organization-title"
              maxLength={120}
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
