import {
  type ReminderRunResult,
  type ReminderSettings,
  WEEKDAY_NAMES,
} from '@sims/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Select } from '@/components/ui/form';
import { ErrorState, Skeleton } from '@/components/ui/states';
import { apiKey, useApiMutation, useApiQuery } from '@/lib/api/query';
import { errorMessage } from '@/lib/api/errors';
import { formatDate } from '@/lib/format';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;

type Form = Pick<
  ReminderSettings,
  | 'enabled'
  | 'day'
  | 'hour'
  | 'dueSoonDays'
  | 'overdueLeadDays'
  | 'overdueOfficeDays'
>;

const LEAD_DAYS = [1, 2, 3, 5, 7, 10, 14];
const OFFICE_DAYS = [5, 7, 10, 14, 21, 30, 45, 60];
const after = (d: number) => (d === 1 ? 'After 1 day' : `After ${d} days`);

/** Reminder emails (ADR-043): when they go out, and sending them now. */
export function ReminderSettingsSection() {
  const settings = useApiQuery('getReminderSettings', {});
  if (settings.isPending) {
    return (
      <>
        <output className="sr-only">Loading the reminder settings…</output>
        <Skeleton className="h-96" />
      </>
    );
  }
  if (settings.isError) {
    return (
      <Card>
        <ErrorState
          error={settings.error}
          onRetry={() => void settings.refetch()}
        />
      </Card>
    );
  }
  return (
    <>
      <ReminderForm settings={settings.data} />
      <SendNow settings={settings.data} />
    </>
  );
}

