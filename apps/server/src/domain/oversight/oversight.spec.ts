import type { OversightCheckKey } from '@sims/contracts';
import { describe, expect, it } from 'vitest';
import {
  oversee,
  type OversightSnapshot,
  type SnapshotPerson,
} from './oversight.js';

const ADA: SnapshotPerson = { id: 'm1', name: 'Ada Obi', invited: false };
const BAYO: SnapshotPerson = { id: 'm2', name: 'Bayo Ade', invited: false };
const NGOZI: SnapshotPerson = {
  id: 'inv1',
  name: 'Ngozi Eze',
  invited: true,
  expired: true,
};

type Initiative = OversightSnapshot['initiatives'][number];
const initiative = (over: Partial<Initiative>): Initiative => ({
  id: 'i1',
  code: 'CUS-001',
  title: 'Branch revamp',
  status: 'ACTIVE',
  visible: true,
  reviewed: true,
  health: 'GREEN',
  primaryElementId: 'o1',
  elementIds: ['o1'],
  owner: ADA,
  sponsor: null,
  end: '2027-06-30',
  milestones: [{ id: 'ms1', title: 'Pilot', due: '2027-03-01', open: true }],
  tasks: [
    {
      id: 't1',
      title: 'Pick sites',
      done: false,
      dueDate: '2027-01-15',
      assignee: BAYO,
    },
  ],
  ...over,
});

const snapshot = (
  initiatives: Initiative[],
  over: Partial<OversightSnapshot> = {},
): OversightSnapshot => ({
  today: '2027-01-20',
  elements: [
    {
      id: 'p1',
      code: 'P1',
      title: 'Customer Growth',
      parentId: null,
      depth: 1,
      owner: null,
      health: 'GREEN',
    },
    {
      id: 'o1',
      code: 'O1.1',
      title: 'Grow deposits',
      parentId: 'p1',
      depth: 2,
      owner: ADA,
      health: 'AMBER',
    },
    {
      id: 'o2',
      code: 'O1.2',
      title: 'Win SMEs',
      parentId: 'p1',
      depth: 2,
      owner: null,
      health: 'UNKNOWN',
    },
    {
      id: 'p2',
      code: 'P2',
      title: 'People',
      parentId: null,
      depth: 1,
      owner: null,
      health: 'UNKNOWN',
    },
  ],
  initiatives,
  ...over,
});

const check = (result: ReturnType<typeof oversee>, key: OversightCheckKey) =>
  result.checks.find((c) => c.key === key)!;
const titles = (result: ReturnType<typeof oversee>, key: OversightCheckKey) =>
  check(result, key).items.map((i) => i.title);

describe('oversee', () => {
  it('finds gaps in the plan', () => {
    const result = oversee(
      snapshot([
        initiative({}),
        initiative({
          id: 'i2',
          code: 'CUS-002',
          title: 'Ownerless',
          owner: null,
          sponsor: null,
          end: null,
          reviewed: false,
          milestones: [],
          tasks: [],
        }),
      ]),
    );
    expect(titles(result, 'PILLAR_NO_OBJECTIVES')).toEqual(['People']);
    expect(titles(result, 'OBJECTIVE_NO_OWNER')).toEqual(['Win SMEs']);
    expect(titles(result, 'OBJECTIVE_NO_INITIATIVES')).toEqual(['Win SMEs']);
    expect(titles(result, 'INITIATIVE_NO_OWNER')).toEqual(['Ownerless']);
    // Nobody owns it: the objective's owner is the one to chase.
    expect(check(result, 'INITIATIVE_NO_OWNER').items[0]!.responsible).toEqual({
      name: 'Ada Obi',
      invited: false,
    });
    expect(titles(result, 'INITIATIVE_NO_END_DATE')).toEqual(['Ownerless']);
    expect(titles(result, 'INITIATIVE_NOTHING_PLANNED')).toEqual(['Ownerless']);
    expect(titles(result, 'TO_BE_REVIEWED')).toEqual(['Ownerless']);
  });

  it('lists what is overdue, longest overdue first', () => {
    const result = oversee(
      snapshot([
        initiative({
          end: '2027-01-10',
          milestones: [
            { id: 'ms1', title: 'Pilot', due: '2027-01-19', open: true },
            { id: 'ms2', title: 'Design', due: '2027-01-01', open: true },
            { id: 'ms3', title: 'Done one', due: '2026-12-01', open: false },
          ],
        }),
      ]),
    );
    expect(titles(result, 'MILESTONE_OVERDUE')).toEqual(['Design', 'Pilot']);
    const [design] = check(result, 'MILESTONE_OVERDUE').items;
    expect(design).toMatchObject({
      kind: 'MILESTONE',
      initiativeId: 'i1',
      code: 'CUS-001',
      context: 'Branch revamp',
      detail: '19 days overdue',
      dueDate: '2027-01-01',
      pillar: { code: 'P1', title: 'Customer Growth' },
    });
    expect(check(result, 'TASK_OVERDUE').items[0]).toMatchObject({
      title: 'Pick sites',
      detail: '5 days overdue',
      responsible: { name: 'Bayo Ade', invited: false },
    });
    expect(check(result, 'INITIATIVE_PAST_END').items[0]!.detail).toBe(
      '10 days past its end date',
    );
    expect(result.counts.OVERDUE).toBe(4);
  });

  it('flags off-track work and work waiting for someone to join', () => {
    const result = oversee(
      snapshot([
        initiative({ health: 'RED', owner: NGOZI }),
        initiative({ id: 'i2', title: 'Wobbly', health: 'AMBER' }),
        initiative({
          id: 'i3',
          title: 'Not started',
          status: 'DRAFT',
          health: 'RED',
        }),
      ]),
    );
    expect(titles(result, 'INITIATIVE_DELAYED')).toEqual(['Branch revamp']);
    expect(titles(result, 'INITIATIVE_AT_RISK')).toEqual(['Wobbly']);
    expect(check(result, 'ELEMENT_OFF_TRACK').items[0]).toMatchObject({
      kind: 'OBJECTIVE',
      title: 'Grow deposits',
      detail: 'At risk',
    });
    expect(check(result, 'WAITING_FOR_INVITEE').items[0]).toMatchObject({
      title: 'Branch revamp',
      detail: 'Owner-to-be · invitation expired',
      responsible: { name: 'Ngozi Eze', invited: true },
    });
  });

  it('counts hidden work without listing it, and narrows to one pillar', () => {
    const hidden = oversee(
      snapshot([initiative({ visible: false, health: 'RED' })]),
    );
    // Its objective has an initiative, even if the viewer cannot see it.
    expect(titles(hidden, 'OBJECTIVE_NO_INITIATIVES')).toEqual(['Win SMEs']);
    expect(check(hidden, 'INITIATIVE_DELAYED').total).toBe(0);

    const p2 = oversee(snapshot([initiative({ health: 'RED' })]), 'p2');
    expect(titles(p2, 'PILLAR_NO_OBJECTIVES')).toEqual(['People']);
    expect(check(p2, 'INITIATIVE_DELAYED').total).toBe(0);
    expect(p2.counts).toEqual({ MISSING: 1, OVERDUE: 0, OFF_TRACK: 0 });
  });

  it('puts the people with the most overdue first', () => {
    const result = oversee(snapshot([initiative({})]));
    expect(result.people.map((p) => [p.name, p.overdue])).toEqual([
      ['Bayo Ade', 1],
      ['Ada Obi', 0],
    ]);
  });
});
