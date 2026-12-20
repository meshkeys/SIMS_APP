import { workRequestEmail } from './work-request-email.js';

const base = {
  organisationName: 'Meridian <Group>',
  requesterName: 'Hassan & co',
  inviteeName: 'Ngozi "N" Eze',
  acceptUrl: 'https://sims.example/accept-invitation?token=abc',
  expiresAt: new Date('2027-01-08T10:00:00Z'),
  timezone: 'Africa/Lagos',
};

describe('workRequestEmail', () => {
  it('describes a task with its initiative and due date', () => {
    const mail = workRequestEmail({
      ...base,
      work: {
        kind: 'TASK',
        title: 'Map the journey',
        initiative: { code: 'DIG-002', title: 'Mobile Banking 2.0' },
        dueDate: new Date('2027-01-29T00:00:00Z'),
      },
    });
    expect(mail.subject).toBe(
      'Hassan & co has given you a task in Meridian <Group>: Map the journey',
    );
    expect(mail.text).toContain('Initiative: DIG-002 · Mobile Banking 2.0');
    expect(mail.text).toContain('Due: 29 January 2027');
    expect(mail.text).toContain('expires on 8 January 2027');
  });

  it('describes an initiative to own, escaping everything in the HTML', () => {
    const mail = workRequestEmail({
      ...base,
      work: {
        kind: 'INITIATIVE',
        code: 'DIG-020',
        title: '<script>x</script>',
        dueDate: null,
      },
    });
    expect(mail.text).toContain('You would be its owner');
    expect(mail.text).not.toContain('Due:');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).toContain('Hassan &amp; co');
    expect(mail.html).toContain('Ngozi &quot;N&quot; Eze');
  });

  it('lists several pieces of work in one email', () => {
    const mail = workRequestEmail({
      ...base,
      work: {
        kind: 'SEVERAL',
        items: [
          {
            kind: 'INITIATIVE',
            label: 'OPS-001 · Shared services',
            dueDate: null,
          },
          {
            kind: 'TASK',
            label: 'Map processes (OPS-001)',
            dueDate: new Date('2027-02-15T00:00:00Z'),
          },
        ],
      },
    });
    expect(mail.subject).toBe(
      'Hassan & co has given you 2 pieces of work in Meridian <Group>',
    );
    expect(mail.text).toContain('Initiative: OPS-001 · Shared services');
    expect(mail.text).toContain(
      'Task: Map processes (OPS-001) (due 15 February 2027)',
    );
  });
});
