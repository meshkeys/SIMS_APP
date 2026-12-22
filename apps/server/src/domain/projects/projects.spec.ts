import type { ImportPerson } from '../strategy/plan-import.js';
import {
  canChangeTaskStatus,
  canCreateProject,
  canManageWorkstreamTasks,
  canSeeProject,
  projectPermissions,
} from './project-access.js';
import {
  type HealthTask,
  nextMilestone,
  progressOf,
  projectHealth,
  taskCounts,
} from './project-health.js';
import { projectImport } from './project-import.js';

const TODAY = '2027-03-15';
const task = (over: Partial<HealthTask> = {}): HealthTask => ({
  title: 'Task',
  status: 'TODO',
  dueDate: null,
  isMilestone: false,
  ...over,
});

describe('project health', () => {
  it('counts tasks and progress', () => {
    const tasks = [
      task({ status: 'DONE' }),
      task({ dueDate: '2027-03-01' }),
      task({ status: 'BLOCKED' }),
    ];
    const counts = taskCounts(tasks, TODAY);
    expect(counts).toEqual({ total: 3, done: 1, overdue: 1, blocked: 1 });
    expect(progressOf(counts)).toBe(33.3);
    expect(progressOf(taskCounts([], TODAY))).toBeNull();
  });

  it('is green on time, amber with a late or blocked task', () => {
    const base = {
      status: 'ACTIVE' as const,
      endDate: '2027-12-31',
      today: TODAY,
    };
    const onTime = [
      task({ dueDate: '2027-04-01' }),
      task(),
      task(),
      task(),
      task(),
    ];
    expect(projectHealth({ ...base, tasks: onTime })).toBe('GREEN');
    expect(
      projectHealth({
        ...base,
        tasks: [...onTime, task({ dueDate: '2027-03-01' })],
      }),
    ).toBe('AMBER');
    expect(
      projectHealth({
        ...base,
        tasks: [...onTime, task({ status: 'BLOCKED' })],
      }),
    ).toBe('AMBER');
  });

  it('is red with an overdue key milestone, a missed end date or many late tasks', () => {
    const base = {
      status: 'ACTIVE' as const,
      endDate: '2027-12-31',
      today: TODAY,
    };
    const many = [task(), task(), task(), task(), task()];
    expect(
      projectHealth({
        ...base,
        tasks: [...many, task({ dueDate: '2027-03-01', isMilestone: true })],
      }),
    ).toBe('RED');
    expect(projectHealth({ ...base, endDate: '2027-03-01', tasks: many })).toBe(
      'RED',
    );
    expect(
      projectHealth({
        ...base,
        tasks: [task({ dueDate: '2027-03-01' }), task(), task()],
      }),
    ).toBe('RED');
  });

  it('is unknown with no tasks or cancelled, green once completed', () => {
    const base = { endDate: null, today: TODAY };
    expect(projectHealth({ ...base, status: 'PLANNING', tasks: [] })).toBe(
      'UNKNOWN',
    );
    expect(
      projectHealth({ ...base, status: 'CANCELLED', tasks: [task()] }),
    ).toBe('UNKNOWN');
    expect(
      projectHealth({
        ...base,
        status: 'COMPLETED',
        tasks: [task({ dueDate: '2027-01-01' })],
      }),
    ).toBe('GREEN');
  });

  it('finds the next open key milestone, undated last', () => {
    expect(
      nextMilestone([
        task({ title: 'Undated', isMilestone: true }),
        task({ title: 'Later', isMilestone: true, dueDate: '2027-06-01' }),
        task({ title: 'Sooner', isMilestone: true, dueDate: '2027-04-01' }),
        task({
          title: 'Done',
          isMilestone: true,
          dueDate: '2027-01-01',
          status: 'DONE',
        }),
        task({ title: 'Not a milestone', dueDate: '2027-02-01' }),
      ]),
    ).toEqual({ title: 'Sooner', dueDate: '2027-04-01' });
    expect(nextMilestone([task()])).toBeNull();
  });
});

describe('project access', () => {
  const project = {
    status: 'ACTIVE' as const,
    createdById: 'creator',
    ownerId: 'owner',
    sponsorId: 'sponsor',
    leadIds: ['lead'],
    assigneeIds: ['doer'],
  };
  const as = (membershipId: string, roles: string[] = ['TASK_OWNER']) => ({
    membershipId,
    roles: roles as never,
  });

  it('shows a project to the people on it, the Strategy Office and the MD', () => {
    for (const who of ['owner', 'sponsor', 'lead', 'doer', 'creator'])
      expect(canSeeProject(as(who), project)).toBe(true);
    expect(canSeeProject(as('x', ['STRATEGY_OFFICE']), project)).toBe(true);
    expect(canSeeProject(as('x', ['CEO']), project)).toBe(true);
    expect(canSeeProject(as('x', ['BOARD']), project)).toBe(false);
    expect(canSeeProject(as('x'), project)).toBe(false);
  });

  it('lets the owner plan, only the Strategy Office assign and remove', () => {
    expect(projectPermissions(as('owner'), project)).toEqual({
      edit: true,
      assign: false,
      plan: true,
      remove: false,
    });
    expect(projectPermissions(as('x', ['STRATEGY_OFFICE']), project)).toEqual({
      edit: true,
      assign: true,
      plan: true,
      remove: true,
    });
    expect(projectPermissions(as('x', ['CEO']), project).edit).toBe(false);
  });

  it('lets a lead manage their own workstream and an assignee move their task', () => {
    const mine = { leadId: 'lead' };
    expect(canManageWorkstreamTasks(as('lead'), project, mine)).toBe(true);
    expect(
      canManageWorkstreamTasks(as('lead'), project, { leadId: 'other' }),
    ).toBe(false);
    expect(
      canChangeTaskStatus(as('doer'), project, mine, { assigneeId: 'doer' }),
    ).toBe(true);
    expect(
      canChangeTaskStatus(as('doer'), project, mine, { assigneeId: 'x' }),
    ).toBe(false);
  });

  it('lets the Strategy Office, and the roles it ticks, create projects', () => {
    expect(canCreateProject(as('x', ['STRATEGY_OFFICE']), [])).toBe(true);
    expect(canCreateProject(as('x', ['SYSTEM_ADMIN']), [])).toBe(true);
    expect(canCreateProject(as('x', ['EXECUTIVE_SPONSOR']), [])).toBe(false);
    expect(
      canCreateProject(as('x', ['EXECUTIVE_SPONSOR']), ['EXECUTIVE_SPONSOR']),
    ).toBe(true);
    expect(canCreateProject(as('x', ['TASK_OWNER']), ['CEO'])).toBe(false);
  });

  it('takes no planning once completed or cancelled', () => {
    const closed = { ...project, status: 'COMPLETED' as const };
    expect(projectPermissions(as('owner'), closed).plan).toBe(false);
    expect(projectPermissions(as('owner'), closed).edit).toBe(true);
    expect(
      canChangeTaskStatus(
        as('doer'),
        closed,
        { leadId: null },
        {
          assigneeId: 'doer',
        },
      ),
    ).toBe(false);
  });
});

