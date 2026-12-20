/**
 * Bulk set-up from a spreadsheet (ADR-041): reads the template's rows,
 * matches each one to what the plan already holds, and says, row by row,
 * what would be added, what is already there, and what is wrong.
 *
 * Pure: the service reads the workbook and the plan, and applies the
 * operations this returns in one transaction.
 */
import type {
  ImportRow,
  ImportSheet,
  PlanImportPreview,
} from '@sims/contracts';

/** A cell, already reduced to text, a number or a date. */
export type Cell = string | number | Date | null;
export interface SheetRow {
  /** The row number as Excel shows it (data starts at 2). */
  row: number;
  cells: Cell[];
}
export type ImportInput = Record<ImportSheet, SheetRow[]>;

export interface ImportPerson {
  kind: 'MEMBER' | 'INVITEE';
  /** Membership id, or invitation id for someone invited, not joined yet. */
  id: string;
  name: string;
}

export interface ImportContext {
  /** False when the plan has a single level (nowhere to put objectives). */
  hasObjectiveLevel: boolean;
  pillars: { id: string; code: string; title: string }[];
  objectives: { id: string; code: string; title: string; parentId: string }[];
  initiatives: { id: string; code: string; title: string }[];
  tasks: { initiativeId: string; title: string }[];
  /** Active members and open invitations, by lower-case email. */
  people: Map<string, ImportPerson>;
}

/** Something in the plan already, or a row of this file to be added first. */
export type ImportRef = { existingId: string } | { newKey: string };
export interface ImportOwner {
  memberId: string | null;
  invitationId: string | null;
}

export interface ImportOperations {
  pillars: { key: string; title: string; description: string | null }[];
  objectives: {
    key: string;
    pillar: ImportRef;
    title: string;
    description: string | null;
    ownerId: string | null;
  }[];
  initiatives: {
    key: string;
    objective: ImportRef;
    title: string;
    owner: ImportOwner;
    start: string | null;
    end: string | null;
    budget: number | null;
  }[];
  tasks: {
    initiative: ImportRef;
    title: string;
    owner: ImportOwner;
    dueDate: string | null;
  }[];
}

const norm = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const keyOf = (ref: ImportRef) =>
  'existingId' in ref ? `id:${ref.existingId}` : `new:${ref.newKey}`;

/** Text of a cell; numbers and dates as written. */
export function cellText(cell: Cell | undefined): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell).trim();
}

/**
 * A calendar date from a date cell, an Excel serial number, "2027-06-30" or
 * day-first "30/06/2027". Null when empty; undefined when unreadable.
 */
export function cellDate(cell: Cell | undefined): string | null | undefined {
  if (cell === null || cell === undefined || cell === '') return null;
  let date: Date | undefined;
  if (cell instanceof Date) date = cell;
  else if (typeof cell === 'number' && cell > 0 && cell < 2_958_466)
    date = new Date(Date.UTC(1899, 11, 30) + Math.round(cell) * 86_400_000);
  else if (typeof cell === 'string') {
    const text = cell.trim();
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
    const dayFirst = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
    const [y, m, d] = iso
      ? [iso[1], iso[2], iso[3]]
      : dayFirst
        ? [dayFirst[3], dayFirst[2], dayFirst[1]]
        : [];
    if (y) {
      date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
      // Rejects 31/02/2027 and the like, which Date would roll over.
      if (date.getUTCDate() !== Number(d)) return undefined;
    }
  }
  if (!date || Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().slice(0, 10);
}

/** An amount from a number or text such as "₦50,000,000". */
export function cellMoney(cell: Cell | undefined): number | null | undefined {
  if (cell === null || cell === undefined || cell === '') return null;
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : undefined;
  if (cell instanceof Date) return undefined;
  const text = cell.replace(/[\s,₦$€£]/g, '').replace(/^NGN/i, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return undefined;
  return Number(text);
}

const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const showDate = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));

interface Entry {
  ref: ImportRef;
  /** Set for rows of this file: where to point people when it fails. */
  at?: { sheet: ImportSheet; row: number };
  failed: boolean;
}

