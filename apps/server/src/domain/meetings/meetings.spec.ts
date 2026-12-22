import type { ImportPerson } from '../strategy/plan-import.js';
import {
  canChangeActionStatus,
  canRunMeeting,
  canSeeMeeting,
  isPartOfMeeting,
} from './meeting-access.js';
import { cellTime, meetingImport } from './meeting-import.js';

const as = (membershipId: string, roles: string[] = ['TASK_OWNER']) => ({
  membershipId,
  roles: roles as never,
});
const meeting = {
  chairId: 'chair',
  createdById: 'secretary',
  attendeeIds: ['guest'],
  assigneeIds: ['doer'],
  confidential: false,
};

describe('meeting access', () => {
  it('shows a meeting to its own people and the Strategy Office', () => {
    for (const who of ['chair', 'secretary', 'guest', 'doer'])
      expect(canSeeMeeting(as(who), meeting)).toBe(true);
    expect(canSeeMeeting(as('someone'), meeting)).toBe(false);
    const office = as('office', ['STRATEGY_OFFICE']);
    expect(canSeeMeeting(office, meeting)).toBe(true);
    expect(isPartOfMeeting(office, meeting)).toBe(false);
    // A confidential meeting stays with its own people.
    const secret = { ...meeting, confidential: true };
    expect(canSeeMeeting(office, secret)).toBe(false);
    expect(canSeeMeeting(as('guest'), secret)).toBe(true);
    expect(canSeeMeeting(as('x', ['CEO']), meeting)).toBe(false);
  });

  it('lets the chair and whoever scheduled it run it', () => {
    expect(canRunMeeting(as('chair'), meeting)).toBe(true);
    expect(canRunMeeting(as('secretary'), meeting)).toBe(true);
    expect(canRunMeeting(as('guest'), meeting)).toBe(false);
    expect(canRunMeeting(as('doer'), meeting)).toBe(false);
  });

  it('lets whoever holds an action item change its status', () => {
    const action = { assigneeId: 'doer' };
    expect(canChangeActionStatus(as('doer'), meeting, action)).toBe(true);
    expect(canChangeActionStatus(as('chair'), meeting, action)).toBe(true);
    expect(canChangeActionStatus(as('guest'), meeting, action)).toBe(false);
  });
});

describe('meeting import', () => {
  it('reads times written in many ways', () => {
    expect(cellTime('9:30')).toBe('09:30');
    expect(cellTime('14.05')).toBe('14:05');
    expect(cellTime('2pm')).toBe('14:00');
    expect(cellTime('12:15 am')).toBe('00:15');
    expect(cellTime(0.5)).toBe('12:00');
    expect(cellTime(new Date(Date.UTC(1899, 11, 30, 8, 45)))).toBe('08:45');
    expect(cellTime(null)).toBeNull();
    expect(cellTime('9')).toBeUndefined();
    expect(cellTime('25:00')).toBeUndefined();
    expect(cellTime('soon')).toBeUndefined();
  });

  const people = new Map<string, ImportPerson>([
    ['funmi@x.ng', { kind: 'MEMBER', id: 'm-funmi', name: 'Funmi' }],
    ['kemi@x.ng', { kind: 'MEMBER', id: 'm-kemi', name: 'Kemi' }],
    ['ngozi@x.ng', { kind: 'INVITEE', id: 'i-ngozi', name: 'Ngozi' }],
  ]);
  const context = {
    meetings: [{ id: 'meet-1', title: 'Kick-off', meetingDate: '2027-01-10' }],
    actions: [{ meetingId: 'meet-1', title: 'Open the accounts' }],
    projects: [{ id: 'p-1', code: 'PRJ-001', name: 'Branch opening' }],
    people,
    uploader: { id: 'm-owner', name: 'Hassan' },
  };
  const row = (n: number, ...cells: (string | number | null)[]) => ({
    row: n,
    cells: [...cells, ...Array(12 - cells.length).fill(null)],
  });

  it('adds meetings with attendees and their action items', () => {
    const { preview, operations } = meetingImport(
      [
        row(
          2,
          'Weekly review',
          '2027-02-03',
          '09:00',
          '10:00',
          'Board room',
          'funmi@x.ng',
          'kemi@x.ng, funmi@x.ng',
          'prj-001',
          null,
          null,
          null,
          'Progress and risks',
        ),
        row(
          3,
          'Weekly review',
          null,
          null,
          null,
          null,
          null,
          'kemi@x.ng',
          null,
          'Draft the budget',
          'kemi@x.ng',
          '2027-02-10',
        ),
        row(
          4,
          'weekly review',
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          'Hire tellers',
          'ngozi@x.ng',
        ),
        row(
          5,
          'Kick-off',
          '2027-01-10',
          null,
          null,
          null,
          null,
          null,
          null,
          'Open the accounts',
        ),
        row(
          6,
          'Kick-off',
          '10/01/2027',
          null,
          null,
          null,
          null,
          null,
          null,
          'Sign the lease',
        ),
      ],
      context,
    );
    expect(preview.errors).toBe(0);
    expect(preview.create).toEqual({ meetings: 1, actions: 3 });
    expect(preview.existing).toEqual({ meetings: 0, actions: 1 });
    expect(preview.rows.map((r) => r.status)).toEqual([
      'CREATE',
      'CREATE',
      'CREATE',
      'EXISTS',
      'CREATE',
    ]);
    expect(operations.meetings[0]).toMatchObject({
      title: 'Weekly review',
      meetingDate: '2027-02-03',
      startTime: '09:00',
      endTime: '10:00',
      chairId: 'm-funmi',
      projectId: 'p-1',
      agenda: 'Progress and risks',
      attendeeIds: ['m-kemi', 'm-funmi'],
    });
    expect(operations.actions.map((a) => a.title)).toEqual([
      'Draft the budget',
      'Hire tellers',
      'Sign the lease',
    ]);
    expect(operations.actions[1]!.assignee).toEqual({
      memberId: null,
      invitationId: 'i-ngozi',
    });
    expect(operations.actions[2]!.meeting).toEqual({ existingId: 'meet-1' });
  });

  it('explains each problem in plain words', () => {
    const { preview } = meetingImport(
      [
        row(2, 'Steering', null),
        row(
          3,
          'Launch',
          '2027-03-01',
          '11:00',
          '10:00',
          null,
          'ngozi@x.ng',
          'nobody@x.ng',
          'PRJ-999',
        ),
        row(
          4,
          'Retro',
          '2027-03-05',
          null,
          null,
          null,
          null,
          null,
          null,
          'Write it up',
        ),
        row(
          5,
          'Kick-off',
          '2027-01-10',
          '08:00',
          null,
          null,
          null,
          null,
          null,
          'Pay rent',
        ),
        row(
          6,
          'Retro',
          '2027-03-06',
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          'kemi@x.ng',
        ),
      ],
      context,
    );
    const problems = preview.rows.map((r) => r.problems.join(' '));
    expect(problems[0]).toMatch(/Give the date on the first row of Steering/);
    expect(problems[1]).toMatch(/must end after it starts/);
    expect(problems[1]).toMatch(/Ngozi has not joined yet: the chair/);
    expect(problems[1]).toMatch(/nobody@x.ng has joined/);
    expect(problems[1]).toMatch(/no project PRJ-999 that you can see/);
    // An action item needs no project or workstream.
    expect(problems[2]).toBe('');
    expect(problems[3]).toMatch(/already in SIMS/);
    expect(problems[4]).toMatch(/Name the action item/);
    expect(preview.errors).toBe(4);
  });
});
