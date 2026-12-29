import { budgetImport } from './budget-import.js';
import {
  budgetTotals,
  canRequestFor,
  decidesResource,
  lineTotals,
  resourcePermissions,
} from './project-budget.js';

describe('project budget', () => {
  const lines = [
    { id: 'it', budgeted: 1000, spent: 300 },
    { id: 'hr', budgeted: 500, spent: 0 },
  ];
  const resources = [
    { budgetLineId: 'it', status: 'APPROVED' as const, estimatedCost: 400 },
    { budgetLineId: 'it', status: 'SECURED' as const, estimatedCost: 300 },
    { budgetLineId: 'hr', status: 'REQUESTED' as const, estimatedCost: 250 },
    { budgetLineId: null, status: 'DECLINED' as const, estimatedCost: 999 },
  ];

  it('adds up budgeted, spent, committed and what waits for a decision', () => {
    expect(budgetTotals(lines, resources)).toEqual({
      budgeted: 1500,
      spent: 300,
      committed: 400,
      remaining: 800,
      awaitingDecision: 250,
      overBudget: false,
    });
    expect(lineTotals(lines[0]!, resources)).toEqual({
      committed: 400,
      remaining: 300,
      overBudget: false,
      resources: 2,
    });
  });

  it('flags a line and the project over budget', () => {
    const over = [{ id: 'it', budgeted: 500, spent: 300 }];
    expect(lineTotals(over[0]!, resources).overBudget).toBe(true);
    expect(budgetTotals(over, resources)).toMatchObject({
      remaining: -200,
      overBudget: true,
    });
  });

  const project = { status: 'ACTIVE' as const, ownerId: 'owner' };
  const as = (membershipId: string, roles: string[] = ['TASK_OWNER']) => ({
    membershipId,
    roles: roles as never,
  });

  it('lets the owner request for anything, a lead for their own workstream', () => {
    expect(canRequestFor(as('owner'), project, null)).toBe(true);
    expect(canRequestFor(as('lead'), project, { leadId: 'lead' })).toBe(true);
    expect(canRequestFor(as('lead'), project, { leadId: 'x' })).toBe(false);
    expect(canRequestFor(as('lead'), project, null)).toBe(false);
    expect(
      canRequestFor(as('owner'), { ...project, status: 'COMPLETED' }, null),
    ).toBe(false);
  });

  it('lets whoever the request went to decide, and the requester secure once approved', () => {
    const waiting = {
      status: 'REQUESTED' as const,
      requestedById: 'lead',
      deciderLevel: 'APPROVER' as const,
      deciderId: 'fin',
    };
    expect(resourcePermissions(as('lead'), project, waiting)).toEqual({
      edit: true,
      remove: true,
      decide: false,
      secure: false,
    });
    expect(resourcePermissions(as('fin'), project, waiting).decide).toBe(true);
    // The Strategy Office sees it but no longer decides it.
    expect(
      resourcePermissions(as('x', ['STRATEGY_OFFICE']), project, waiting)
        .decide,
    ).toBe(false);
    const approved = { ...waiting, status: 'APPROVED' as const };
    expect(resourcePermissions(as('lead'), project, approved)).toEqual({
      edit: false,
      remove: false,
      decide: false,
      secure: true,
    });
    expect(resourcePermissions(as('other'), project, approved).secure).toBe(
      false,
    );
  });

  it('sends the MD/CEO level to any MD/CEO but whoever asked', () => {
    const ceoLevel = {
      requestedById: 'lead',
      deciderLevel: 'CEO' as const,
      deciderId: null,
    };
    expect(decidesResource(as('md', ['CEO']), ceoLevel)).toBe(true);
    expect(decidesResource(as('fin'), ceoLevel)).toBe(false);
    expect(decidesResource(as('lead', ['CEO']), ceoLevel)).toBe(false);
    // An approver removed from the organisation leaves it with the MD/CEO.
    const orphan = { ...ceoLevel, deciderLevel: 'APPROVER' as const };
    expect(decidesResource(as('md', ['CEO']), orphan)).toBe(true);
    // Requests from before approvers stay with the Strategy Office.
    const legacy = { ...ceoLevel, deciderLevel: 'STRATEGY_OFFICE' as const };
    expect(decidesResource(as('so', ['STRATEGY_OFFICE']), legacy)).toBe(true);
    expect(decidesResource(as('md', ['CEO']), legacy)).toBe(false);
  });
});

