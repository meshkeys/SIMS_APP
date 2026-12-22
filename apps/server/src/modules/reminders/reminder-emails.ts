import {
  escapeHtml,
  type MailMessage,
} from '../../infrastructure/mail/index.js';

/** One line of a reminder: what, where, and why it is listed. */
export interface ReminderLine {
  /** "Task: Map the processes" */
  label: string;
  /** "DIG-002 · Mobile Banking 2.0 · P2 Digital Transformation" */
  context: string | null;
  /** "5 days overdue", "Due 24 Dec 2026" */
  detail: string | null;
  /** Absolute link into the app. */
  url: string;
}

export interface ReminderSection {
  title: string;
  lines: ReminderLine[];
  /** How many there are in all; more than the lines shown says "and N more". */
  total: number;
}

export interface ReminderEmailInput {
  organisationName: string;
  name: string;
  /** "Monday" for the weekly email; the line under the button says it. */
  sections: ReminderSection[];
  /** For the Strategy Office and MD/CEO: the plan at a glance. */
  overview: {
    missing: number;
    overdue: number;
    offTrack: number;
    followUp: { name: string; overdue: number; total: number }[];
    url: string;
  } | null;
  button: { label: string; url: string };
  /** Where to turn reminders off. */
  settingsUrl: string;
  /** What the settings line turns off, and the page: "alert emails", "Alerts". */
  settings?: { what: string; page: string };
}

