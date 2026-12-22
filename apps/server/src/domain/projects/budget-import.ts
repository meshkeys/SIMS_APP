/**
 * Bulk upload of a project's budget lines and resource requests from one
 * sheet (ADR-048). A row is a budget line (Budget) or a resource the project
 * needs (Resource). Pure, like the other imports.
 */
import type {
  BudgetImportCounts,
  BudgetImportPreview,
  BudgetImportRow,
  ResourceType,
} from '@sims/contracts';
import {
  cellDate,
  cellMoney,
  cellText,
  type SheetRow,
} from '../strategy/plan-import.js';

export const BUDGET_IMPORT_COLUMNS = [
  'Row type (Budget or Resource)',
  'Budget category',
  'Resource needed',
  'Resource type',
  'Quantity',
  'Amount (budget, or the resource’s total cost)',
  'Spent so far (budget rows)',
  'Needed by (resource rows)',
  'Workstream (resource rows)',
  'Notes',
] as const;

/** How resource types are written in the sheet. */
export const RESOURCE_TYPE_WORDS: Record<ResourceType, string> = {
  PEOPLE: 'People',
  EQUIPMENT: 'Equipment',
  SOFTWARE: 'Software',
  FUNDING: 'Funding',
  SPACE: 'Space',
  SERVICES: 'Services',
  OTHER: 'Other',
};

export interface BudgetImportContext {
  lines: { id: string; category: string }[];
  resources: { name: string }[];
  workstreams: { id: string; name: string }[];
  /** e.g. "₦", for the preview. */
  format: (amount: number) => string;
}

export type LineRef = { existingId: string } | { newKey: string };

export interface BudgetImportOperations {
  lines: {
    key: string;
    category: string;
    description: string | null;
    budgeted: number;
    spent: number;
  }[];
  resources: {
    name: string;
    type: ResourceType;
    quantity: number;
    estimatedCost: number | null;
    neededBy: string | null;
    justification: string | null;
    workstreamId: string | null;
    budgetLine: LineRef | null;
  }[];
}

