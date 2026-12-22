import {
  escapeHtml,
  type MailMessage,
} from '../../infrastructure/mail/index.js';

/** What is being given: a task (with its initiative) or an initiative. */
export type RequestedWork =
  | {
      kind: 'TASK';
      title: string;
      initiative: { code: string; title: string };
      dueDate: Date | null;
    }
  | { kind: 'INITIATIVE'; code: string; title: string; dueDate: Date | null }
  /** A project to own (ADR-046). */
  | { kind: 'PROJECT'; code: string; title: string; dueDate: Date | null }
  /** A task in a project. */
  | {
      kind: 'PROJECT_TASK';
      title: string;
      project: { code: string; title: string };
      dueDate: Date | null;
    }
  /** An action item from a meeting (ADR-049). */
  | {
      kind: 'MEETING_ACTION';
      title: string;
      /** e.g. "Year-end party committee, 3 Feb 2027". */
      meeting: string;
      dueDate: Date | null;
    }
  /** Several at once, from a bulk set-up (ADR-041): one email, one link. */
  | {
      kind: 'SEVERAL';
      items: {
        kind: 'TASK' | 'INITIATIVE' | 'ACTION';
        /** e.g. "CUS-004 · Branch revamp" or "Map processes (CUS-004)". */
        label: string;
        dueDate: Date | null;
      }[];
    };

const piecesOfWork = (n: number) =>
  `${n} ${n === 1 ? 'piece' : 'pieces'} of work`;

/** A short name for the work, for subjects and the audit trail. */
export const requestedWorkTitle = (work: RequestedWork) =>
  work.kind === 'SEVERAL' ? piecesOfWork(work.items.length) : work.title;

export interface WorkRequestEmailInput {
  organisationName: string;
  /** Who gave the work. */
  requesterName: string;
  /** The invitee's name as typed by the inviter, if any. */
  inviteeName: string | null;
  work: RequestedWork;
  acceptUrl: string;
  expiresAt: Date;
  /** IANA zone used to show dates, e.g. "Africa/Lagos". */
  timezone: string;
  /** A reminder of work given earlier and still waiting (ADR-043). */
  reminder?: boolean;
}

/**
 * The email sent when work is given to someone invited who has not joined
 * yet (ADR-040): what it is, who asked, and a button to join and take it on.
 * Plain-text and HTML parts; all user input escaped.
 */
export function workRequestEmail(
  input: WorkRequestEmailInput,
): Omit<MailMessage, 'to'> {
  const date = (value: Date, timeZone: string) =>
    new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'long',
      // Due dates are calendar days (stored at UTC midnight).
      timeZone,
    }).format(value);
  const { work } = input;
  const what =
    work.kind === 'SEVERAL'
      ? piecesOfWork(work.items.length)
      : work.kind === 'TASK' || work.kind === 'PROJECT_TASK'
        ? 'a task'
        : work.kind === 'MEETING_ACTION'
          ? 'an action item'
          : work.kind === 'PROJECT'
            ? 'a project'
            : 'an initiative';
  const subject =
    (input.reminder ? 'Reminder: ' : '') +
    (work.kind === 'SEVERAL'
      ? `${input.requesterName} has given you ${what} in ${input.organisationName}`
      : `${input.requesterName} has given you ${what} in ${input.organisationName}: ${work.title}`);
  const due = (value: Date | null) =>
    value ? ` (due ${date(value, 'UTC')})` : '';
  const facts: [string, string][] =
    work.kind === 'SEVERAL'
      ? work.items.map((item) => [
          item.kind === 'TASK'
            ? 'Task'
            : item.kind === 'ACTION'
              ? 'Action item'
              : 'Initiative',
          `${item.label}${due(item.dueDate)}`,
        ])
      : work.kind === 'TASK'
        ? [
            ['Task', work.title],
            [
              'Initiative',
              `${work.initiative.code} · ${work.initiative.title}`,
            ],
          ]
        : work.kind === 'PROJECT_TASK'
          ? [
              ['Task', work.title],
              ['Project', `${work.project.code} · ${work.project.title}`],
            ]
          : work.kind === 'MEETING_ACTION'
            ? [
                ['Action item', work.title],
                ['From the meeting', work.meeting],
              ]
            : work.kind === 'PROJECT'
              ? [['Project', `${work.code} · ${work.title}`]]
              : [['Initiative', `${work.code} · ${work.title}`]];
  if (work.kind !== 'SEVERAL' && work.dueDate)
    facts.push(['Due', date(work.dueDate, 'UTC')]);
  const role =
    work.kind === 'SEVERAL'
      ? 'You would own the initiatives and be responsible for the tasks.'
      : work.kind === 'TASK' ||
          work.kind === 'PROJECT_TASK' ||
          work.kind === 'MEETING_ACTION'
        ? 'You would be responsible for it.'
        : work.kind === 'PROJECT'
          ? 'You would be its owner: you plan its workstreams and tasks and see it through.'
          : 'You would be its owner: you plan it, start delivery and report on it.';
  const expires = date(input.expiresAt, input.timezone);
  const greeting = input.inviteeName ? `Hello ${input.inviteeName},` : 'Hello,';

  const text = [
    greeting,
    '',
    `${input.requesterName} has given you ${what} in ${input.organisationName} on SIMS, the strategy execution platform. ${role}`,
    '',
    ...facts.map(([label, value]) => `${label}: ${value}`),
    '',
    'Join to accept it:',
    input.acceptUrl,
    '',
    `Once you join, it is yours and appears under My work. This link replaces any earlier invitation link, works once and expires on ${expires}.`,
    "If you weren't expecting this, you can ignore this email.",
  ].join('\n');

  const e = escapeHtml;
  const rows = facts
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;font-size:13px;color:#5b6270;vertical-align:top">${e(label)}</td><td style="padding:6px 0;font-size:14px;font-weight:600">${e(value)}</td></tr>`,
    )
    .join('');
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f4f3ef;font-family:Segoe UI,Arial,sans-serif;color:#1c1f24">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e3e1da;border-radius:8px">
    <tr><td style="padding:32px">
      <p style="margin:0 0 12px;font-size:16px">${e(greeting)}</p>
      <p style="margin:0 0 16px;font-size:16px;line-height:1.5">
        <strong>${e(input.requesterName)}</strong> has given you ${what} in
        <strong>${e(input.organisationName)}</strong> on SIMS. ${e(role)}
      </p>
      <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px;border-top:1px solid #e3e1da;border-bottom:1px solid #e3e1da;width:100%">${rows}</table>
      <p style="margin:0 0 24px">
        <a href="${e(input.acceptUrl)}" style="display:inline-block;background:#1f3a5f;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600">Join and accept</a>
      </p>
      <p style="margin:0 0 8px;font-size:13px;color:#5b6270">Once you join, it is yours and appears under My work. This link replaces any earlier invitation link, works once and expires on ${e(expires)}.</p>
      <p style="margin:0;font-size:13px;color:#5b6270">If you weren't expecting this, you can ignore this email.</p>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}