describe('project import', () => {
  const people = new Map<string, ImportPerson>([
    ['ada@x.ng', { kind: 'MEMBER', id: 'm-ada', name: 'Ada Obi' }],
    ['tunde@x.ng', { kind: 'MEMBER', id: 'm-tunde', name: 'Tunde Bello' }],
    ['new@x.ng', { kind: 'INVITEE', id: 'i-new', name: 'Ngozi Eze' }],
  ]);
  const context = {
    workstreams: [
      { id: 'ws-fin', name: 'Finance', leadId: 'm-ada', leadName: 'Ada Obi' },
    ],
    tasks: [{ workstreamId: 'ws-fin', title: 'Open bank accounts' }],
    departments: [{ id: 'd-hr', name: 'Human Resources' }],
    people,
  };
  const row = (n: number, ...cells: (string | number | Date | null)[]) => ({
    row: n,
    cells: [...cells, ...Array(8 - cells.length).fill(null)],
  });

  it('adds workstreams and tasks, links departments by name and keeps what is there', () => {
    const { preview, operations } = projectImport(
      [
        row(2, 'Finance', 'ada@x.ng'),
        row(3, 'Finance', null, 'Open bank accounts'),
        row(
          4,
          'Finance',
          null,
          'Set up payroll',
          'tunde@x.ng',
          '01/04/2027',
          '2027-04-30',
          'yes',
        ),
        row(
          5,
          'human resources',
          'tunde@x.ng',
          'Hire branch staff',
          'new@x.ng',
          null,
          '30/05/2027',
        ),
        row(6, 'Human Resources', null, 'Run induction'),
      ],
      context,
    );
    expect(preview.errors).toBe(0);
    expect(preview.create).toEqual({ workstreams: 1, tasks: 3 });
    expect(preview.existing).toEqual({ workstreams: 1, tasks: 1 });
    expect(preview.rows.map((r) => r.status)).toEqual([
      'EXISTS',
      'EXISTS',
      'CREATE',
      'CREATE',
      'CREATE',
    ]);
    expect(preview.rows[2]!.details).toBe(
      'Starts 1 Apr 2027 · Due 30 Apr 2027 · key milestone',
    );
    expect(preview.rows[3]!.assignee).toBe('Ngozi Eze (invited)');
    expect(operations.workstreams).toEqual([
      {
        key: 'human resources',
        name: 'Human Resources',
        departmentId: 'd-hr',
        leadId: 'm-tunde',
      },
    ]);
    expect(operations.tasks[0]).toMatchObject({
      workstream: { existingId: 'ws-fin' },
      title: 'Set up payroll',
      assignee: { memberId: 'm-tunde', invitationId: null },
      startDate: '2027-04-01',
      dueDate: '2027-04-30',
      isMilestone: true,
    });
    expect(operations.tasks[1]).toMatchObject({
      workstream: { newKey: 'human resources' },
      assignee: { memberId: null, invitationId: 'i-new' },
    });
  });

  it('explains each problem in plain words', () => {
    const { preview } = projectImport(
      [
        row(2, null, null, 'Orphan task'),
        row(3, 'Legal', 'new@x.ng'),
        row(4, 'Finance', 'tunde@x.ng'),
        row(5, 'IT', null, 'Buy laptops', 'nobody@x.ng', '31/02/2027'),
        row(
          6,
          'IT',
          null,
          'Wire office',
          null,
          '2027-05-01',
          '2027-04-01',
          'maybe',
        ),
        row(7, 'IT', null, 'Buy laptops'),
        row(8, 'IT', null, null, 'ada@x.ng'),
      ],
      context,
    );
    const problems = preview.rows.map((r) => r.problems.join(' '));
    expect(problems[0]).toMatch(/Name the workstream/);
    expect(problems[1]).toMatch(/Ngozi Eze has not joined yet/);
    expect(problems[2]).toMatch(/Finance is led by Ada Obi/);
    expect(problems[3]).toMatch(/nobody@x.ng/);
    expect(problems[3]).toMatch(/start date “31\/02\/2027” is not a date/);
    expect(problems[4]).toMatch(/due date is before the start date/);
    expect(problems[4]).toMatch(/yes or no/);
    expect(problems[5]).toMatch(/appears twice/);
    expect(problems[6]).toMatch(/Name the task/);
    expect(preview.errors).toBe(7);
  });
});
