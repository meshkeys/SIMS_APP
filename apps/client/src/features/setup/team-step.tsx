import type { Role } from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/form';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation } from '@/lib/api/query';
import { hasAnyRole } from '@/lib/access';
import { type Notice, PendingInvitations } from '../admin/invitations';
import { RoleChoices } from '../admin/member-dialogs';
import { intentOf, isLive, type StepProps } from './setup-helpers';
import { StepFooter } from './step-footer';

const FORM_ID = 'setup-team';

/**
 * Step 4, the last: invite the heads of unit, who take the plan on from
 * here (objectives, initiatives, tasks). Invitations go out at once.
 */
export function TeamStep({ state, onSaved, onBack }: StepProps) {
  const session = useSession();
  const [notice, setNotice] = useState<Notice | null>(null);
  const progress = useApiMutation('saveOnboardingProgress');
  const complete = useApiMutation('completeOnboarding');
  const live = isLive(state);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const intent = intentOf(event);
    // Invitations are sent as they are made: only the step is recorded,
    // then set-up is finished (unless stopping for now).
    progress.mutate(
      { body: { step: 'team' } },
      {
        onSuccess: (next) => {
          if (intent === 'later' || live) return onSaved(next, intent);
          complete.mutate({}, { onSuccess: (done) => onSaved(done, intent) });
        },
      },
    );
  };
  const error = progress.error ?? complete.error;

  return (
    <div className="flex flex-col gap-6">
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      <InviteForm
        canManageAdmins={hasAnyRole(session, ['SYSTEM_ADMIN'])}
        onNotice={setNotice}
      />
      <PendingInvitations onNotice={setNotice} />

      <form id={FORM_ID} noValidate onSubmit={onSubmit}>
        <Card>
          <CardBody className="flex flex-col gap-2">
            <p className="text-sm text-ink">
              {state.invitations.pending > 0
                ? `${state.invitations.pending} invitation${state.invitations.pending === 1 ? '' : 's'} waiting. People can join before or after you finish.`
                : 'You can also invite people later, from Administration.'}
            </p>
            <p className="text-sm text-ink-muted">
              That is set-up done. From the Plan page, your heads of unit add
              the objectives under each pillar, the initiatives that deliver
              them, and the tasks, each with an owner and a due date.
            </p>
            {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
          </CardBody>
        </Card>
      </form>
      <StepFooter
        formId={FORM_ID}
        saving={progress.isPending || complete.isPending}
        onBack={onBack}
        live={live}
        continueLabel={live ? 'Save and finish' : 'Finish set-up'}
        canContinue={live || state.canComplete}
      />
    </div>
  );
}

/** Most invitations in set-up are for the managers who run a unit. */
const SUGGESTED: Role[] = ['EXECUTIVE_SPONSOR'];

/** One invitation at a time: email and roles. */
function InviteForm({
  canManageAdmins,
  onNotice,
}: {
  canManageAdmins: boolean;
  onNotice: (notice: Notice) => void;
}) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [roles, setRoles] = useState<Role[]>(SUGGESTED);
  const [tried, setTried] = useState(false);
  const queryClient = useQueryClient();
  const invite = useApiMutation('createInvitation', {
    onSuccess: async (sent) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: apiKey('listInvitations') }),
        queryClient.invalidateQueries({ queryKey: apiKey('getOnboarding') }),
      ]);
      setEmail('');
      setName('');
      setTried(false);
      onNotice(
        sent.emailDelivered
          ? { tone: 'success', text: `Invitation sent to ${sent.email}.` }
          : {
              tone: 'warning',
              text: `The invitation to ${sent.email} was created, but the email could not be sent. Resend it once email is working.`,
            },
      );
    },
  });
  const fieldErrors =
    invite.error instanceof ApiError ? invite.error.fieldErrors : {};
  const emailError =
    fieldErrors.email ??
    (tried && !email.trim() ? 'Enter their work email' : undefined);
  const rolesError =
    fieldErrors.roles ??
    (tried && roles.length === 0 ? 'Choose at least one role' : undefined);
  const otherError =
    invite.isError && Object.keys(fieldErrors).length === 0
      ? errorMessage(invite.error)
      : null;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!email.trim() || roles.length === 0) return;
    invite.mutate({
      body: {
        email: email.trim(),
        name: name.trim().length >= 2 ? name.trim() : undefined,
        roles,
      },
    });
  };

  return (
    <Card aria-labelledby="invite-title">
      <CardHeader
        titleId="invite-title"
        title="Invite your heads of unit"
        description="The managers who run your units. They add the objectives under your pillars, the initiatives that deliver them and the tasks for their people. Each person gets an email with a link to join; roles decide what they see and do, and can be changed later."
      />
      <CardBody>
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          {otherError && <Alert tone="danger">{otherError}</Alert>}
          <Field label="Work email" required error={emailError}>
            {(control) => (
              <Input
                {...control}
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Name"
            hint="Optional. Shown on work you give them before they join."
            error={fieldErrors.name}
          >
            {(control) => (
              <Input
                {...control}
                autoComplete="off"
                value={name}
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <RoleChoices
            value={roles}
            onChange={setRoles}
            canManageAdmins={canManageAdmins}
            error={rolesError}
          />
          <Button
            type="submit"
            variant="secondary"
            className="self-start"
            loading={invite.isPending}
          >
            Send invitation
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}