const norm = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
const TYPES = new Map(
  (Object.entries(RESOURCE_TYPE_WORDS) as [ResourceType, string][]).map(
    ([type, word]) => [word.toLowerCase(), type],
  ),
);
const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function budgetImport(
  rows: SheetRow[],
  context: BudgetImportContext,
): { preview: BudgetImportPreview; operations: BudgetImportOperations } {
  const lines = new Map(context.lines.map((l) => [norm(l.category), l]));
  const resources = new Set(context.resources.map((r) => norm(r.name)));
  const workstreams = new Map(
    context.workstreams.map((w) => [norm(w.name), w]),
  );
  const newLines = new Set<string>();
  const seenResources = new Set<string>();
  const operations: BudgetImportOperations = { lines: [], resources: [] };
  const out: BudgetImportRow[] = [];
  const create: BudgetImportCounts = { lines: 0, resources: 0 };
  const existing: BudgetImportCounts = { lines: 0, resources: 0 };
  let errors = 0;

  // Budget rows first, so a resource can name a category added further down.
  for (const { cells } of rows) {
    if (norm(cellText(cells[0])) !== 'budget') continue;
    const key = norm(cellText(cells[1]));
    if (key && !lines.has(key)) newLines.add(key);
  }
  const plannedLines = new Set<string>();

  for (const { row, cells } of rows) {
    const problems: string[] = [];
    const kindText = norm(cellText(cells[0]));
    const kind =
      kindText === 'budget'
        ? 'BUDGET'
        : kindText === 'resource'
          ? 'RESOURCE'
          : null;
    const category = cellText(cells[1]).replace(/\s+/g, ' ');
    const notes = cellText(cells[9]) || null;
    let name = '';
    let details: string | null = null;
    let status: BudgetImportRow['status'] = 'CREATE';

    if (!kind) {
      problems.push('Write Budget or Resource in the first column.');
      name = category || cellText(cells[2]);
    } else if (kind === 'BUDGET') {
      name = category;
      const amount = cellMoney(cells[5]);
      const spent = cellMoney(cells[6]);
      if (!category) problems.push('Name the budget category.');
      else if (category.length < 2 || category.length > 80)
        problems.push('Keep the category between 2 and 80 characters.');
      if (amount === undefined || amount === null)
        problems.push('Give the amount budgeted, as a number.');
      if (spent === undefined)
        problems.push(
          'Give the amount spent so far as a number, or leave it empty.',
        );
      if (notes && notes.length > 500)
        problems.push('Keep the notes under 500 characters.');
      const key = norm(category);
      if (category && plannedLines.has(key))
        problems.push(`${category} appears twice in this file.`);
      plannedLines.add(key);
      if (typeof amount === 'number')
        details = [
          context.format(amount),
          typeof spent === 'number' && spent > 0
            ? `spent ${context.format(spent)}`
            : null,
        ]
          .filter(Boolean)
          .join(' · ');
      if (problems.length === 0) {
        if (lines.has(key)) {
          status = 'EXISTS';
          existing.lines++;
        } else {
          operations.lines.push({
            key,
            category,
            description: notes,
            budgeted: amount as number,
            spent: (spent as number | null) ?? 0,
          });
          create.lines++;
        }
      }
    } else {
      name = cellText(cells[2]).replace(/\s+/g, ' ');
      const typeText = norm(cellText(cells[3]));
      const type = TYPES.get(typeText);
      const quantityCell = cells[4];
      const quantity =
        quantityCell === null ||
        quantityCell === undefined ||
        quantityCell === ''
          ? 1
          : Number(cellText(quantityCell).replace(/,/g, ''));
      const cost = cellMoney(cells[5]);
      const neededBy = cellDate(cells[7]);
      const workstreamText = cellText(cells[8]);
      const workstream = workstreamText
        ? workstreams.get(norm(workstreamText))
        : null;
      if (!name) problems.push('Name the resource needed.');
      else if (name.length < 2 || name.length > 200)
        problems.push('Keep the resource name between 2 and 200 characters.');
      if (!type)
        problems.push(
          `Write the resource type as one of: ${Object.values(RESOURCE_TYPE_WORDS).join(', ')}.`,
        );
      if (!Number.isInteger(quantity) || quantity < 1)
        problems.push('Give the quantity as a whole number, 1 or more.');
      if (cost === undefined)
        problems.push('Give the total cost as a number, or leave it empty.');
      if (neededBy === undefined)
        problems.push(
          `The needed-by date “${cellText(cells[7])}” is not a date. Use a date like 30/06/2027.`,
        );
      if (workstreamText && !workstream)
        problems.push(
          `This project has no workstream called ${workstreamText}. Add it first, or leave it empty.`,
        );
      let budgetLine: LineRef | null = null;
      if (category) {
        const key = norm(category);
        const line = lines.get(key);
        if (line) budgetLine = { existingId: line.id };
        else if (newLines.has(key)) budgetLine = { newKey: key };
        else
          problems.push(
            `There is no budget category called ${category}. Add a Budget row for it, or leave it empty.`,
          );
      }
      if (notes && notes.length > 2000)
        problems.push('Keep the notes under 2,000 characters.');
      const key = norm(name);
      if (name && seenResources.has(key))
        problems.push(`${name} appears twice in this file.`);
      seenResources.add(key);
      details =
        [
          type ? RESOURCE_TYPE_WORDS[type] : null,
          Number.isInteger(quantity) && quantity > 1 ? `× ${quantity}` : null,
          typeof cost === 'number' ? context.format(cost) : null,
          neededBy
            ? `needed by ${DAY.format(new Date(`${neededBy}T00:00:00Z`))}`
            : null,
          workstream ? workstream.name : null,
        ]
          .filter(Boolean)
          .join(' · ') || null;
      if (problems.length === 0) {
        if (resources.has(key)) {
          status = 'EXISTS';
          existing.resources++;
        } else {
          operations.resources.push({
            name,
            type: type!,
            quantity,
            estimatedCost: (cost as number | null) ?? null,
            neededBy: neededBy ?? null,
            justification: notes,
            workstreamId: workstream?.id ?? null,
            budgetLine,
          });
          create.resources++;
        }
      }
    }

    if (problems.length > 0) {
      status = 'ERROR';
      errors++;
    }
    out.push({ row, kind, name, details, status, problems });
  }

  return { preview: { rows: out, create, existing, errors }, operations };
}