describe('budget import', () => {
  const context = {
    lines: [{ id: 'line-it', category: 'Technology' }],
    resources: [{ name: 'Core banking licence' }],
    workstreams: [{ id: 'ws-hr', name: 'Human Resources' }],
    format: (n: number) => `₦${n.toLocaleString('en-GB')}`,
  };
  const row = (n: number, ...cells: (string | number | null)[]) => ({
    row: n,
    cells: [...cells, ...Array(10 - cells.length).fill(null)],
  });

  it('adds budget lines and resources, linking categories added in the same file', () => {
    const { preview, operations } = budgetImport(
      [
        row(
          2,
          'Resource',
          'Staffing',
          'Branch managers',
          'People',
          4,
          '₦24,000,000',
          null,
          '31/03/2027',
          'human resources',
          'Two branches',
        ),
        row(3, 'Budget', 'Staffing', null, null, null, 60_000_000, 5_000_000),
        row(4, 'budget', 'Technology', null, null, null, 1000),
        row(
          5,
          'Resource',
          'Technology',
          'Laptops',
          'equipment',
          20,
          12_000_000,
        ),
        row(6, 'Resource', null, 'Core banking licence', 'Software'),
      ],
      context,
    );
    expect(preview.errors).toBe(0);
    expect(preview.create).toEqual({ lines: 1, resources: 2 });
    expect(preview.existing).toEqual({ lines: 1, resources: 1 });
    expect(preview.rows.map((r) => r.status)).toEqual([
      'CREATE',
      'CREATE',
      'EXISTS',
      'CREATE',
      'EXISTS',
    ]);
    expect(preview.rows[1]!.details).toBe('₦60,000,000 · spent ₦5,000,000');
    expect(operations.resources[0]).toEqual({
      name: 'Branch managers',
      type: 'PEOPLE',
      quantity: 4,
      estimatedCost: 24_000_000,
      neededBy: '2027-03-31',
      justification: 'Two branches',
      workstreamId: 'ws-hr',
      budgetLine: { newKey: 'staffing' },
    });
    expect(operations.resources[1]!.budgetLine).toEqual({
      existingId: 'line-it',
    });
  });

  it('explains each problem in plain words', () => {
    const { preview } = budgetImport(
      [
        row(2, 'Cost', 'Travel'),
        row(3, 'Budget', 'Travel'),
        row(
          4,
          'Resource',
          'Marketing',
          'Billboards',
          'Signs',
          0,
          'lots',
          null,
          'soon',
          'Legal',
        ),
        row(5, 'Resource', null, 'Desks', 'Equipment'),
        row(6, 'Resource', null, 'Desks', 'Equipment'),
      ],
      context,
    );
    const problems = preview.rows.map((r) => r.problems.join(' '));
    expect(problems[0]).toMatch(/Budget or Resource/);
    expect(problems[1]).toMatch(/amount budgeted/);
    expect(problems[2]).toMatch(/resource type as one of/);
    expect(problems[2]).toMatch(/whole number/);
    expect(problems[2]).toMatch(/total cost as a number/);
    expect(problems[2]).toMatch(/“soon” is not a date/);
    expect(problems[2]).toMatch(/no workstream called Legal/);
    expect(problems[2]).toMatch(/no budget category called Marketing/);
    expect(problems[3]).toBe('');
    expect(problems[4]).toMatch(/appears twice/);
    expect(preview.errors).toBe(4);
  });
});