function ReminderForm({ settings }: { settings: ReminderSettings }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>({
    enabled: settings.enabled,
    day: settings.day,
    hour: settings.hour,
    dueSoonDays: settings.dueSoonDays,
    overdueLeadDays: settings.overdueLeadDays,
    overdueOfficeDays: settings.overdueOfficeDays,
  });
  const [saved, setSaved] = useState(false);
  const save = useApiMutation('updateReminderSettings', {
    onSuccess: (updated) => {
      queryClient.setQueryData(apiKey('getReminderSettings', {}), updated);
      setSaved(true);
    },
  });
  const changes = Object.fromEntries(
    (Object.keys(form) as (keyof Form)[])
      .filter((key) => form[key] !== settings[key])
      .map((key) => [key, form[key]]),
  ) as Partial<Form>;
  const dirty = Object.keys(changes).length > 0;
  const set = (change: Partial<Form>) => {
    setSaved(false);
    save.reset();
    setForm((f) => ({ ...f, ...change }));
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (dirty) save.mutate({ body: changes });
  };

  return (
    <Card aria-labelledby="reminders-title">
      <CardHeader
        titleId="reminders-title"
        title="Reminder emails"
        description="SIMS emails people about their own work, so the Strategy Office does not have to chase by hand. Each reminder goes out once; anyone can turn them off for themselves on their My work page."
      />
      <CardBody>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
          {saved && <Alert tone="success">Reminder settings saved.</Alert>}
          {save.isError && (
            <Alert tone="danger">{errorMessage(save.error)}</Alert>
          )}

          <label className="flex items-center gap-3 text-sm font-medium text-ink">
            <input
              type="checkbox"
              className="size-4"
              checked={form.enabled}
              onChange={(e) => set({ enabled: e.target.checked })}
            />
            Send reminder emails
          </label>

          <fieldset
            disabled={!form.enabled}
            className="grid gap-4 disabled:opacity-60 sm:grid-cols-3"
          >
            <legend className="sr-only">When reminders go out</legend>
            <Field
              label="Weekly email on"
              hint="Each person’s overdue work, what is due that week, what is off track and gaps to fill."
            >
              {(control) => (
                <Select
                  {...control}
                  value={form.day}
                  onChange={(e) => set({ day: Number(e.target.value) })}
                >
                  {WEEKDAY_NAMES.map((name, index) => (
                    <option key={name} value={index + 1}>
                      {name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label="At"
              hint={`Your organisation’s time (${settings.timezone}). Daily reminders go out at the same hour.`}
            >
              {(control) => (
                <Select
                  {...control}
                  value={form.hour}
                  onChange={(e) => set({ hour: Number(e.target.value) })}
                >
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      {hourLabel(h)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label="Due soon"
              hint="A daily email about tasks, milestones, project tasks and meeting action items coming due."
            >
              {(control) => (
                <Select
                  {...control}
                  value={form.dueSoonDays}
                  onChange={(e) => set({ dueSoonDays: Number(e.target.value) })}
                >
                  <option value={0}>Off</option>
                  {Array.from({ length: 14 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d === 1 ? '1 day ahead' : `${d} days ahead`}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-medium text-ink">
              Overdue project tasks and action items
            </legend>
            <Field
              label="Tell those running the work"
              hint="The department part’s lead and the project owner, or the meeting’s chair and whoever scheduled it."
            >
              {(control) => (
                <Select
                  {...control}
                  value={form.overdueLeadDays}
                  onChange={(e) =>
                    set({ overdueLeadDays: Number(e.target.value) })
                  }
                >
                  <option value={0}>Never</option>
                  {LEAD_DAYS.map((d) => (
                    <option key={d} value={d}>
                      {after(d)} overdue
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label="Tell the Strategy Office"
              hint="Not for confidential meetings. Moving a due date starts both again."
            >
              {(control) => (
                <Select
                  {...control}
                  value={form.overdueOfficeDays}
                  onChange={(e) =>
                    set({ overdueOfficeDays: Number(e.target.value) })
                  }
                >
                  <option value={0}>Never</option>
                  {OFFICE_DAYS.map((d) => (
                    <option key={d} value={d}>
                      {after(d)} overdue
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </fieldset>

          <ul className="list-disc pl-5 text-sm text-ink-muted">
            <li>
              The Strategy Office and the MD/CEO also get the plan at a glance
              in their weekly email: what is missing, overdue and off track, and
              who to follow up with.
            </li>
            <li>
              People invited who have not joined after three days are reminded
              once of the work waiting for them, with a new link.
            </li>
            <li>
              The chair and attendees of a meeting are reminded the day before.
            </li>
            <li>Escalations move up the ladder on their timings every day.</li>
          </ul>

          <div>
            <Button type="submit" disabled={!dirty} loading={save.isPending}>
              Save reminder settings
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function SendNow({ settings }: { settings: ReminderSettings }) {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<{
    run: 'DAILY' | 'WEEKLY';
    counts: ReminderRunResult;
  } | null>(null);
  const run = useApiMutation('runReminders', {
    onSuccess: async (counts, input) => {
      setResult({ run: input.body.run, counts });
      await queryClient.invalidateQueries({
        queryKey: apiKey('getReminderSettings', {}),
      });
    },
  });
  const last = (date: string | null) => (date ? formatDate(date) : 'not yet');

  return (
    <Card aria-labelledby="send-now-title">
      <CardHeader
        titleId="send-now-title"
        title="Send now"
        description={`Daily reminders last went out ${last(settings.lastDailyOn)}; weekly emails ${last(settings.lastWeeklyOn)}. Sending now does not send anyone the same reminder twice.`}
      />
      <CardBody className="flex flex-col gap-4">
        {!settings.enabled && (
          <Alert tone="info">
            Reminder emails are off: nothing goes out on its own until they are
            turned on.
          </Alert>
        )}
        {run.isError && <Alert tone="danger">{errorMessage(run.error)}</Alert>}
        {result && (
          <Alert tone="success">
            {result.counts.sent === 0
              ? 'Nothing new to send: everyone already has this one, or has nothing to act on.'
              : `Sent ${result.counts.sent} ${result.counts.sent === 1 ? 'email' : 'emails'}.`}
          </Alert>
        )}
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            loading={run.isPending && run.variables?.body.run === 'WEEKLY'}
            disabled={run.isPending}
            onClick={() => run.mutate({ body: { run: 'WEEKLY' } })}
          >
            Send this week’s emails now
          </Button>
          <Button
            variant="secondary"
            loading={run.isPending && run.variables?.body.run === 'DAILY'}
            disabled={run.isPending}
            onClick={() => run.mutate({ body: { run: 'DAILY' } })}
          >
            Send today’s reminders now
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
