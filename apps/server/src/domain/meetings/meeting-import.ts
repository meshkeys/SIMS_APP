/**
 * Bulk upload of meetings and their action items from one sheet (ADR-049).
 * A row names a meeting and, often, an action item from it; the meeting's
 * details go on its first row. Pure, like the other imports.
 */
import type {
  MeetingImportCounts,
  MeetingImportPreview,
  MeetingImportRow,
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

export const MEETING_IMPORT_COLUMNS = [
  'Meeting title',
  'Date',
  'Start time',
  'End time',
  'Location or link',
  'Chair email',
  'Attendee emails (separate with commas)',
  'Project code (optional)',
  'Action item',
  'Action given to (email)',
  'Action due date',
  'Notes (the agenda on a meeting row, or the action’s notes)',
] as const;

export interface MeetingImportContext {
  /** Meetings the uploader runs: rows for them may add action items. */
  meetings: { id: string; title: string; meetingDate: string }[];
  actions: { meetingId: string; title: string }[];
  /** Projects the uploader can see, by code. */
  projects: { id: string; code: string; name: string }[];
  /** Active members and open invitations, by lower-case email. */
  people: Map<string, ImportPerson>;
  /** Chairs a meeting when the sheet names no one. */
  uploader: { id: string; name: string };
}

export interface MeetingImportOperations {
  meetings: {
    key: string;
    title: string;
    meetingDate: string;
    startTime: string | null;
    endTime: string | null;
    location: string | null;
    agenda: string | null;
    chairId: string;
    projectId: string | null;
    attendeeIds: string[];
  }[];
  actions: {
    meeting: ImportRef;
    meetingTitle: string;
    title: string;
    assignee: ImportOwner;
    dueDate: string | null;
    notes: string | null;
  }[];
}

const norm = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const showDate = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * "09:30" from a time cell, a fraction of a day, "9:30", "9.30", "0930",
 * "2pm" or "2:15 pm". Null when empty; undefined when unreadable.
 */
export function cellTime(cell: Cell | undefined): string | null | undefined {
  if (cell === null || cell === undefined || cell === '') return null;
  if (cell instanceof Date)
    return `${pad(cell.getUTCHours())}:${pad(cell.getUTCMinutes())}`;
  if (typeof cell === 'number') {
    if (cell < 0 || cell >= 1) return undefined;
    const minutes = Math.round(cell * 24 * 60);
    if (minutes >= 24 * 60) return undefined;
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  }
  const text = cell.trim().toLowerCase().replace(/\s+/g, '');
  const match = /^(\d{1,2})(?:[:.h]?(\d{2}))?(am|pm)?$/.exec(text);
  if (!match) return undefined;
  let hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  const half = match[3];
  if (!half && !match[2]) return undefined; // "9" alone is ambiguous
  if (half) {
    if (hours < 1 || hours > 12) return undefined;
    if (half === 'pm' && hours !== 12) hours += 12;
    if (half === 'am' && hours === 12) hours = 0;
  }
  if (hours > 23 || minutes > 59) return undefined;
  return `${pad(hours)}:${pad(minutes)}`;
}

type PlannedMeeting = MeetingImportOperations['meetings'][number];

export function meetingImport(
  rows: SheetRow[],
  context: MeetingImportContext,
): { preview: MeetingImportPreview; operations: MeetingImportOperations } {
  const existingMeetings = new Map(
    context.meetings.map((m) => [`${norm(m.title)}|${m.meetingDate}`, m]),
  );
  const existingActions = new Set(
    context.actions.map((a) => `${a.meetingId}|${norm(a.title)}`),
  );
  const projects = new Map(context.projects.map((p) => [norm(p.code), p]));

  const planned = new Map<string, PlannedMeeting>();
  /** The last meeting in the file with a title, for rows that leave the date out. */
  const lastByTitle = new Map<string, { key: string; ref: ImportRef }>();
  const seenActions = new Set<string>();
  const operations: MeetingImportOperations = { meetings: [], actions: [] };
  const out: MeetingImportRow[] = [];
  const create: MeetingImportCounts = { meetings: 0, actions: 0 };
  const existing: MeetingImportCounts = { meetings: 0, actions: 0 };
  let errors = 0;

  const member = (email: string, what: string, problems: string[]) => {
    const person = context.people.get(email);
    if (!EMAIL.test(email))
      problems.push(`“${email}” is not an email address.`);
    else if (!person)
      problems.push(
        `No one with the email ${email} has joined. Invite them first.`,
      );
    else if (person.kind === 'INVITEE')
      problems.push(
        `${person.name} has not joined yet: ${what} must have joined SIMS.`,
      );
    else return person;
    return null;
  };

  for (const { row, cells } of rows) {
    const problems: string[] = [];
    const title = cellText(cells[0]).replace(/\s+/g, ' ');
    const date = cellDate(cells[1]);
    const start = cellTime(cells[2]);
    const end = cellTime(cells[3]);
    const location = cellText(cells[4]) || null;
    const chairEmail = cellText(cells[5]).toLowerCase();
    const attendeeEmails = cellText(cells[6])
      .toLowerCase()
      .split(/[,;\n]+/)
      .map((e) => e.trim())
      .filter(Boolean);
    const projectCode = cellText(cells[7]).replace(/\s+/g, '');
    const action = cellText(cells[8]).replace(/\s+/g, ' ');
    const assigneeEmail = cellText(cells[9]).toLowerCase();
    const due = cellDate(cells[10]);
    const notes = cellText(cells[11]) || null;

    if (!title) problems.push('Name the meeting.');
    else if (title.length < 2 || title.length > 160)
      problems.push('Keep the meeting title between 2 and 160 characters.');
    if (date === undefined)
      problems.push(
        `The date “${cellText(cells[1])}” is not a date. Use a date like 30/06/2027.`,
      );
    if (start === undefined)
      problems.push(
        `The start time “${cellText(cells[2])}” is not a time. Use a time like 09:30.`,
      );
    if (end === undefined)
      problems.push(
        `The end time “${cellText(cells[3])}” is not a time. Use a time like 10:30.`,
      );
    if (start && end && end <= start)
      problems.push('The meeting must end after it starts.');
    if (location && location.length > 200)
      problems.push('Keep the location under 200 characters.');

    let project: { id: string; code: string; name: string } | null = null;
    if (projectCode) {
      project = projects.get(norm(projectCode)) ?? null;
      if (!project)
        problems.push(
          `There is no project ${projectCode} that you can see. Use a code like PRJ-001, or leave it empty.`,
        );
    }

    // --- which meeting
    const titleKey = norm(title);
    const key = date ? `${titleKey}|${date}` : null;
    const current = key ? existingMeetings.get(key) : undefined;
    const earlier = key
      ? planned.get(key)
        ? { key, ref: { newKey: key } as ImportRef }
        : undefined
      : title
        ? lastByTitle.get(titleKey)
        : undefined;
    const meetingFields = Boolean(
      start ||
      end ||
      location ||
      chairEmail ||
      projectCode ||
      (!action && notes),
    );
    let meetingIsNew = false;
    let ref: ImportRef | null = null;

    if (title && date === null && !earlier)
      problems.push(
        `Give the date on the first row of ${title}; later rows of the same meeting may leave it empty.`,
      );

    let chair: ImportPerson | null = null;
    if (chairEmail) chair = member(chairEmail, 'the chair', problems);
    const attendees: ImportPerson[] = [];
    for (const email of attendeeEmails) {
      const person = member(email, 'attendees', problems);
      if (person && !attendees.some((a) => a.id === person.id))
        attendees.push(person);
    }

    if (current) {
      ref = { existingId: current.id };
      if (meetingFields || attendees.length)
        problems.push(
          `${title} on ${showDate(date!)} is already in SIMS. Change its details on its page; rows for it here may only add action items.`,
        );
    } else if (earlier) {
      ref = earlier.ref;
      const plan =
        'newKey' in earlier.ref ? planned.get(earlier.ref.newKey) : undefined;
      if (meetingFields)
        problems.push(
          `Put ${title}’s time, place, chair, project and agenda on its first row only.`,
        );
      if (plan)
        for (const a of attendees)
          if (!plan.attendeeIds.includes(a.id)) plan.attendeeIds.push(a.id);
    } else if (title && date) {
      meetingIsNew = true;
      ref = { newKey: key! };
    }

    // --- the action item
    let assignee: ImportOwner = { memberId: null, invitationId: null };
    let assigneeName: string | null = null;
    let actionIsNew = false;
    let actionExists = false;
    if (action) {
      if (action.length < 2 || action.length > 200)
        problems.push('Keep the action item between 2 and 200 characters.');
      if (due === undefined)
        problems.push(
          `The due date “${cellText(cells[10])}” is not a date. Use a date like 30/06/2027.`,
        );
      if (notes && notes.length > 2000)
        problems.push('Keep the notes under 2,000 characters.');
      if (assigneeEmail) {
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
            person.kind === 'INVITEE'
              ? `${person.name} (invited)`
              : person.name;
        }
      }
      const fileKey = `${ref ? JSON.stringify(ref) : titleKey}|${norm(action)}`;
      if (seenActions.has(fileKey))
        problems.push(`${action} appears twice for ${title} in this file.`);
      seenActions.add(fileKey);
      if (current && existingActions.has(`${current.id}|${norm(action)}`))
        actionExists = true;
      else actionIsNew = true;
    } else if (assigneeEmail || due) {
      problems.push('Name the action item, or leave the action columns empty.');
    }

    const ok = problems.length === 0 && ref !== null;
    if (ok && meetingIsNew) {
      const meeting: PlannedMeeting = {
        key: key!,
        title,
        meetingDate: date!,
        startTime: start ?? null,
        endTime: end ?? null,
        location,
        agenda: action ? null : notes,
        chairId: chair?.id ?? context.uploader.id,
        projectId: project?.id ?? null,
        attendeeIds: attendees.map((a) => a.id),
      };
      planned.set(key!, meeting);
      lastByTitle.set(titleKey, { key: key!, ref: { newKey: key! } });
      operations.meetings.push(meeting);
      create.meetings++;
    } else if (ok && current) {
      lastByTitle.set(titleKey, { key: key!, ref: { existingId: current.id } });
      if (!action) existing.meetings++;
    }
    if (ok && action && actionIsNew) {
      operations.actions.push({
        meeting: ref!,
        meetingTitle: title,
        title: action,
        assignee,
        dueDate: due ?? null,
        notes,
      });
      create.actions++;
    } else if (ok && action && actionExists) {
      existing.actions++;
    }
    if (!ok) errors++;

    const details = [
      date ? showDate(date) : null,
      start ? (end ? `${start}–${end}` : start) : null,
      meetingIsNew
        ? `chaired by ${chair?.name ?? context.uploader.name}`
        : null,
      meetingIsNew && project ? `about ${project.code}` : null,
      attendees.length ? `${attendees.length} attending` : null,
      action && assigneeName ? `action for ${assigneeName}` : null,
      action && due ? `due ${showDate(due)}` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    out.push({
      row,
      meeting: title,
      action: action || null,
      details: details || null,
      status: !ok
        ? 'ERROR'
        : (action ? actionIsNew : meetingIsNew)
          ? 'CREATE'
          : 'EXISTS',
      problems,
    });
  }

  return { preview: { rows: out, create, existing, errors }, operations };
}
