import { alertEmail } from './alert-email.js';
import { changeWords, dayWords, describeUpdate } from './raise-alerts.js';

const task = {
  status: 'TODO',
  dueDate: new Date('2026-10-20T00:00:00Z'),
  assigneeId: 'a',
  assigneeInvitationId: null,
  title: 'Book the hall',
  startDate: new Date('2026-10-01T00:00:00Z'),
};

describe('alert words', () => {
  it('names each change, and nothing when nothing changed', () => {
    expect(describeUpdate(task, { status: 'DONE' })).toBe('marked it Done');
    expect(
      describeUpdate(task, { dueDate: '2026-10-30', dueDateReason: 'Late' }),
    ).toBe('moved the due date to 30 Oct 2026 (Late)');
    expect(describeUpdate(task, { assigneeId: 'b', title: 'Book it' })).toBe(
      'changed who holds it, changed its details',
    );
    expect(
      describeUpdate(task, {
        status: 'TODO',
        dueDate: '2026-10-20',
        startDate: '2026-10-01',
        title: 'Book the hall',
      }),
    ).toBeNull();
  });

  it('quotes a response, shortened', () => {
    expect(changeWords.response('Done.')).toBe('wrote a response: “Done.”');
    expect(changeWords.response('x'.repeat(300)).length).toBeLessThan(200);
    expect(changeWords.response(null)).toBe('cleared the response');
    expect(dayWords('2027-01-05')).toBe('5 Jan 2027');
  });

  it('sends one email for a burst, naming who did what', () => {
    const line = {
      title: 'Book the hall',
      context: 'PRJ-001 · Lagos launch',
      what: 'Hassan Danjuma marked it Done',
      url: 'https://sims.example/projects/1',
    };
    const one = alertEmail({
      organisationName: 'Meridian',
      name: 'Amara',
      daily: false,
      lines: [line],
      alertsUrl: 'https://sims.example/alerts',
    });
    expect(one.subject).toBe('Book the hall: Hassan Danjuma marked it Done');
    expect(one.text).toContain('Turn alert emails off on your Alerts page');
    const daily = alertEmail({
      organisationName: 'Meridian',
      name: 'Amara',
      daily: true,
      lines: [line, line],
      alertsUrl: 'https://sims.example/alerts',
    });
    expect(daily.subject).toBe('Today in Meridian: 2 changes to your work');
    expect(daily.html).toContain('https://sims.example/projects/1');
  });
});
