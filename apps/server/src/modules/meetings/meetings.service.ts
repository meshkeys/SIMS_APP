import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { SetResponseInput } from '@sims/contracts';
import type {
  AddMeetingActionInput,
  CreateMeetingInput,
  MeetingDetail,
  MeetingList,
  MeetingQuery,
  MeetingRegister,
  MeetingSummary,
  SetAttendeesInput,
  UpdateMeetingActionInput,
  UpdateMeetingInput,
} from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate } from '../../common/data/numbers.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { checkUpload } from '../../domain/documents/upload-rules.js';
import {
  canChangeActionStatus,
  canRunMeeting,
  canSeeMeeting,
  isPartOfMeeting,
} from '../../domain/meetings/meeting-access.js';
import {
  canSeeProject,
  type ProjectViewer,
  seesAllProjects,
} from '../../domain/projects/project-access.js';
import {
  dueDateMove,
  firstDueDateOf,
  movedDate,
} from '../../domain/delivery/due-date-move.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  alertMeetingAction,
  changeWords,
  describeUpdate,
} from '../alerts/raise-alerts.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import {
  documentKey,
  OBJECT_STORAGE,
  ObjectNotFoundError,
  type ObjectStorage,
} from '../../infrastructure/storage/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthContext } from '../auth/index.js';
import { responseData } from '../delivery/response-data.js';
import { invalidField, toDate } from '../delivery/write-access.js';
import {
  canDeleteDocument,
  documentSelect,
  toDocumentViews,
} from '../documents/document-view.js';
import type {
  DocumentDownload,
  IncomingFile,
} from '../documents/documents.service.js';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import {
  assertActiveMembers,
  assertPendingInvitations,
  inviteeSelect,
  personSelect,
  toInviteeRef,
  toPersonRef,
  toLatestResponse,
} from '../people/person.js';

const MB = 1_048_576;
export const MEETING_ENTITY = 'Meeting';

/** The projects someone sees (ADR-046), as a query. */
export function projectsVisibleTo(
  viewer: ProjectViewer,
): Prisma.ProjectWhereInput {
  if (seesAllProjects(viewer)) return {};
  const me = viewer.membershipId;
  return {
    OR: [
      { ownerId: me },
      { sponsorId: me },
      { createdById: me },
      { workstreams: { some: { leadId: me } } },
      { tasks: { some: { assigneeId: me } } },
    ],
  };
}

/** The meetings someone is part of (ADR-049), as a query. */
export function meetingsOf(membershipId: string): Prisma.MeetingWhereInput {
  return {
    OR: [
      { chairId: membershipId },
      { createdById: membershipId },
      { attendees: { some: { membershipId } } },
      { actions: { some: { assigneeId: membershipId } } },
    ],
  };
}

const projectRef = { select: { id: true, code: true, name: true } } as const;

const meetingInclude = {
  project: projectRef,
  chair: personSelect,
  createdBy: personSelect,
  attendees: {
    orderBy: { createdAt: 'asc' },
    include: { membership: personSelect },
  },
  actions: {
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: {
      assignee: personSelect,
      assigneeInvitation: inviteeSelect,
      respondedBy: personSelect,
    },
  },
} satisfies Prisma.MeetingInclude;
type LoadedMeeting = Prisma.MeetingGetPayload<{
  include: typeof meetingInclude;
}>;

const summaryInclude = {
  project: projectRef,
  chair: personSelect,
  _count: { select: { attendees: true } },
  actions: { select: { status: true } },
} satisfies Prisma.MeetingInclude;

const meetingNotFound = () =>
  new NotFoundException({
    code: 'MEETING_NOT_FOUND',
    message: 'Meeting not found.',
  });
const actionNotFound = () =>
  new NotFoundException({
    code: 'MEETING_ACTION_NOT_FOUND',
    message: 'Action item not found.',
  });
const fileNotFound = () =>
  new NotFoundException({
    code: 'DOCUMENT_NOT_FOUND',
    message: 'File not found.',
  });
const notAllowed = (message: string) =>
  new ForbiddenException({ code: 'NOT_ALLOWED', message });
const onlyRunners = () =>
  notAllowed('Only the meeting’s chair and whoever scheduled it change it.');