/** Things that can be named in a parent column, by title and by code. */
class Names {
  private readonly entries = new Map<string, Entry[]>();
  add(names: string[], entry: Entry) {
    for (const name of names.filter(Boolean).map(norm)) {
      const list = this.entries.get(name) ?? [];
      if (!list.includes(entry)) list.push(entry);
      this.entries.set(name, list);
    }
  }
  find(name: string): Entry[] {
    return this.entries.get(norm(name)) ?? [];
  }
}

/** Plain-language reasons a parent name does not lead anywhere. */
function resolveParent(
  names: Names,
  written: string,
  what: { one: string; sheet: ImportSheet },
  problems: string[],
): Entry | null {
  if (!written) {
    problems.push(`Say which ${what.one} it belongs to.`);
    return null;
  }
  const found = names.find(written);
  if (found.length === 0) {
    problems.push(
      `No ${what.one} called “${written}”: check the spelling, or add it on the ${what.sheet} sheet.`,
    );
    return null;
  }
  if (found.length > 1) {
    problems.push(
      `More than one ${what.one} is called “${written}”: use its code instead.`,
    );
    return null;
  }
  const entry = found[0]!;
  if (entry.failed && entry.at) {
    problems.push(
      `Its ${what.one} on ${entry.at.sheet} row ${entry.at.row} has a problem: fix that first.`,
    );
    return null;
  }
  return entry;
}

function resolveOwner(
  context: ImportContext,
  written: string,
  problems: string[],
  options: { allowInvitee: boolean },
): { owner: ImportOwner; label: string | null } {
  const none = { owner: { memberId: null, invitationId: null }, label: null };
  if (!written) return none;
  if (!EMAIL.test(written)) {
    problems.push(`“${written}” is not an email address.`);
    return none;
  }
  const person = context.people.get(written.toLowerCase());
  if (!person) {
    problems.push(
      `Nobody with the email ${written} has joined or been invited: invite them first, then upload again.`,
    );
    return none;
  }
  if (person.kind === 'INVITEE' && !options.allowInvitee) {
    problems.push(
      `${person.name} has not joined yet: an objective's owner must have joined. Leave it empty for now.`,
    );
    return none;
  }
  return person.kind === 'MEMBER'
    ? {
        owner: { memberId: person.id, invitationId: null },
        label: person.name,
      }
    : {
        owner: { memberId: null, invitationId: person.id },
        label: `${person.name} (invited)`,
      };
}

function checkTitle(title: string, min: number, problems: string[]) {
  if (!title) problems.push('The name is empty.');
  else if (title.length < min)
    problems.push(`The name needs at least ${min} characters.`);
  else if (title.length > 200)
    problems.push('The name is longer than 200 characters.');
}

