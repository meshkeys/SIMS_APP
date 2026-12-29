import type { AlertEmailChoice, AlertView } from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useSession } from '@/auth/use-auth';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Select } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/states';
import { errorMessage } from '@/lib/api/errors';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { cn } from '@/lib/cn';
import { formatDeadline } from '@/lib/format';

const KIND: Record<AlertView['subject'], string> = {
  TASK: 'Task',
  PROJECT_TASK: 'Project task',
  MEETING_ACTION: 'Action item',
  INITIATIVE: 'Initiative',
  QUESTION: 'Board oversight',
  PROJECT_RESOURCE: 'Resource request',
};

const EMAIL_CHOICES: Record<AlertEmailChoice, string> = {
  IMMEDIATE: 'As they happen (a few minutes after)',
  DAILY: 'Once a day, with the daily reminders',
  OFF: 'Never: the bell is enough',
};

/**
 * Alerts (slice 49b): what others changed on the tasks, project tasks,
 * action items and initiatives you hold or help run, newest first.
 */
export function AlertsPage() {
  const alerts = useApiQuery('listAlerts', {});
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: apiKey('listAlerts', {}) }),
      queryClient.invalidateQueries({ queryKey: apiKey('countAlerts', {}) }),
    ]);
  const markRead = useApiMutation('markAlertsRead', { onSuccess: refresh });

  if (alerts.isPending)
    return (
      <div className="flex flex-col gap-6">
        <output className="sr-only">Loading your alerts…</output>
        <Skeleton className="h-8 w-60" />
        <Skeleton className="h-48" />
      </div>
    );
  if (alerts.isError)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Alerts" />
        <Card>
          <ErrorState
            error={alerts.error}
            onRetry={() => void alerts.refetch()}
          />
        </Card>
      </div>
    );

  const { items, unread, alertEmails } = alerts.data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Alerts"
        description="What others changed on the tasks, project tasks, action items and initiatives you hold or help run."
        actions={
          unread > 0 && (
            <Button
              variant="secondary"
              loading={markRead.isPending}
              onClick={() => markRead.mutate({ body: {} })}
            >
              Mark all read
            </Button>
          )
        }
      />
      {markRead.error && (
        <Alert tone="danger">{errorMessage(markRead.error)}</Alert>
      )}
      <Card aria-labelledby="alerts-list">
        <CardHeader
          titleId="alerts-list"
          title={unread > 0 ? `${unread} unread` : 'All read'}
          description="The latest 50. Open one to go to it."
        />
        <CardBody className="pt-0">
          {items.length === 0 ? (
            <EmptyState
              title="No alerts yet"
              description="When someone changes work you hold or help run, you will see it here."
            />
          ) : (
            <ul className="divide-y divide-border">
              {items.map((alert) => (
                <AlertRow
                  key={alert.id}
                  alert={alert}
                  onOpen={() =>
                    alert.read
                      ? Promise.resolve()
                      : markRead.mutateAsync({ body: { ids: [alert.id] } })
                  }
                />
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      <EmailChoice value={alertEmails} />
    </div>
  );
}

function AlertRow({
  alert,
  onOpen,
}: {
  alert: AlertView;
  onOpen: () => Promise<unknown>;
}) {
  const { organisation } = useSession();
  const navigate = useNavigate();
  const who = alert.actor?.name ?? 'Someone';
  return (
    <li>
      <a
        href={alert.link}
        aria-label={`${who} ${alert.change}. ${KIND[alert.subject]}: ${alert.title}${alert.read ? '' : ' (unread)'}`}
        onClick={(event) => {
          event.preventDefault();
          void onOpen()
            .catch(() => undefined)
            .then(() => navigate({ href: alert.link }));
        }}
        className={cn(
          'flex items-start gap-3 rounded-md px-2 py-3 transition-colors hover:bg-surface-muted',
          !alert.read && 'bg-primary-soft/40',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'mt-1.5 size-2 shrink-0 rounded-full',
            alert.read ? 'bg-transparent' : 'bg-primary',
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-ink">
            <span className="font-medium">{who}</span> {alert.change}
          </span>
          <span className="block text-sm font-medium text-ink">
            {KIND[alert.subject]}: {alert.title}
          </span>
          <span className="block text-xs text-ink-muted">
            {alert.context && `${alert.context} · `}
            {formatDeadline(alert.at, organisation.timezone)}
          </span>
        </span>
      </a>
    </li>
  );
}

function EmailChoice({ value }: { value: AlertEmailChoice }) {
  const queryClient = useQueryClient();
  const save = useApiMutation('setAlertEmails', {
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: apiKey('listAlerts', {}) }),
  });
  return (
    <Card aria-labelledby="alert-emails">
      <CardHeader
        titleId="alert-emails"
        title="Alert emails"
        description="Your choice only. Alerts always show here and on the bell."
      />
      <CardBody className="flex flex-col gap-2 pt-0">
        <Select
          aria-label="Email me about changes"
          className="w-auto max-w-sm"
          value={value}
          disabled={save.isPending}
          onChange={(event) =>
            save.mutate({
              body: { alertEmails: event.target.value as AlertEmailChoice },
            })
          }
        >
          {Object.entries(EMAIL_CHOICES).map(([choice, label]) => (
            <option key={choice} value={choice}>
              {label}
            </option>
          ))}
        </Select>
        {save.error && (
          <p role="alert" className="text-xs text-danger">
            {errorMessage(save.error)}
          </p>
        )}
      </CardBody>
    </Card>
  );
}