const e = escapeHtml;
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export function render(
  subject: string,
  intro: string,
  input: ReminderEmailInput,
  footer: string,
): Omit<MailMessage, 'to'> {
  const settings = input.settings ?? {
    what: 'reminder emails',
    page: 'My work',
  };
  const greeting = `Hello ${input.name},`;
  const overviewText = input.overview
    ? [
        'Across the plan',
        `Missing ${input.overview.missing} · Overdue ${input.overview.overdue} · Off track ${input.overview.offTrack}`,
        ...(input.overview.followUp.length
          ? [
              `Follow up with: ${input.overview.followUp
                .map(
                  (p) => `${p.name} (${p.overdue} overdue, ${p.total} in all)`,
                )
                .join('; ')}`,
            ]
          : []),
        `Oversight: ${input.overview.url}`,
        '',
      ]
    : [];
  const text = [
    greeting,
    '',
    intro,
    '',
    ...overviewText,
    ...input.sections.flatMap((section) => [
      `${section.title} (${section.total})`,
      ...section.lines.map(
        (line) =>
          `- ${line.label}${line.context ? ` — ${line.context}` : ''}${line.detail ? ` — ${line.detail}` : ''}\n  ${line.url}`,
      ),
      ...(section.total > section.lines.length
        ? [`  and ${section.total - section.lines.length} more`]
        : []),
      '',
    ]),
    `${input.button.label}: ${input.button.url}`,
    '',
    footer,
    `Turn ${settings.what} off on your ${settings.page} page: ${input.settingsUrl}`,
  ].join('\n');

  const overviewHtml = input.overview
    ? `<div style="margin:0 0 20px;padding:14px 16px;background:#f4f3ef;border-radius:6px">
        <p style="margin:0 0 6px;font-size:13px;color:#5b6270">Across the plan</p>
        <p style="margin:0 0 8px;font-size:15px;font-weight:600">Missing ${input.overview.missing} · Overdue ${input.overview.overdue} · Off track ${input.overview.offTrack}</p>
        ${
          input.overview.followUp.length
            ? `<p style="margin:0 0 8px;font-size:13px">Follow up with: ${input.overview.followUp
                .map(
                  (p) =>
                    `<strong>${e(p.name)}</strong> (${p.overdue} overdue, ${p.total} in all)`,
                )
                .join('; ')}</p>`
            : ''
        }
        <a href="${e(input.overview.url)}" style="font-size:13px;color:#1f3a5f">Open Oversight</a>
      </div>`
    : '';
  const sectionsHtml = input.sections
    .map(
      (
        section,
      ) => `<h2 style="margin:20px 0 8px;font-size:15px">${e(section.title)} <span style="color:#5b6270;font-weight:400">(${section.total})</span></h2>
      <table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-top:1px solid #e3e1da">${section.lines
        .map(
          (line) =>
            `<tr><td style="padding:8px 0;border-bottom:1px solid #e3e1da;font-size:14px">
              <a href="${e(line.url)}" style="color:#1c1f24;font-weight:600;text-decoration:none">${e(line.label)}</a>
              ${line.context ? `<div style="font-size:12px;color:#5b6270">${e(line.context)}</div>` : ''}
            </td><td style="padding:8px 0 8px 12px;border-bottom:1px solid #e3e1da;font-size:12px;color:#8a4b0f;text-align:right;white-space:nowrap;vertical-align:top">${line.detail ? e(line.detail) : ''}</td></tr>`,
        )
        .join('')}</table>${
        section.total > section.lines.length
          ? `<p style="margin:6px 0 0;font-size:12px;color:#5b6270">and ${section.total - section.lines.length} more</p>`
          : ''
      }`,
    )
    .join('');
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f4f3ef;font-family:Segoe UI,Arial,sans-serif;color:#1c1f24">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e3e1da;border-radius:8px">
    <tr><td style="padding:32px">
      <p style="margin:0 0 12px;font-size:16px">${e(greeting)}</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.5">${e(intro)}</p>
      ${overviewHtml}
      ${sectionsHtml}
      <p style="margin:24px 0">
        <a href="${e(input.button.url)}" style="display:inline-block;background:#1f3a5f;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600">${e(input.button.label)}</a>
      </p>
      <p style="margin:0 0 4px;font-size:12px;color:#5b6270">${e(footer)}</p>
      <p style="margin:0;font-size:12px;color:#5b6270">Turn ${e(settings.what)} off on your <a href="${e(input.settingsUrl)}" style="color:#5b6270">${e(settings.page)}</a> page.</p>
    </td></tr>
  </table>
</body>
</html>`;
  return { subject, text, html };
}

/** The weekly email: what each person should act on, and the plan for leaders. */
export function weeklyEmail(
  input: ReminderEmailInput & { weekday: string },
): Omit<MailMessage, 'to'> {
  const count = (title: string) =>
    input.sections.find((s) => s.title === title)?.total ?? 0;
  const overdue = count('Overdue');
  const due = count('Due in the next 7 days');
  const parts = [
    overdue ? `${overdue} overdue` : null,
    due ? `${due} due this week` : null,
  ].filter(Boolean);
  const subject = parts.length
    ? `Your week in ${input.organisationName}: ${parts.join(', ')}`
    : `Your week in ${input.organisationName}`;
  const intro = input.sections.length
    ? 'Here is what needs your attention in SIMS this week.'
    : 'Nothing of yours needs attention this week. Here is the plan at a glance.';
  return render(
    subject,
    intro,
    input,
    `SIMS sends this every ${input.weekday} to people with something to act on.`,
  );
}

/**
 * The daily email: what is due soon, and meetings tomorrow. The subject
 * names what is due when anything is, otherwise the meeting.
 */
export function dueSoonEmail(
  input: ReminderEmailInput & { days: number },
): Omit<MailMessage, 'to'> {
  const total = (title: string) =>
    input.sections.find((s) => s.title === title)?.total ?? 0;
  const due = total('Due soon');
  const meetings = input.sections.find((s) => s.title === 'Meetings tomorrow');
  const window = `in the next ${plural(input.days, 'day')}`;
  const tomorrow =
    meetings && meetings.total > 0
      ? meetings.total === 1
        ? `You have a meeting tomorrow.`
        : `You have ${meetings.total} meetings tomorrow.`
      : null;
  const subject =
    due > 0
      ? `Due soon in ${input.organisationName}: ${plural(due, 'item')} ${window}`
      : meetings?.total === 1
        ? `Meeting tomorrow in ${input.organisationName}: ${meetings.lines[0]!.label.replace(/^Meeting: /, '')}`
        : `Meetings tomorrow in ${input.organisationName}: ${meetings?.total ?? 0}`;
  const intro = [
    due > 0 ? `${due === 1 ? 'This is' : 'These are'} due ${window}.` : null,
    tomorrow,
  ]
    .filter(Boolean)
    .join(' ');
  return render(subject, intro, input, 'Each item is reminded once.');
}

/** Overdue work passed on for follow-up (slice 48c). */
export function followUpEmail(
  input: ReminderEmailInput,
): Omit<MailMessage, 'to'> {
  const total = input.sections.reduce((sum, s) => sum + s.total, 0);
  return render(
    `To follow up in ${input.organisationName}: ${plural(total, 'item')} overdue`,
    `${total === 1 ? 'This has' : 'These have'} passed the due date. Please follow up with whoever holds ${total === 1 ? 'it' : 'them'}, or move the date if it has changed.`,
    input,
    'Each item is passed on once at each step; moving its due date starts again.',
  );
}