/** Reads every row, returning the preview and, when clean, what to add. */
export function planImport(
  input: ImportInput,
  context: ImportContext,
): { preview: PlanImportPreview; operations: ImportOperations } {
  const operations: ImportOperations = {
    pillars: [],
    objectives: [],
    initiatives: [],
    tasks: [],
  };
  const rows: Record<ImportSheet, ImportRow[]> = {
    Pillars: [],
    Objectives: [],
    Initiatives: [],
    Tasks: [],
  };
  const finish = (
    sheet: ImportSheet,
    row: Omit<ImportRow, 'status'>,
    exists: boolean,
  ): ImportRow['status'] => {
    const status = row.problems.length ? 'ERROR' : exists ? 'EXISTS' : 'CREATE';
    rows[sheet].push({ ...row, status });
    return status;
  };

  // ------------------------------------------------------------- pillars
  const pillars = new Names();
  const pillarByTitle = new Map<string, Entry>();
  for (const p of context.pillars) {
    const entry: Entry = { ref: { existingId: p.id }, failed: false };
    pillars.add([p.title, p.code], entry);
    pillarByTitle.set(norm(p.title), entry);
  }
  const seenPillars = new Map<string, number>();
  for (const { row, cells } of input.Pillars) {
    const title = cellText(cells[0]);
    const description = cellText(cells[1]) || null;
    const problems: string[] = [];
    checkTitle(title, 2, problems);
    const twin = seenPillars.get(norm(title));
    if (title && twin) problems.push(`Listed twice: also on row ${twin}.`);
    if (title) seenPillars.set(norm(title), twin ?? row);
    const existing = twin ? undefined : pillarByTitle.get(norm(title));
    const status = finish(
      'Pillars',
      { row, title, parent: null, owner: null, details: null, problems },
      Boolean(existing),
    );
    if (existing) continue;
    const key = `Pillars:${row}`;
    const entry: Entry = {
      ref: { newKey: key },
      at: { sheet: 'Pillars', row },
      failed: status === 'ERROR',
    };
    if (!twin) pillars.add([title], entry);
    if (status === 'CREATE')
      operations.pillars.push({ key, title, description });
  }

  // ---------------------------------------------------------- objectives
  const objectives = new Names();
  const existingObjective = new Map<string, Entry>();
  const pillarRefOf = new Map<string, string>(); // objective id → pillar key
  for (const o of context.objectives) {
    const entry: Entry = { ref: { existingId: o.id }, failed: false };
    objectives.add([o.title, o.code], entry);
    existingObjective.set(`id:${o.parentId}|${norm(o.title)}`, entry);
    pillarRefOf.set(o.id, `id:${o.parentId}`);
  }
  const seenObjectives = new Map<string, number>();
  for (const { row, cells } of input.Objectives) {
    const parent = cellText(cells[0]);
    const title = cellText(cells[1]);
    const description = cellText(cells[2]) || null;
    const ownerText = cellText(cells[3]);
    const problems: string[] = [];
    if (!context.hasObjectiveLevel)
      problems.push('This plan has no level below its pillars.');
    const pillar = resolveParent(
      pillars,
      parent,
      { one: 'pillar', sheet: 'Pillars' },
      problems,
    );
    checkTitle(title, 2, problems);
    const { owner, label } = resolveOwner(context, ownerText, problems, {
      allowInvitee: false,
    });
    const dedupe = `${pillar ? keyOf(pillar.ref) : '?'}|${norm(title)}`;
    const twin = seenObjectives.get(dedupe);
    if (pillar && title && twin)
      problems.push(`Listed twice under this pillar: also on row ${twin}.`);
    if (pillar && title) seenObjectives.set(dedupe, twin ?? row);
    const existing = pillar ? existingObjective.get(dedupe) : undefined;
    const status = finish(
      'Objectives',
      {
        row,
        title,
        parent: parent || null,
        owner: label,
        details: null,
        problems,
      },
      Boolean(existing) && problems.length === 0,
    );
    if (existing && status !== 'ERROR') continue;
    const key = `Objectives:${row}`;
    if (!twin && title)
      objectives.add([title], {
        ref: { newKey: key },
        at: { sheet: 'Objectives', row },
        failed: status === 'ERROR',
      });
    if (status === 'CREATE' && pillar)
      operations.objectives.push({
        key,
        pillar: pillar.ref,
        title,
        description,
        ownerId: owner.memberId,
      });
  }

  // --------------------------------------------------------- initiatives
  const initiatives = new Names();
  const existingInitiative = new Map<string, Entry>();
  for (const i of context.initiatives) {
    const entry: Entry = { ref: { existingId: i.id }, failed: false };
    initiatives.add([i.title, i.code], entry);
    existingInitiative.set(norm(i.title), entry);
  }
  const seenInitiatives = new Map<string, number>();
  for (const { row, cells } of input.Initiatives) {
    const parent = cellText(cells[0]);
    const title = cellText(cells[1]);
    const ownerText = cellText(cells[2]);
    const problems: string[] = [];
    const objective = resolveParent(
      objectives,
      parent,
      { one: 'objective', sheet: 'Objectives' },
      problems,
    );
    checkTitle(title, 3, problems);
    const { owner, label } = resolveOwner(context, ownerText, problems, {
      allowInvitee: true,
    });
    const start = cellDate(cells[3]);
    const end = cellDate(cells[4]);
    const budget = cellMoney(cells[5]);
    if (start === undefined)
      problems.push(`The start date “${cellText(cells[3])}” is not a date.`);
    if (end === undefined)
      problems.push(`The end date “${cellText(cells[4])}” is not a date.`);
    if (start && end && end < start)
      problems.push('The end date is before the start date.');
    if (budget === undefined || (budget !== null && budget < 0))
      problems.push(`The budget “${cellText(cells[5])}” is not an amount.`);
    const twin = seenInitiatives.get(norm(title));
    if (title && twin) problems.push(`Listed twice: also on row ${twin}.`);
    if (title) seenInitiatives.set(norm(title), twin ?? row);
    const existing = twin ? undefined : existingInitiative.get(norm(title));
    const details =
      [
        start || end
          ? `${start ? showDate(start) : '…'} – ${end ? showDate(end) : '…'}`
          : null,
        typeof budget === 'number' ? budget.toLocaleString('en-GB') : null,
      ]
        .filter(Boolean)
        .join(' · ') || null;
    const status = finish(
      'Initiatives',
      { row, title, parent: parent || null, owner: label, details, problems },
      Boolean(existing) && problems.length === 0,
    );
    if (existing && status !== 'ERROR') continue;
    const key = `Initiatives:${row}`;
    if (!twin && title)
      initiatives.add([title], {
        ref: { newKey: key },
        at: { sheet: 'Initiatives', row },
        failed: status === 'ERROR',
      });
    if (status === 'CREATE' && objective)
      operations.initiatives.push({
        key,
        objective: objective.ref,
        title,
        owner,
        start: start ?? null,
        end: end ?? null,
        budget: budget ?? null,
      });
  }

  // --------------------------------------------------------------- tasks
  const existingTasks = new Set(
    context.tasks.map((t) => `id:${t.initiativeId}|${norm(t.title)}`),
  );
  const seenTasks = new Map<string, number>();
  for (const { row, cells } of input.Tasks) {
    const parent = cellText(cells[0]);
    const title = cellText(cells[1]);
    const ownerText = cellText(cells[2]);
    const problems: string[] = [];
    const initiative = resolveParent(
      initiatives,
      parent,
      { one: 'initiative', sheet: 'Initiatives' },
      problems,
    );
    checkTitle(title, 2, problems);
    const { owner, label } = resolveOwner(context, ownerText, problems, {
      allowInvitee: true,
    });
    const due = cellDate(cells[3]);
    if (due === undefined)
      problems.push(`The due date “${cellText(cells[3])}” is not a date.`);
    const dedupe = `${initiative ? keyOf(initiative.ref) : '?'}|${norm(title)}`;
    const twin = seenTasks.get(dedupe);
    if (initiative && title && twin)
      problems.push(`Listed twice for this initiative: also on row ${twin}.`);
    if (initiative && title) seenTasks.set(dedupe, twin ?? row);
    const exists = initiative ? existingTasks.has(dedupe) : false;
    const status = finish(
      'Tasks',
      {
        row,
        title,
        parent: parent || null,
        owner: label,
        details: due ? `Due ${showDate(due)}` : null,
        problems,
      },
      exists && problems.length === 0,
    );
    if (status === 'CREATE' && initiative)
      operations.tasks.push({
        initiative: initiative.ref,
        title,
        owner,
        dueDate: due ?? null,
      });
  }

  const count = (status: ImportRow['status']) =>
    Object.fromEntries(
      (Object.keys(rows) as ImportSheet[]).map((sheet) => [
        sheet,
        rows[sheet].filter((r) => r.status === status).length,
      ]),
    ) as Record<ImportSheet, number>;
  const preview: PlanImportPreview = {
    sheets: (Object.keys(rows) as ImportSheet[]).map((name) => ({
      name,
      rows: rows[name],
    })),
    create: count('CREATE'),
    existing: count('EXISTS'),
    errors: Object.values(count('ERROR')).reduce((a, b) => a + b, 0),
  };
  return { preview, operations };
}
