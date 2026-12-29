import type { AlertSubject } from '@sims/contracts';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import {
  TenantContext,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';

/**
 * Alerts (slice 49b, ADR-054): a change someone makes to a task, project
 * task, action item or initiative is told to everyone on it (its holder and
 * those running it), except whoever made the change. Written in the same
 * transaction as the change, so an undone change raises nothing. Emails
 * follow from the rows, on each person's own choice.
 */

const STATUS_WORDS: Record<string, string> = {
  TODO: 'To do',
  IN_PROGRESS: 'In progress',
  BLOCKED: 'Blocked',
  DONE: 'Done',
};

const INITIATIVE_STATUS_WORDS: Record<string, string> = {
  DRAFT: 'Draft',
  PROPOSED: 'Proposed',
  APPROVED: 'Ready to start',
  ACTIVE: 'Active',
  ON_HOLD: 'On hold',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
};

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** "30 Oct 2026" from "2026-10-30". */
export function dayWords(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return `${day} ${MONTHS[month! - 1]} ${year}`;
}

const clip = (text: string, max = 160) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/** The words after the actor's name, for the changes alerts name. */
export const changeWords = {
  added: () => 'added it',
  removed: () => 'removed it',
  status: (status: string) => `marked it ${STATUS_WORDS[status] ?? status}`,
  initiativeStatus: (status: string) =>
    `moved it to ${INITIATIVE_STATUS_WORDS[status] ?? status}`,
  dueDate: (date: string | null, reason?: string | null) =>
    date
      ? `moved the due date to ${dayWords(date)}${reason ? ` (${clip(reason, 120)})` : ''}`
      : 'took the due date off',
  holder: () => 'changed who holds it',
  details: () => 'changed its details',
  response: (text: string | null) =>
    text ? `wrote a response: “${clip(text)}”` : 'cleared the response',
  override: (health: string, reason: string) =>
    `set its health to ${health[0]}${health.slice(1).toLowerCase()} (${clip(reason, 120)})`,
  overrideRemoved: () => 'removed the health override',
};

interface AlertTarget {
  subject: AlertSubject;
  subjectId: string;
  title: string;
  context: string | null;
  link: string;
  /** Everyone on the item; nulls and the actor are dropped. */
  people: (string | null | undefined)[];
}

async function write(
  tx: TenantTransactionClient,
  target: AlertTarget,
  change: string,
): Promise<number> {
  const context = TenantContext.require();
  const actor = context.membershipId ?? null;
  const wanted = [
    ...new Set(target.people.filter((id): id is string => !!id)),
  ].filter((id) => id !== actor);
  if (wanted.length === 0) return 0;
  // Only people still active in the organisation.
  const active = await tx.membership.findMany({
    where: { id: { in: wanted }, status: 'ACTIVE' },
    select: { id: true },
  });
  if (active.length === 0) return 0;
  await tx.alert.createMany({
    data: active.map(({ id }) => ({
      id: uuidv7(),
      organisationId: context.organisationId,
      membershipId: id,
      actorId: actor,
      subject: target.subject,
      subjectId: target.subjectId,
      title: target.title,
      context: target.context,
      change,
      link: target.link,
    })),
  });
  return active.length;
}

/**
 * A plan task changed: its holder and the initiative's owner and sponsor
 * hear. Call before a removal, while the task is still there. `also` adds
 * people (a holder the task was just taken from).
 */
export async function alertTask(
  tx: TenantTransactionClient,
  taskId: string,
  change: string,
  also: (string | null | undefined)[] = [],
): Promise<number> {
  const task = await tx.task.findUnique({
    where: { id: taskId },
    select: {
      title: true,
      assigneeId: true,
      milestone: {
        select: {
          initiative: {
            select: {
              id: true,
              code: true,
              title: true,
              ownerId: true,
              sponsorId: true,
            },
          },
        },
      },
    },
  });
  if (!task) return 0;
  const initiative = task.milestone.initiative;
  return write(
    tx,
    {
      subject: 'TASK',
      subjectId: taskId,
      title: task.title,
      context: `${initiative.code} · ${initiative.title}`,
      link: `/initiatives/${initiative.id}?tab=milestones`,
      people: [
        task.assigneeId,
        initiative.ownerId,
        initiative.sponsorId,
        ...also,
      ],
    },
    change,
  );
}

/**
 * An initiative changed: its owner, sponsor and benefits owner, and whoever
 * holds its open tasks, hear.
 */
export async function alertInitiative(
  tx: TenantTransactionClient,
  initiativeId: string,
  change: string,
  also: (string | null | undefined)[] = [],
): Promise<number> {
  const initiative = await tx.initiative.findUnique({
    where: { id: initiativeId },
    select: {
      code: true,
      title: true,
      ownerId: true,
      sponsorId: true,
      benefitsOwnerId: true,
      milestones: {
        select: {
          tasks: {
            where: { status: { not: 'DONE' } },
            select: { assigneeId: true },
          },
        },
      },
    },
  });
  if (!initiative) return 0;
  return write(
    tx,
    {
      subject: 'INITIATIVE',
      subjectId: initiativeId,
      title: initiative.title,
      context: initiative.code,
      link: `/initiatives/${initiativeId}`,
      people: [
        initiative.ownerId,
        initiative.sponsorId,
        initiative.benefitsOwnerId,
        ...initiative.milestones.flatMap((m) =>
          m.tasks.map((t) => t.assigneeId),
        ),
        ...also,
      ],
    },
    change,
  );
}

/**
 * An initiative's assumption broke or holds again (slice 51b): its owner and
 * sponsor hear, pointed at the Assumptions tab.
 */
export async function alertAssumption(
  tx: TenantTransactionClient,
  initiativeId: string,
  change: string,
): Promise<number> {
  const initiative = await tx.initiative.findUnique({
    where: { id: initiativeId },
    select: { code: true, title: true, ownerId: true, sponsorId: true },
  });
  if (!initiative) return 0;
  return write(
    tx,
    {
      subject: 'INITIATIVE',
      subjectId: initiativeId,
      title: initiative.title,
      context: initiative.code,
      link: `/initiatives/${initiativeId}?tab=assumptions`,
      people: [initiative.ownerId, initiative.sponsorId],
    },
    change,
  );
}

/**
 * Early warning of slipping work (slice 51e): the owner and sponsor hear,
 * with a link to the initiative.
 */
export async function alertEarlyWarning(
  tx: TenantTransactionClient,
  initiativeId: string,
  change: string,
): Promise<number> {
  const initiative = await tx.initiative.findUnique({
    where: { id: initiativeId },
    select: { code: true, title: true, ownerId: true, sponsorId: true },
  });
  if (!initiative) return 0;
  return write(
    tx,
    {
      subject: 'INITIATIVE',
      subjectId: initiativeId,
      title: initiative.title,
      context: initiative.code,
      link: `/initiatives/${initiativeId}`,
      people: [initiative.ownerId, initiative.sponsorId],
    },
    change,
  );
}

/**
 * A project task changed: its holder, its part's lead and the project's
 * owner and sponsor hear.
 */
export async function alertProjectTask(
  tx: TenantTransactionClient,
  taskId: string,
  change: string,
  also: (string | null | undefined)[] = [],
): Promise<number> {
  const task = await tx.projectTask.findUnique({
    where: { id: taskId },
    select: {
      title: true,
      assigneeId: true,
      workstream: { select: { name: true, leadId: true } },
      project: {
        select: {
          id: true,
          code: true,
          name: true,
          ownerId: true,
          sponsorId: true,
        },
      },
    },
  });
  if (!task) return 0;
  return write(
    tx,
    {
      subject: 'PROJECT_TASK',
      subjectId: taskId,
      title: task.title,
      context: `${task.project.code} · ${task.project.name} · ${task.workstream.name}`,
      link: `/projects/${task.project.id}`,
      people: [
        task.assigneeId,
        task.workstream.leadId,
        task.project.ownerId,
        task.project.sponsorId,
        ...also,
      ],
    },
    change,
  );
}

/**
 * A project's resource request (ADR-079): whoever decides it hears when it
 * is sent or comes to them; whoever asked and the project's owner hear the
 * decision. The caller names who.
 */
export async function alertResource(
  tx: TenantTransactionClient,
  resourceId: string,
  change: string,
  people: (string | null | undefined)[],
): Promise<number> {
  const resource = await tx.projectResource.findUnique({
    where: { id: resourceId },
    select: {
      name: true,
      project: { select: { id: true, code: true, name: true } },
    },
  });
  if (!resource) return 0;
  return write(
    tx,
    {
      subject: 'PROJECT_RESOURCE',
      subjectId: resourceId,
      title: resource.name,
      context: `${resource.project.code} · ${resource.project.name} · Budget and resources`,
      link: `/projects/${resource.project.id}`,
      people,
    },
    change,
  );
}

/**
 * A meeting's action item changed: its holder, the chair and whoever
 * scheduled the meeting hear.
 */
export async function alertMeetingAction(
  tx: TenantTransactionClient,
  actionId: string,
  change: string,
  also: (string | null | undefined)[] = [],
): Promise<number> {
  const action = await tx.meetingAction.findUnique({
    where: { id: actionId },
    select: {
      title: true,
      assigneeId: true,
      meeting: {
        select: { id: true, title: true, chairId: true, createdById: true },
      },
    },
  });
  if (!action) return 0;
  return write(
    tx,
    {
      subject: 'MEETING_ACTION',
      subjectId: actionId,
      title: action.title,
      context: `From ${action.meeting.title}`,
      link: `/meetings/${action.meeting.id}`,
      people: [
        action.assigneeId,
        action.meeting.chairId,
        action.meeting.createdById,
        ...also,
      ],
    },
    change,
  );
}

/**
 * What an update did, in words ("marked it Done, moved the due date to 30
 * Oct 2026"), or null when nothing actually changed.
 */
export function describeUpdate(
  before: {
    status: string;
    dueDate: Date | null;
    assigneeId: string | null;
    assigneeInvitationId: string | null;
  },
  input: Record<string, unknown> & {
    status?: string;
    dueDate?: string | null;
    dueDateReason?: string | null;
    assigneeId?: string | null;
    assigneeInvitationId?: string | null;
  },
): string | null {
  const parts: string[] = [];
  if (input.status !== undefined && input.status !== before.status)
    parts.push(changeWords.status(input.status));
  const was = before.dueDate?.toISOString().slice(0, 10) ?? null;
  if (input.dueDate !== undefined && input.dueDate !== was)
    parts.push(changeWords.dueDate(input.dueDate, input.dueDateReason));
  if (
    (input.assigneeId !== undefined &&
      input.assigneeId !== before.assigneeId) ||
    (input.assigneeInvitationId !== undefined &&
      input.assigneeInvitationId !== before.assigneeInvitationId)
  )
    parts.push(changeWords.holder());
  const handled = new Set([
    'status',
    'dueDate',
    'dueDateReason',
    'assigneeId',
    'assigneeInvitationId',
    'completedAt',
  ]);
  if (
    Object.entries(input).some(([key, value]) => {
      if (handled.has(key) || value === undefined) return false;
      const old = (before as Record<string, unknown>)[key];
      const oldValue =
        old instanceof Date ? old.toISOString().slice(0, 10) : old;
      return value !== (oldValue ?? null);
    })
  )
    parts.push(changeWords.details());
  return parts.length ? parts.join(', ') : null;
}
