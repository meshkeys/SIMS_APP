import { type FormEvent, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { useApiMutation } from '@/lib/api/query';

const MIN_LENGTH = 12;

/**
 * Changing their own password while signed in (ADR-055): the current one,
 * then the new one twice. This device stays signed in; the others end.
 */
export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const session = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const change = useApiMutation('changePassword', {
    onError: (error) => {
      if (error instanceof ApiError) setErrors(error.fieldErrors);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const local: Record<string, string> = {};
    if (!current) local.currentPassword = 'Enter your current password';
    if (next.length < MIN_LENGTH)
      local.newPassword = `Use at least ${MIN_LENGTH} characters`;
    else if (next === current)
      local.newPassword = 'Choose a password different from your current one';
    else if (confirm !== next) local.confirm = 'The two passwords do not match';
    setErrors(local);
    if (Object.keys(local).length) return;
    change.mutate({ body: { currentPassword: current, newPassword: next } });
  };

  if (change.isSuccess) {
    return (
      <Dialog
        open
        onOpenChange={(open) => !open && onClose()}
        title="Password changed"
        footer={<Button onClick={onClose}>Done</Button>}
      >
        <Alert tone="success">
          You stay signed in here. Any other device was signed out and needs
          the new password. We have emailed {session.user.email} to confirm.
        </Alert>
      </Dialog>
    );
  }

  // Field errors show beside their fields; anything else goes on top.
  const fieldNamed =
    change.error instanceof ApiError &&
    Object.keys(change.error.fieldErrors).length > 0;

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Change password"
      description="Other devices will be signed out. This one stays signed in."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="change-password"
            loading={change.isPending}
          >
            Change password
          </Button>
        </>
      }
    >
      <form
        id="change-password"
        noValidate
        onSubmit={submit}
        className="flex flex-col gap-4"
      >
        {change.error && !fieldNamed && (
          <Alert tone="danger">{errorMessage(change.error)}</Alert>
        )}
        {/* Lets password managers save the new password against the right email. */}
        <input
          type="email"
          autoComplete="username"
          value={session.user.email}
          readOnly
          hidden
        />
        <Field
          label="Current password"
          error={errors.currentPassword}
          required
        >
          {(c) => (
            <Input
              {...c}
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="New password"
          hint={`At least ${MIN_LENGTH} characters. A short phrase is easier to remember than symbols.`}
          error={errors.newPassword}
          required
        >
          {(c) => (
            <Input
              {...c}
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          )}
        </Field>
        <Field label="Type it again" error={errors.confirm} required>
          {(c) => (
            <Input
              {...c}
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
