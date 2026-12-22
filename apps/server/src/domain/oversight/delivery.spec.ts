import {
  type DeliveryPerson,
  type DeliveryProject,
  overseeDelivery,
} from './delivery.js';

const FINANCE = { id: '00000000-0000-7000-8000-00000000000f', name: 'Finance' };
const HR = { id: '00000000-0000-7000-8000-0000000000a1', name: 'HR' };
const id = (n: number) =>
  `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ada: DeliveryPerson = {
  key: 'ada',
  name: 'Ada Obi',
  jobTitle: 'Head, Finance',
  invited: false,
  department: FINANCE,
};
const kemi: DeliveryPerson = {
  key: 'kemi',
  name: 'Kemi Ade',
  jobTitle: null,
  invited: false,
  department: HR,
};

const project = (over: Partial<DeliveryProject>): DeliveryProject => ({
  id: id(1),
  code: 'PRJ-001',
  name: 'Microfinance launch',
  status: 'ACTIVE',
  endDate: null,
  owner: ada,
  parts: [
    { id: id(10), department: FINANCE, hasLead: true },
    { id: id(11), department: HR, hasLead: false },
  ],
  tasks: [],
  ...over,
});

describe('overseeDelivery', () => {
  const today = '2026-12-22';

  it('puts red projects first and counts overdue work by department', () => {
    const result = overseeDelivery({
      today,
      projects: [
        project({
          id: id(2),
          code: 'PRJ-002',
          name: 'Quiet one',
          tasks: [
            {
              id: id(20),
              partId: id(10),
              title: 'On time',
              status: 'TODO',
              dueDate: '2027-01-10',
              isMilestone: false,
              holder: ada,
              dueDateMoves: 0,
              escalationLevel: 0,
            },
          ],
        }),
        project({
          tasks: [
            {
              id: id(21),
              partId: id(10),
              title: 'Open the accounts',
              status: 'TODO',
              dueDate: '2026-12-12',
              isMilestone: true,
              holder: ada,
              dueDateMoves: 0,
              escalationLevel: 0,
            },
            {
              id: id(22),
              partId: id(11),
              title: 'Hire the team',
              status: 'IN_PROGRESS',
              dueDate: '2026-12-20',
              isMilestone: false,
              holder: kemi,
              dueDateMoves: 0,
              escalationLevel: 0,
            },
            {
              id: id(23),
              partId: id(11),
              title: 'Done already',
              status: 'DONE',
              dueDate: '2026-12-01',
              isMilestone: false,
              holder: kemi,
              dueDateMoves: 0,
              escalationLevel: 0,
            },
          ],
        }),
        project({ id: id(3), code: 'PRJ-003', status: 'COMPLETED' }),
      ],
      actions: [],
      meetings: null,
    });
    expect(result.projects.map((p) => p.code)).toEqual(['PRJ-001', 'PRJ-002']);
    expect(result.projects[0]).toMatchObject({
      health: 'RED',
      overdueMilestones: 1,
      overdueTasks: 1,
      openTasks: 2,
      partsWithoutLead: 1,
    });
    expect(result.counts).toEqual({
      running: 2,
      offTrack: 1,
      overdueProjectWork: 2,
      overdueActions: 0,
    });
    expect(result.overdue.items.map((o) => [o.title, o.detail])).toEqual([
      ['Open the accounts', '10 days overdue'],
      ['Hire the team', '2 days overdue'],
    ]);
    expect(result.overdue.items[0]).toMatchObject({
      kind: 'PROJECT_MILESTONE',
      department: 'Finance',
      holder: { name: 'Ada Obi', jobTitle: 'Head, Finance' },
    });
    const finance = result.departments.find((d) => d.name === 'Finance')!;
    expect(finance).toMatchObject({
      parts: 2,
      partsWithoutLead: 0,
      openTasks: 2,
      overdueMilestones: 1,
    });
    expect(result.departments.find((d) => d.name === 'HR')).toMatchObject({
      parts: 2,
      partsWithoutLead: 2,
      overdueTasks: 1,
    });
    expect(result.people.map((p) => [p.name, p.overdue, p.open])).toEqual([
      ['Ada Obi', 1, 2],
      ['Kemi Ade', 1, 1],
    ]);
  });

  it('lists action items under their holder’s department, confidential ones counted only', () => {
    const meeting = (confidential: boolean) => ({
      id: id(confidential ? 31 : 30),
      title: confidential ? 'Staff welfare panel' : 'Party committee',
      date: '2026-12-01',
      confidential,
    });
    const result = overseeDelivery({
      today,
      projects: [],
      actions: [
        {
          id: id(40),
          title: 'Get venue quotes',
          status: 'TODO',
          dueDate: '2026-12-18',
          meeting: meeting(false),
          holder: kemi,
          dueDateMoves: 0,
          escalationLevel: 0,
        },
        {
          id: id(41),
          title: 'Private follow-up',
          status: 'TODO',
          dueDate: '2026-12-15',
          meeting: meeting(true),
          holder: kemi,
          dueDateMoves: 0,
          escalationLevel: 0,
        },
        {
          id: id(42),
          title: 'No holder, not due',
          status: 'TODO',
          dueDate: null,
          meeting: meeting(false),
          holder: null,
          dueDateMoves: 0,
          escalationLevel: 0,
        },
      ],
      meetings: { upcoming: 2, withoutMinutes: 1 },
    });
    expect(result.overdue.items.map((o) => o.title)).toEqual([
      'Get venue quotes',
    ]);
    expect(result.overdue.items[0]!.from).toEqual({
      kind: 'MEETING',
      id: id(30),
      label: 'Party committee',
    });
    expect(result.counts.overdueActions).toBe(1);
    expect(result.meetings).toEqual({
      upcoming: 2,
      withoutMinutes: 1,
      confidentialOverdue: 1,
    });
    expect(
      result.departments.map((d) => [d.name, d.openActions, d.overdueActions]),
    ).toEqual([
      ['HR', 2, 2],
      ['No department', 1, 0],
    ]);
  });
});
