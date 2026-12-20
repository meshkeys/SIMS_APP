import { describe, expect, it } from 'vitest';
import {
  cellDate,
  cellMoney,
  planImport,
  type Cell,
  type ImportContext,
  type ImportInput,
} from './plan-import.js';

const context = (over: Partial<ImportContext> = {}): ImportContext => ({
  hasObjectiveLevel: true,
  pillars: [{ id: 'p1', code: 'P1', title: 'Customer Growth' }],
  objectives: [
    { id: 'o1', code: 'O1.1', title: 'Grow deposits', parentId: 'p1' },
  ],
  initiatives: [{ id: 'i1', code: 'CUS-001', title: 'Branch revamp' }],
  tasks: [{ initiativeId: 'i1', title: 'Pick sites' }],
  people: new Map([
    ['ada@x.example', { kind: 'MEMBER', id: 'm1', name: 'Ada Obi' }],
    ['ngozi@x.example', { kind: 'INVITEE', id: 'inv1', name: 'Ngozi Eze' }],
  ]),
  ...over,
});

const rows = (...list: Cell[][]) =>
  list.map((cells, index) => ({ row: index + 2, cells }));
const input = (over: Partial<ImportInput>): ImportInput => ({
  Pillars: [],
  Objectives: [],
  Initiatives: [],
  Tasks: [],
  ...over,
});
const sheet = (
  result: ReturnType<typeof planImport>,
  name: keyof ImportInput,
) => result.preview.sheets.find((s) => s.name === name)!.rows;

describe('cells', () => {
  it('reads dates from cells, serials, ISO and day-first text', () => {
    expect(cellDate(new Date('2027-03-01T00:00:00Z'))).toBe('2027-03-01');
    expect(cellDate(46447)).toBe('2027-03-01');
    expect(cellDate('2027-3-1')).toBe('2027-03-01');
    expect(cellDate('01/03/2027')).toBe('2027-03-01');
    expect(cellDate('')).toBeNull();
    expect(cellDate('31/02/2027')).toBeUndefined();
    expect(cellDate('next week')).toBeUndefined();
  });

  it('reads amounts with currency signs and commas', () => {
    expect(cellMoney(5000)).toBe(5000);
    expect(cellMoney('₦50,000,000')).toBe(50_000_000);
    expect(cellMoney(null)).toBeNull();
    expect(cellMoney('lots')).toBeUndefined();
  });
});

describe('planImport', () => {
  it('builds a whole new branch, parents named by rows of the same file', () => {
    const result = planImport(
      input({
        Pillars: rows(['Operational Excellence', 'Run lean']),
        Objectives: rows([
          'operational excellence',
          'Cut costs',
          null,
          'ada@x.example',
        ]),
        Initiatives: rows([
          'Cut costs',
          'Shared services',
          'ngozi@x.example',
          '2027-01-01',
          '2027-06-30',
          '₦1,000,000',
        ]),
        Tasks: rows([
          'Shared services',
          'Map processes',
          'ada@x.example',
          '15/02/2027',
        ]),
      }),
      context(),
    );
    expect(result.preview.errors).toBe(0);
    expect(result.preview.create).toEqual({
      Pillars: 1,
      Objectives: 1,
      Initiatives: 1,
      Tasks: 1,
    });
    expect(result.operations.objectives[0]).toMatchObject({
      pillar: { newKey: 'Pillars:2' },
      ownerId: 'm1',
    });
    expect(result.operations.initiatives[0]).toMatchObject({
      objective: { newKey: 'Objectives:2' },
      owner: { memberId: null, invitationId: 'inv1' },
      start: '2027-01-01',
      end: '2027-06-30',
      budget: 1_000_000,
    });
    expect(result.operations.tasks[0]).toMatchObject({
      initiative: { newKey: 'Initiatives:2' },
      dueDate: '2027-02-15',
    });
    expect(sheet(result, 'Initiatives')[0]!.owner).toBe('Ngozi Eze (invited)');
  });

  it('finds parents already in the plan by title or code, and skips what is there', () => {
    const result = planImport(
      input({
        Pillars: rows(['customer growth']),
        Objectives: rows(['P1', 'Grow deposits'], ['P1', 'Win SMEs']),
        Initiatives: rows(['O1.1', 'New app']),
        Tasks: rows(
          ['CUS-001', 'Pick sites'],
          ['Branch revamp', 'Sign leases'],
        ),
      }),
      context(),
    );
    expect(result.preview.errors).toBe(0);
    expect(result.preview.existing).toEqual({
      Pillars: 1,
      Objectives: 1,
      Initiatives: 0,
      Tasks: 1,
    });
    expect(result.operations.objectives).toEqual([
      expect.objectContaining({
        pillar: { existingId: 'p1' },
        title: 'Win SMEs',
      }),
    ]);
    expect(result.operations.initiatives[0]!.objective).toEqual({
      existingId: 'o1',
    });
    expect(result.operations.tasks).toEqual([
      expect.objectContaining({
        initiative: { existingId: 'i1' },
        title: 'Sign leases',
      }),
    ]);
  });

  it('says what is wrong with each row, in plain words', () => {
    const result = planImport(
      input({
        Objectives: rows(
          ['Nowhere', 'Lost objective'],
          ['P1', 'Owned by invitee', null, 'ngozi@x.example'],
        ),
        Initiatives: rows(
          ['O1.1', 'Bad dates', 'who@nowhere.example', 'soon', '2027-01-01'],
          ['O1.1', 'Backwards', null, '2027-06-01', '2027-01-01', 'lots'],
          ['Lost objective', 'Orphan'],
        ),
      }),
      context(),
    );
    const objectives = sheet(result, 'Objectives');
    expect(objectives[0]!.problems[0]).toContain('No pillar called “Nowhere”');
    expect(objectives[1]!.problems[0]).toContain('has not joined yet');
    const [bad, backwards, orphan] = sheet(result, 'Initiatives');
    expect(bad!.problems).toEqual([
      expect.stringContaining('invite them first'),
      expect.stringContaining('“soon” is not a date'),
    ]);
    expect(backwards!.problems).toEqual([
      'The end date is before the start date.',
      'The budget “lots” is not an amount.',
    ]);
    expect(orphan!.problems[0]).toContain('Objectives row 2 has a problem');
    expect(result.preview.errors).toBe(5);
  });

  it('asks for the code when a name is not unique, and catches repeats', () => {
    const result = planImport(
      input({
        Objectives: rows(['P1', 'Same'], ['P1', 'same']),
        Initiatives: rows(
          ['Grow deposits', 'Twice'],
          ['Grow deposits', 'Twice'],
        ),
      }),
      context({
        objectives: [
          { id: 'o1', code: 'O1.1', title: 'Grow deposits', parentId: 'p1' },
          { id: 'o2', code: 'O2.1', title: 'Grow deposits', parentId: 'p2' },
        ],
      }),
    );
    expect(sheet(result, 'Objectives')[1]!.problems[0]).toContain(
      'also on row 2',
    );
    expect(sheet(result, 'Initiatives')[0]!.problems[0]).toContain(
      'use its code instead',
    );
    expect(sheet(result, 'Initiatives')[1]!.problems).toContain(
      'Listed twice: also on row 2.',
    );
  });
});
