import type { MailMessage } from '../../infrastructure/mail/index.js';
import { render } from '../reminders/reminder-emails.js';

export interface AlertEmailLine {
  title: string;
  context: string | null;
  /** "Hassan Danjuma marked it Done" */
  what: string;
  url: string;
}

const MAX_LINES = 25;

/**
 * One email for a person's alerts (slice 49b): as they happen (a few minutes
 * after, so a burst of changes comes as one), or once a day.
 */
export function alertEmail(input: {
  organisationName: string;
  name: string;
  daily: boolean;
  lines: AlertEmailLine[];
  alertsUrl: string;
}): Omit<MailMessage, 'to'> {
  const total = input.lines.length;
  const first = input.lines[0]!;
  const subject = input.daily
    ? `Today in ${input.organisationName}: ${total === 1 ? '1 change' : `${total} changes`} to your work`
    : total === 1
      ? `${first.title}: ${first.what}`.slice(0, 140)
      : `${total} changes to your work in ${input.organisationName}`;
  return render(
    subject,
    input.daily
      ? 'Here is what others changed on your work today.'
      : total === 1
        ? 'Someone changed something you are part of.'
        : 'Others changed things you are part of.',
    {
      organisationName: input.organisationName,
      name: input.name,
      sections: [
        {
          title: 'What changed',
          total,
          lines: input.lines.slice(0, MAX_LINES).map((line) => ({
            label: line.title,
            context: [line.what, line.context].filter(Boolean).join(' · '),
            detail: null,
            url: line.url,
          })),
        },
      ],
      overview: null,
      button: { label: 'Open your alerts', url: input.alertsUrl },
      settingsUrl: input.alertsUrl,
      settings: { what: 'alert emails', page: 'Alerts' },
    },
    'You get these because you hold the work or help run it. You can have them once a day instead.',
  );
}
