/**
 * Bulk upload of a project's plan from one sheet (ADR-046): each row names a
 * workstream (a department or team) and, usually, a task in it. Says row by
 * row what would be added, what is already there, and what is wrong.
 *
 * Pure: the service reads the workbook and the project, and applies the
 * operations this returns in one transaction.
 */
import type {
  ProjectImportCounts,
  ProjectImportPreview,
  ProjectImportRow,
} from '@sims/contracts';
import {
  type Cell,
  cellDate,
  cellText,
  type ImportOwner,
  type ImportPerson,
  type ImportRef,
  type SheetRow,
} from '../strategy/plan-import.js';

/** The sheet's columns, in order. */
export const PROJECT_IMPORT_COLUMNS = [
  'Workstream (department or team)',
  'Workstream lead email',
  'Task',
  'Assignee email',
  'Start date',
  'Due date',
  'Key milestone (yes/no)',
  'Notes',
] as const;

export interface ProjectImportContext {
  workstreams: {
    id: string;
    name: string;
    leadId: string | null;
    leadName: string | null;
  }[];
  tasks: { workstreamId: string; title: string }[];
  departments: { id: string; name: string }[];
  /** Active members and open invitations, by lower-case email. */
  people: Map<string, ImportPerson>;
}

export interface ProjectImportOperations {
  workstreams: {
    key: string;
    name: string;
    departmentId: string | null;
    leadId: string | null;
  }[];
  tasks: {
    workstream: ImportRef;
    title: string;
    notes: string | null;
    assignee: ImportOwner;
    startDate: string | null;
    dueDate: string | null;
    isMilestone: boolean;
  }[];
}

const norm = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const YES = new Set(['yes', 'y', 'true', '1', 'x']);
const NO = new Set(['no', 'n', 'false', '0']);

const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const showDate = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));

/** "yes", "no" or empty; undefined when it is something else. */
function cellYesNo(cell: Cell | undefined): boolean | undefined {
  const text = norm(cellText(cell));
  if (text === '' || NO.has(text)) return false;
  if (YES.has(text)) return true;
  return undefined;
}

