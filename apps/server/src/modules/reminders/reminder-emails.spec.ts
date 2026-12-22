import { dueSoonEmail, weeklyEmail } from './reminder-emails.js';

const base = {
  organisationName: 'Meridian <Group>',
  name: 'Hassan & co',
  button: { label: 'Open My work', url: 'https://sims.example/my-work' },
  settingsUrl: 'https://sims.example/my-work#email',
  overview: null,
};
const line = (label: string, detail: string | null) => ({
  label,
  context: 'DIG-002 · Mobile Banking 2.0',
  detail,
  url: 'https://sims.example/initiatives/x',
});

describe('reminder emails', () => {
  it('sums up the week in the subject and lists each section', () => {
    const mail = weeklyEmail({
      ...base,
      weekday: 'Monday',
      sections: [
        {
          title: 'Overdue',
          lines: [line('Task: <b>Map</b>', '5 days overdue')],
          total: 3,
        },
        {
          title: 'Due in the next 7 days',
          lines: [line('Milestone: Pilot', 'Due 24 Dec')],
          total: 1,
        },
      ],
    });
    expect(mail.subject).toBe(
      'Your week in Meridian <Group>: 3 overdue, 1 due this week',
    );
    expect(mail.text).toContain('Overdue (3)');
    expect(mail.text).toContain(
      '- Task: <b>Map</b> — DIG-002 · Mobile Banking 2.0 — 5 days overdue',
    );
    expect(mail.text).toContain('and 2 more');
    expect(mail.text).toContain('SIMS sends this every Monday');
    expect(mail.html).toContain('Task: &lt;b&gt;Map&lt;/b&gt;');
    expect(mail.html).toContain('Hello Hassan &amp; co,');
    expect(mail.html).not.toContain('<b>Map');
  });

  it('gives leaders the plan at a glance', () => {
    const mail = weeklyEmail({
      ...base,
      weekday: 'Monday',
      sections: [],
      overview: {
        missing: 9,
        overdue: 40,
        offTrack: 19,
        followUp: [{ name: 'Bola Johnson', overdue: 6, total: 9 }],
        url: 'https://sims.example/oversight',
      },
    });
    expect(mail.subject).toBe('Your week in Meridian <Group>');
    expect(mail.text).toContain('Missing 9 · Overdue 40 · Off track 19');
    expect(mail.text).toContain('Bola Johnson (6 overdue, 9 in all)');
  });

  it('says what is due soon', () => {
    const mail = dueSoonEmail({
      ...base,
      days: 3,
      sections: [
        {
          title: 'Due soon',
          lines: [line('Task: Pick sites', 'Due 23 Dec 2026')],
          total: 1,
        },
      ],
    });
    expect(mail.subject).toBe(
      'Due soon in Meridian <Group>: 1 item in the next 3 days',
    );
    expect(mail.text).toContain('This is due in the next 3 days.');
  });

  it('names the meeting when only a meeting is coming', () => {
    const mail = dueSoonEmail({
      ...base,
      days: 3,
      sections: [
        {
          title: 'Meetings tomorrow',
          lines: [line('Meeting: Party committee', 'Tomorrow, 16:00')],
          total: 1,
        },
      ],
    });
    expect(mail.subject).toBe(
      'Meeting tomorrow in Meridian <Group>: Party committee',
    );
    expect(mail.text).toContain('You have a meeting tomorrow.');
  });
});