const facts = (meeting: LoadedMeeting) => ({
  chairId: meeting.chairId,
  createdById: meeting.createdById,
  attendeeIds: meeting.attendees.map((a) => a.membershipId),
  assigneeIds: meeting.actions.flatMap((a) =>
    a.assigneeId ? [a.assigneeId] : [],
  ),
  confidential: meeting.confidential,
});

/** "Year-end party committee, 3 Feb 2027", for emails. */
export const meetingLabel = (title: string, date: Date) =>
  `${title}, ${new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)}`;

/**
 * Meetings (ADR-049): anyone in SIMS calls one, picks who attends, records
 * the minutes and gives out action items. Only its own people see it.
 */
@Injectable()
export class MeetingsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly workRequests: WorkRequestsService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // ------------------------------------------------------------------ read

  async list(caller: AuthContext, query: MeetingQuery): Promise<MeetingList> {
    return this.db.transaction(async (tx) => {
      const rows = await tx.meeting.findMany({
        where: {
          AND: [
            meetingsOf(caller.membershipId),
            query.projectId ? { projectId: query.projectId } : {},
          ],
        },
        include: summaryInclude,
        orderBy: [{ meetingDate: 'desc' }, { startTime: 'desc' }],
        take: 500,
      });
      const files = await this.filesFor(
        tx,
        rows.map((r) => r.id),
      );
      return {
        items: rows.map((row) =>
          summary(row, caller, {
            attendees: row._count.attendees,
            actions: row.actions,
            hasFile: files.has(row.id),
          }),
        ),
      };
    });
  }

  /**
   * Every meeting, for the Strategy Office (ADR-049): what was held, by whom,
   * and whether its actions are followed up. Confidential ones are listed
   * but open only to their own people.
   */
  async register(caller: AuthContext): Promise<MeetingRegister> {
    return this.db.transaction(async (tx) => {
      const today = toIsoDate(this.clock.now());
      const rows = await tx.meeting.findMany({
        include: {
          project: projectRef,
          chair: personSelect,
          createdBy: personSelect,
          attendees: { select: { membershipId: true } },
          actions: {
            select: { status: true, dueDate: true, assigneeId: true },
          },
        },
        orderBy: [{ meetingDate: 'desc' }, { startTime: 'desc' }],
        take: 1000,
      });
      const files = await this.filesFor(
        tx,
        rows.map((r) => r.id),
      );
      return {
        items: rows.map((row) => {
          const partOf = isPartOfMeeting(caller, {
            chairId: row.chairId,
            createdById: row.createdById,
            attendeeIds: row.attendees.map((a) => a.membershipId),
            assigneeIds: row.actions.flatMap((a) =>
              a.assigneeId ? [a.assigneeId] : [],
            ),
          });
          return {
            ...summary(row, caller, {
              attendees: row.attendees.length,
              actions: row.actions,
              hasFile: files.has(row.id),
            }),
            createdBy: toPersonRef(row.createdBy),
            overdueActions: row.actions.filter((a) => {
              const due = toIsoDate(a.dueDate);
              return a.status !== 'DONE' && due !== null && due < today;
            }).length,
            canOpen: partOf || !row.confidential,
          };
        }),
      };
    });
  }

  async detail(caller: AuthContext, id: string): Promise<MeetingDetail> {
    return this.db.transaction(async (tx) => {
      const meeting = await this.visibleMeeting(tx, caller, id);
      return this.toDetail(tx, caller, meeting);
    });
  }

  // ----------------------------------------------------------------- write

  async create(
    caller: AuthContext,
    input: CreateMeetingInput,
  ): Promise<MeetingDetail> {
    const id = uuidv7();
    await this.db.transaction(async (tx) => {
      const project = await this.projectFor(tx, caller, input.projectId);
      const chairId = input.chairId ?? caller.membershipId;
      const attendeeIds = [...new Set(input.attendeeIds)];
      await assertActiveMembers(tx, { chairId });
      await this.assertMembers(tx, attendeeIds);
      await tx.meeting.create({
        data: {
          id,
          organisationId: TenantContext.require().organisationId,
          projectId: project?.id ?? null,
          title: input.title,
          meetingDate: toDate(input.meetingDate)!,
          startTime: input.startTime,
          endTime: input.endTime,
          location: input.location,
          agenda: input.agenda,
          confidential: input.confidential,
          chairId,
          createdById: caller.membershipId,
          attendees: {
            create: attendeeIds.map((membershipId) => ({
              id: uuidv7(),
              membershipId,
            })),
          },
        },
      });
      await recordAudit(tx, {
        action: 'MEETING_SCHEDULED',
        entityType: MEETING_ENTITY,
        entityId: id,
        after: {
          title: input.title,
          meetingDate: input.meetingDate,
          project: project?.code ?? null,
          attendees: attendeeIds.length,
        },
      });
    });
    return this.detail(caller, id);
  }

  async update(
    caller: AuthContext,
    id: string,
    input: UpdateMeetingInput,
  ): Promise<MeetingDetail> {
    await this.db.transaction(async (tx) => {
      const meeting = await this.runnable(tx, caller, id);
      if (input.chairId)
        await assertActiveMembers(tx, { chairId: input.chairId });
      if (input.projectId && input.projectId !== meeting.projectId)
        await this.projectFor(tx, caller, input.projectId);
      const start =
        input.startTime !== undefined ? input.startTime : meeting.startTime;
      const end = input.endTime !== undefined ? input.endTime : meeting.endTime;
      if (start && end && end <= start)
        throw invalidField('endTime', 'The meeting must end after it starts');
      // Writing the minutes of a scheduled meeting records it as held.
      const status =
        input.status ??
        (input.minutes && meeting.status === 'SCHEDULED' ? 'HELD' : undefined);
      await tx.meeting.update({
        where: { id },
        data: {
          ...input,
          status,
          meetingDate: input.meetingDate
            ? toDate(input.meetingDate)!
            : undefined,
        },
      });
      await recordAudit(tx, {
        action:
          status && status !== meeting.status
            ? status === 'HELD'
              ? 'MEETING_HELD'
              : status === 'CANCELLED'
                ? 'MEETING_CANCELLED'
                : 'MEETING_RESCHEDULED'
            : input.minutes !== undefined
              ? 'MEETING_MINUTES_RECORDED'
              : 'MEETING_UPDATED',
        entityType: MEETING_ENTITY,
        entityId: id,
        before: { title: meeting.title, status: meeting.status },
        after: { ...input, status: status ?? meeting.status },
      });
    });
    return this.detail(caller, id);
  }

  async remove(caller: AuthContext, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const meeting = await this.runnable(tx, caller, id);
      await tx.document.updateMany({
        where: { entityType: MEETING_ENTITY, entityId: id, deletedAt: null },
        data: { deletedAt: this.clock.now() },
      });
      // Its attendees and action items go with it.
      await tx.meeting.delete({ where: { id } });
      await recordAudit(tx, {
        action: 'MEETING_DELETED',
        entityType: MEETING_ENTITY,
        entityId: id,
        before: {
          title: meeting.title,
          meetingDate: toIsoDate(meeting.meetingDate),
          actionItems: meeting.actions.length,
        },
      });
    });
  }

  async setAttendees(
    caller: AuthContext,
    id: string,
    input: SetAttendeesInput,
  ): Promise<MeetingDetail> {
    await this.db.transaction(async (tx) => {
      const meeting = await this.runnable(tx, caller, id);
      const byId = new Map(input.attendees.map((a) => [a.membershipId, a]));
      await this.assertMembers(tx, [...byId.keys()]);
      const organisationId = TenantContext.require().organisationId;
      await tx.meetingAttendee.deleteMany({ where: { meetingId: id } });
      await tx.meetingAttendee.createMany({
        data: [...byId.values()].map((a) => ({
          id: uuidv7(),
          organisationId,
          meetingId: id,
          membershipId: a.membershipId,
          attended: a.attended,
        })),
      });
      await recordAudit(tx, {
        action: 'MEETING_ATTENDEES_SET',
        entityType: MEETING_ENTITY,
        entityId: id,
        before: { attendees: meeting.attendees.length },
        after: {
          attendees: byId.size,
          attended: [...byId.values()].filter((a) => a.attended).length,
        },
      });
    });
    return this.detail(caller, id);
  }

  // --------------------------------------------------------- action items

  async addAction(
    caller: AuthContext,
    id: string,
    input: AddMeetingActionInput,
  ): Promise<MeetingDetail> {
    const actionId = uuidv7();
    const meeting = await this.db.transaction(async (tx) => {
      const meeting = await this.runnable(tx, caller, id);
      await assertActiveMembers(tx, { assigneeId: input.assigneeId });
      await assertPendingInvitations(tx, {
        assigneeInvitationId: input.assigneeInvitationId,
      });
      await tx.meetingAction.create({
        data: {
          id: actionId,
          organisationId: TenantContext.require().organisationId,
          meetingId: id,
          title: input.title,
          notes: input.notes,
          assigneeId: input.assigneeId,
          assigneeInvitationId: input.assigneeInvitationId,
          dueDate: toDate(input.dueDate),
          sortOrder: meeting.actions.length,
        },
      });
      await recordAudit(tx, {
        action: 'MEETING_ACTION_ADDED',
        entityType: MEETING_ENTITY,
        entityId: id,
        after: { actionId, title: input.title, dueDate: input.dueDate },
      });
      await alertMeetingAction(tx, actionId, changeWords.added());
      return meeting;
    });
    if (input.assigneeInvitationId)
      await this.emailInvitee(caller, input.assigneeInvitationId, {
        title: input.title,
        dueDate: toDate(input.dueDate) ?? null,
        meeting,
      });
    return this.detail(caller, id);
  }

  async updateAction(
    caller: AuthContext,
    actionId: string,
    input: UpdateMeetingActionInput,
  ): Promise<MeetingDetail> {
    const { meeting, action } = await this.db.transaction(async (tx) => {
      const { meeting, action } = await this.visibleAction(
        tx,
        caller,
        actionId,
      );
      const onlyStatus = Object.keys(input).every((k) => k === 'status');
      if (onlyStatus) {
        if (!canChangeActionStatus(caller, meeting, action))
          throw notAllowed(
            'Only whoever it is given to, the meeting’s chair and whoever scheduled it change its status.',
          );
      } else if (!canRunMeeting(caller, meeting)) throw onlyRunners();
      const assigneeId =
        input.assigneeInvitationId !== undefined &&
        input.assigneeInvitationId !== null
          ? null
          : input.assigneeId;
      const assigneeInvitationId =
        input.assigneeId !== undefined && input.assigneeId !== null
          ? null
          : input.assigneeInvitationId;
      await assertActiveMembers(tx, { assigneeId: assigneeId ?? null });
      await assertPendingInvitations(tx, {
        assigneeInvitationId: assigneeInvitationId ?? null,
      });
      const completedAt =
        input.status === undefined || input.status === action.status
          ? undefined
          : input.status === 'DONE'
            ? this.clock.now()
            : null;
      const { dueDateReason, ...changes } = input;
      const nextDue =
        input.dueDate === undefined
          ? undefined
          : (toDate(input.dueDate) ?? null);
      await tx.meetingAction.update({
        where: { id: actionId },
        data: {
          ...changes,
          assigneeId,
          assigneeInvitationId,
          dueDate: nextDue,
          completedAt,
          ...dueDateMove(action, nextDue, { followUp: true }),
        },
      });
      await recordAudit(tx, {
        action: onlyStatus
          ? 'MEETING_ACTION_STATUS_CHANGED'
          : dueDateReason !== undefined || movedDate(action.dueDate, input)
            ? 'MEETING_ACTION_DUE_DATE_MOVED'
            : 'MEETING_ACTION_UPDATED',
        entityType: MEETING_ENTITY,
        entityId: meeting.id,
        before: {
          actionId,
          title: action.title,
          status: action.status,
          dueDate: toIsoDate(action.dueDate),
        },
        after: { actionId, ...input },
      });
      const change = describeUpdate(action, input);
      if (change)
        await alertMeetingAction(tx, actionId, change, [action.assigneeId]);
      return { meeting, action };
    });
    if (
      input.assigneeInvitationId &&
      input.assigneeInvitationId !== action.assigneeInvitationId
    )
      await this.emailInvitee(caller, input.assigneeInvitationId, {
        title: input.title ?? action.title,
        dueDate:
          input.dueDate === undefined
            ? action.dueDate
            : (toDate(input.dueDate) ?? null),
        meeting,
      });
    return this.detail(caller, meeting.id);
  }

  /** An action item's latest response: whoever can change its status (slice 49a). */
  async setActionResponse(
    caller: AuthContext,
    actionId: string,
    input: SetResponseInput,
  ): Promise<MeetingDetail> {
    const meetingId = await this.db.transaction(async (tx) => {
      const { meeting, action } = await this.visibleAction(
        tx,
        caller,
        actionId,
      );
      if (!canChangeActionStatus(caller, meeting, action))
        throw notAllowed(
          'Only whoever it is given to, the meeting’s chair and whoever scheduled it can respond on it.',
        );
      await tx.meetingAction.update({
        where: { id: actionId },
        data: responseData(caller, input, this.clock.now()),
      });
      await recordAudit(tx, {
        action: 'MEETING_ACTION_RESPONSE_WRITTEN',
        entityType: MEETING_ENTITY,
        entityId: meeting.id,
        before: { actionId, response: action.response },
        after: { actionId, response: input.response },
      });
      await alertMeetingAction(
        tx,
        actionId,
        changeWords.response(input.response),
      );
      return meeting.id;
    });
    return this.detail(caller, meetingId);
  }

  async removeAction(
    caller: AuthContext,
    actionId: string,
  ): Promise<MeetingDetail> {
    const meetingId = await this.db.transaction(async (tx) => {
      const { meeting, action } = await this.visibleAction(
        tx,
        caller,
        actionId,
      );
      if (!canRunMeeting(caller, meeting)) throw onlyRunners();
      await alertMeetingAction(tx, actionId, changeWords.removed());
      await tx.meetingAction.delete({ where: { id: actionId } });
      await recordAudit(tx, {
        action: 'MEETING_ACTION_REMOVED',
        entityType: MEETING_ENTITY,
        entityId: meeting.id,
        before: { actionId, title: action.title, status: action.status },
      });
      return meeting.id;
    });
    return this.detail(caller, meetingId);
  }

  // ----------------------------------------------------------------- files

  async uploadFile(
    caller: AuthContext,
    id: string,
    file: IncomingFile | undefined,
  ): Promise<MeetingDetail> {
    if (!file)
      throw new BadRequestException({
        code: 'FILE_REQUIRED',
        message: 'Choose a file to upload (form field "file").',
      });
    await this.db.transaction((tx) => this.runnable(tx, caller, id));
    const check = checkUpload(
      {
        originalName: file.originalname,
        size: file.size,
        head: file.buffer.subarray(0, 4096),
      },
      this.env.UPLOAD_MAX_MB * MB,
    );
    if (!check.ok) {
      const body = { code: check.code, message: check.message };
      throw check.code === 'FILE_TOO_LARGE'
        ? new PayloadTooLargeException(body)
        : check.code === 'FILE_EMPTY'
          ? new BadRequestException(body)
          : new UnsupportedMediaTypeException(body);
    }
    const { organisationId } = TenantContext.require();
    const documentId = uuidv7();
    const storageKey = documentKey(
      organisationId,
      MEETING_ENTITY,
      id,
      documentId,
    );
    await this.storage.put(storageKey, file.buffer, check.mimeType);
    try {
      await this.db.transaction(async (tx) => {
        await tx.document.create({
          data: {
            id: documentId,
            organisationId,
            entityType: MEETING_ENTITY,
            entityId: id,
            fileName: check.fileName,
            storageKey,
            mimeType: check.mimeType,
            sizeBytes: file.size,
            checksum: createHash('sha256').update(file.buffer).digest('hex'),
            uploadedById: caller.membershipId,
          },
        });
        await recordAudit(tx, {
          action: 'MEETING_FILE_UPLOADED',
          entityType: MEETING_ENTITY,
          entityId: id,
          after: { documentId, fileName: check.fileName, sizeBytes: file.size },
        });
      });
    } catch (error) {
      // Never leave bytes behind without their row.
      await this.storage.delete(storageKey).catch(() => undefined);
      throw error;
    }
    return this.detail(caller, id);
  }

  async downloadFile(
    caller: AuthContext,
    documentId: string,
  ): Promise<DocumentDownload> {
    const { document } = await this.db.transaction((tx) =>
      this.visibleFile(tx, caller, documentId),
    );
    try {
      return {
        fileName: document.fileName,
        mimeType: document.mimeType,
        sizeBytes: document.sizeBytes,
        stream: await this.storage.get(document.storageKey),
      };
    } catch (error) {
      if (error instanceof ObjectNotFoundError)
        throw new NotFoundException({
          code: 'DOCUMENT_FILE_MISSING',
          message: `${document.fileName} is listed but its file is no longer stored.`,
        });
      throw error;
    }
  }

  async removeFile(
    caller: AuthContext,
    documentId: string,
  ): Promise<MeetingDetail> {
    const meetingId = await this.db.transaction(async (tx) => {
      const { document, meeting } = await this.visibleFile(
        tx,
        caller,
        documentId,
      );
      if (
        !canDeleteDocument(caller, document) &&
        !canRunMeeting(caller, meeting)
      )
        throw notAllowed(
          'Only whoever uploaded it, the meeting’s chair and whoever scheduled it remove a file.',
        );
      await tx.document.update({
        where: { id: documentId },
        data: { deletedAt: this.clock.now() },
      });
      await recordAudit(tx, {
        action: 'MEETING_FILE_REMOVED',
        entityType: MEETING_ENTITY,
        entityId: meeting.id,
        before: { documentId, fileName: document.fileName },
      });
      return meeting.id;
    });
    return this.detail(caller, meetingId);
  }

  // ----------------------------------------------------------------- views

  private async toDetail(
    tx: TenantTransactionClient,
    caller: AuthContext,
    meeting: LoadedMeeting,
  ): Promise<MeetingDetail> {
    const today = toIsoDate(this.clock.now());
    const now = this.clock.now();
    const runs = canRunMeeting(caller, meeting);
    const rows = await tx.document.findMany({
      where: {
        entityType: MEETING_ENTITY,
        entityId: meeting.id,
        deletedAt: null,
      },
      orderBy: { createdAt: 'desc' },
      select: documentSelect,
    });
    const files = (await toDocumentViews(tx, rows, caller)).map((view) => ({
      ...view,
      can: { delete: view.can.delete || runs },
    }));
    const project = meeting.project
      ? {
          ...meeting.project,
          canOpen: await this.seesProject(tx, caller, meeting.project.id),
        }
      : null;
    return {
      ...summary(meeting, caller, {
        attendees: meeting.attendees.length,
        actions: meeting.actions,
        hasFile: files.length > 0,
      }),
      project,
      agenda: meeting.agenda,
      minutes: meeting.minutes,
      createdBy: toPersonRef(meeting.createdBy),
      attendeeList: meeting.attendees.flatMap((a) => {
        const person = toPersonRef(a.membership);
        return person ? [{ person, attended: a.attended }] : [];
      }),
      actionItems: meeting.actions.map((a) => {
        const dueDate = toIsoDate(a.dueDate);
        return {
          id: a.id,
          title: a.title,
          notes: a.notes,
          assignee: toPersonRef(a.assignee),
          invitee: toInviteeRef(a.assigneeInvitation, now),
          dueDate,
          firstDueDate: toIsoDate(firstDueDateOf(a)),
          dueDateMoves: a.dueDateMoves,
          status: a.status,
          completedAt: a.completedAt?.toISOString() ?? null,
          overdue: a.status !== 'DONE' && dueDate !== null && dueDate < today,
          response: toLatestResponse(a),
          can: {
            edit: runs,
            status: canChangeActionStatus(caller, meeting, a),
          },
        };
      }),
      files,
      partOf: isPartOfMeeting(caller, facts(meeting)),
      can: { edit: runs, remove: runs },
    };
  }

  // --------------------------------------------------------------- loading

  private async visibleMeeting(
    tx: TenantTransactionClient,
    caller: AuthContext,
    id: string,
  ): Promise<LoadedMeeting> {
    const meeting = await tx.meeting.findUnique({
      where: { id },
      include: meetingInclude,
    });
    // Someone outside it learns nothing, not even that it exists.
    if (!meeting || !canSeeMeeting(caller, facts(meeting)))
      throw meetingNotFound();
    return meeting;
  }

  /** The meeting, if the caller runs it. */
  private async runnable(
    tx: TenantTransactionClient,
    caller: AuthContext,
    id: string,
  ): Promise<LoadedMeeting> {
    const meeting = await this.visibleMeeting(tx, caller, id);
    if (!canRunMeeting(caller, meeting)) throw onlyRunners();
    return meeting;
  }

  private async visibleAction(
    tx: TenantTransactionClient,
    caller: AuthContext,
    actionId: string,
  ) {
    const row = await tx.meetingAction.findUnique({
      where: { id: actionId },
      select: { meetingId: true },
    });
    if (!row) throw actionNotFound();
    const meeting = await this.visibleMeeting(tx, caller, row.meetingId).catch(
      () => {
        throw actionNotFound();
      },
    );
    const action = meeting.actions.find((a) => a.id === actionId)!;
    return { meeting, action };
  }

  private async visibleFile(
    tx: TenantTransactionClient,
    caller: AuthContext,
    documentId: string,
  ) {
    const document = await tx.document.findFirst({
      where: { id: documentId, deletedAt: null, entityType: MEETING_ENTITY },
    });
    if (!document) throw fileNotFound();
    const meeting = await this.visibleMeeting(
      tx,
      caller,
      document.entityId,
    ).catch(() => {
      throw fileNotFound();
    });
    return { document, meeting };
  }

  /** The project a meeting is about, which the caller must be able to see. */
  private async projectFor(
    tx: TenantTransactionClient,
    caller: AuthContext,
    projectId: string | null,
  ) {
    if (!projectId) return null;
    const project = await tx.project.findFirst({
      where: { AND: [{ id: projectId }, projectsVisibleTo(caller)] },
      select: { id: true, code: true },
    });
    if (!project)
      throw new NotFoundException({
        code: 'PROJECT_NOT_FOUND',
        message: 'Project not found.',
      });
    return project;
  }

  private async seesProject(
    tx: TenantTransactionClient,
    caller: AuthContext,
    projectId: string,
  ) {
    const project = await tx.project.findUnique({
      where: { id: projectId },
      select: {
        status: true,
        ownerId: true,
        sponsorId: true,
        approverId: true,
        createdById: true,
        workstreams: { select: { leadId: true } },
        tasks: { select: { assigneeId: true } },
      },
    });
    return Boolean(
      project &&
      canSeeProject(caller, {
        ...project,
        leadIds: project.workstreams.flatMap((w) =>
          w.leadId ? [w.leadId] : [],
        ),
        assigneeIds: project.tasks.flatMap((t) =>
          t.assigneeId ? [t.assigneeId] : [],
        ),
      }),
    );
  }

  private async filesFor(tx: TenantTransactionClient, meetingIds: string[]) {
    if (meetingIds.length === 0) return new Set<string>();
    const rows = await tx.document.findMany({
      where: {
        entityType: MEETING_ENTITY,
        entityId: { in: meetingIds },
        deletedAt: null,
      },
      select: { entityId: true },
    });
    return new Set(rows.map((r) => r.entityId));
  }

  private async assertMembers(tx: TenantTransactionClient, ids: string[]) {
    await assertActiveMembers(
      tx,
      Object.fromEntries(ids.map((id, index) => [`attendees.${index}`, id])),
    );
  }

  private async emailInvitee(
    caller: AuthContext,
    invitationId: string,
    work: {
      title: string;
      dueDate: Date | null;
      meeting: { title: string; meetingDate: Date };
    },
  ) {
    await this.workRequests.send(caller, invitationId, {
      kind: 'MEETING_ACTION',
      title: work.title,
      meeting: meetingLabel(work.meeting.title, work.meeting.meetingDate),
      dueDate: work.dueDate,
    });
  }
}

function summary(
  meeting: {
    id: string;
    title: string;
    meetingDate: Date;
    startTime: string | null;
    endTime: string | null;
    location: string | null;
    status: MeetingSummary['status'];
    minutes: string | null;
    chairId: string;
    confidential: boolean;
    chair: Parameters<typeof toPersonRef>[0];
    project: { id: string; code: string; name: string } | null;
  },
  caller: AuthContext,
  counts: {
    attendees: number;
    actions: { status: string }[];
    hasFile: boolean;
  },
): MeetingSummary {
  return {
    id: meeting.id,
    title: meeting.title,
    meetingDate: toIsoDate(meeting.meetingDate),
    startTime: meeting.startTime,
    endTime: meeting.endTime,
    location: meeting.location,
    status: meeting.status,
    chair: toPersonRef(meeting.chair),
    project: meeting.project,
    attendees: counts.attendees,
    actions: {
      total: counts.actions.length,
      open: counts.actions.filter((a) => a.status !== 'DONE').length,
    },
    hasMinutes: Boolean(meeting.minutes) || counts.hasFile,
    chairedByMe: meeting.chairId === caller.membershipId,
    confidential: meeting.confidential,
  };
}