export function projectImport(
  rows: SheetRow[],
  context: ProjectImportContext,
): { preview: ProjectImportPreview; operations: ProjectImportOperations } {
  const existingStreams = new Map(
    context.workstreams.map((w) => [norm(w.name), w]),
  );
  const departments = new Map(
    context.departments.map((d) => [norm(d.name), d]),
  );
  const existingTasks = new Set(
    context.tasks.map((t) => `${t.workstreamId}|${norm(t.title)}`),
  );

  // New workstreams, by normalised name: the first row that names one makes it.
  const newStreams = new Map<
    string,
    ProjectImportOperations['workstreams'][number]
  >();
  const seenTasks = new Set<string>();
  const operations: ProjectImportOperations = { workstreams: [], tasks: [] };
  const out: ProjectImportRow[] = [];
  const create: ProjectImportCounts = { workstreams: 0, tasks: 0 };
  const existing: ProjectImportCounts = { workstreams: 0, tasks: 0 };
  let errors = 0;

  for (const { row, cells } of rows) {
    const problems: string[] = [];
    const [wsCell, leadCell, taskCell, assigneeCell, startCell, dueCell] =
      cells;
    const workstream = cellText(wsCell).replace(/\s+/g, ' ');
    const leadEmail = cellText(leadCell).toLowerCase();
    const task = cellText(taskCell).replace(/\s+/g, ' ');
    const assigneeEmail = cellText(assigneeCell).toLowerCase();
    const notes = cellText(cells[7]) || null;

    // --- the workstream
    if (!workstream)
      problems.push('Name the workstream (a department or team).');
    else if (workstream.length < 2 || workstream.length > 120)
      problems.push('Keep the workstream name between 2 and 120 characters.');

    let leadId: string | null = null;
    let leadName: string | null = null;
    if (leadEmail) {
      const person = context.people.get(leadEmail);
      if (!EMAIL.test(leadEmail))
        problems.push(`“${leadEmail}” is not an email address.`);
      else if (!person)
        problems.push(
          `No one with the email ${leadEmail} has joined. Invite them first.`,
        );
      else if (person.kind === 'INVITEE')
        problems.push(
          `${person.name} has not joined yet: a workstream lead must have joined.`,
        );
      else {
        leadId = person.id;
        leadName = person.name;
      }
    }

    const key = norm(workstream);
    const current = workstream ? existingStreams.get(key) : undefined;
    const planned = workstream ? newStreams.get(key) : undefined;
    let ref: ImportRef | null = null;
    let streamIsNew = false;
    if (workstream && problems.length === 0) {
      if (current) {
        ref = { existingId: current.id };
        if (leadId && current.leadId !== leadId)
          problems.push(
            current.leadName
              ? `${current.name} is led by ${current.leadName}. Change its lead on the project page.`
              : `${current.name} has no lead yet. Choose one on the project page.`,
          );
      } else if (planned) {
        ref = { newKey: planned.key };
        if (leadId && planned.leadId && planned.leadId !== leadId)
          problems.push(
            `An earlier row gives ${workstream} another lead. Use one lead per workstream.`,
          );
        if (leadId && !planned.leadId) planned.leadId = leadId;
      } else {
        streamIsNew = true;
        ref = { newKey: key };
      }
    }

    // --- the task
    const start = cellDate(startCell);
    const due = cellDate(dueCell);
    const milestone = cellYesNo(cells[6]);
    let taskIsNew = false;
    let taskExists = false;
    if (task) {
      if (task.length < 2 || task.length > 200)
        problems.push('Keep the task between 2 and 200 characters.');
      if (start === undefined)
        problems.push(
          `The start date “${cellText(startCell)}” is not a date. Use a date like 30/06/2027.`,
        );
      if (due === undefined)
        problems.push(
          `The due date “${cellText(dueCell)}” is not a date. Use a date like 30/06/2027.`,
        );
      if (start && due && due < start)
        problems.push('The due date is before the start date.');
      if (milestone === undefined)
        problems.push(
          'Write yes or no under Key milestone, or leave it empty.',
        );
      if (notes && notes.length > 2000)
        problems.push('Keep the notes under 2,000 characters.');
      const fileKey = `${key}|${norm(task)}`;
      if (seenTasks.has(fileKey))
        problems.push(
          `${task} appears twice under ${workstream} in this file.`,
        );
      seenTasks.add(fileKey);
      if (current && existingTasks.has(`${current.id}|${norm(task)}`))
        taskExists = true;
      else taskIsNew = true;
    } else if (assigneeEmail || start || due || notes) {
      problems.push('Name the task, or leave the task columns empty.');
    }

    let assignee: ImportOwner = { memberId: null, invitationId: null };
    let assigneeName: string | null = null;
    if (task && assigneeEmail) {
      const person = context.people.get(assigneeEmail);
      if (!EMAIL.test(assigneeEmail))
        problems.push(`“${assigneeEmail}” is not an email address.`);
      else if (!person)
        problems.push(
          `No one with the email ${assigneeEmail} has joined or been invited. Invite them first.`,
        );
      else {
        assignee =
          person.kind === 'MEMBER'
            ? { memberId: person.id, invitationId: null }
            : { memberId: null, invitationId: person.id };
        assigneeName =
          person.kind === 'INVITEE' ? `${person.name} (invited)` : person.name;
      }
    }

    const details = [
      start ? `Starts ${showDate(start)}` : null,
      due ? `Due ${showDate(due)}` : null,
      milestone ? 'key milestone' : null,
    ]
      .filter(Boolean)
      .join(' · ');

    const ok = problems.length === 0 && ref !== null;
    if (ok && streamIsNew) {
      const department = departments.get(key);
      const stream = {
        key,
        name: department?.name ?? workstream,
        departmentId: department?.id ?? null,
        leadId,
      };
      newStreams.set(key, stream);
      operations.workstreams.push(stream);
      create.workstreams++;
    } else if (ok && !task && current) {
      existing.workstreams++;
    }
    if (ok && task && taskIsNew) {
      operations.tasks.push({
        workstream: ref!,
        title: task,
        notes,
        assignee,
        startDate: start ?? null,
        dueDate: due ?? null,
        isMilestone: milestone ?? false,
      });
      create.tasks++;
    } else if (ok && task && taskExists) {
      existing.tasks++;
    }
    if (!ok) errors++;

    out.push({
      row,
      workstream,
      task: task || null,
      lead: leadName,
      assignee: assigneeName,
      details: details || null,
      status: !ok
        ? 'ERROR'
        : (task ? taskIsNew : streamIsNew)
          ? 'CREATE'
          : 'EXISTS',
      problems,
    });
  }

  return {
    preview: { rows: out, create, existing, errors },
    operations,
  };
}
