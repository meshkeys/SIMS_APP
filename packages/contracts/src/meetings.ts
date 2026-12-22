import { z } from 'zod';
import {
  clearableText,
  inviteeRefSchema,
  isoDate,
  isoDateTime,
  personRefSchema,
} from './common.js';
import { documentViewSchema } from './documents.js';
import { MeetingStatus, TaskStatus } from './enums.js';
import { IMPORT_ROW_STATUSES } from './plan-import.js';
import { latestResponseSchema } from './responses.js';

// ---------------------------------------------------------------------------
// Meetings (ADR-049): anyone in SIMS calls one (a committee, a project review,
// a retreat). Only its own people see it: the chair, whoever scheduled it,
// the attendees and anyone given one of its action items.
// ---------------------------------------------------------------------------

/** "09:30", in the organisation's time zone. */
export const clockTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:30');

const timesInOrder = (m: {
  startTime?: string | null;
  endTime?: string | null;
}) => !m.startTime || !m.endTime || m.endTime > m.startTime;
const timesMessage = {
  message: 'The meeting must end after it starts',
  path: ['endTime'],
};
const oneAssignee = (a: {
  assigneeId?: string | null;
  assigneeInvitationId?: string | null;
}) => !(a.assigneeId && a.assigneeInvitationId);
const assigneeMessage = {
  message: 'Choose a member or someone invited, not both',
  path: ['assigneeInvitationId'],
};

export const createMeetingSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    meetingDate: isoDate,
    startTime: clockTime.nullable().default(null),
    endTime: clockTime.nullable().default(null),
    location: clearableText(200).default(null),
    agenda: clearableText(4000).default(null),
    /** The project it is about, if any (one the caller can see). */
    projectId: z.uuid().nullable().default(null),
    /** Who chairs it; whoever schedules it when left out. */
    chairId: z.uuid().nullable().default(null),
    attendeeIds: z.array(z.uuid()).max(200).default([]),
    /** Keeps the agenda, minutes, files and actions from the Strategy Office's register. */
    confidential: z.boolean().default(false),
  })
  .refine(timesInOrder, timesMessage);
export type CreateMeetingInput = z.output<typeof createMeetingSchema>;

export const updateMeetingSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    meetingDate: isoDate,
    startTime: clockTime.nullable(),
    endTime: clockTime.nullable(),
    location: clearableText(200),
    agenda: clearableText(4000),
    projectId: z.uuid().nullable(),
    chairId: z.uuid(),
    status: z.enum(MeetingStatus),
    /** Typed minutes; files are uploaded separately. */
    minutes: clearableText(20000),
    confidential: z.boolean(),
  })
  .partial()
  .refine((m) => Object.keys(m).length > 0, 'Nothing to update')
  .refine(timesInOrder, timesMessage);
export type UpdateMeetingInput = z.output<typeof updateMeetingSchema>;

/** The whole list of attendees, replacing what was there. */
export const setAttendeesSchema = z.object({
  attendees: z
    .array(
      z.object({
        membershipId: z.uuid(),
        /** null until the meeting is held. */
        attended: z.boolean().nullable().default(null),
      }),
    )
    .max(200),
});
export type SetAttendeesInput = z.output<typeof setAttendeesSchema>;

export const addMeetingActionSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    assigneeId: z.uuid().nullable().default(null),
    assigneeInvitationId: z.uuid().nullable().default(null),
    dueDate: isoDate.nullable().default(null),
    notes: clearableText(2000).default(null),
  })
  .refine(oneAssignee, assigneeMessage);
export type AddMeetingActionInput = z.output<typeof addMeetingActionSchema>;

export const updateMeetingActionSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    assigneeId: z.uuid().nullable(),
    assigneeInvitationId: z.uuid().nullable(),
    dueDate: isoDate.nullable(),
    /** Why the due date moved, kept in the audit log (slice 48c). */
    dueDateReason: z.string().trim().max(300).optional(),
    notes: clearableText(2000),
    /** Whoever it is given to can change this. */
    status: z.enum(TaskStatus),
  })
  .partial()
  .refine((a) => Object.keys(a).length > 0, 'Nothing to update')
  .refine(oneAssignee, assigneeMessage);
export type UpdateMeetingActionInput = z.output<
  typeof updateMeetingActionSchema
>;

const projectRef = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
});

export const meetingSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  meetingDate: isoDate,
  startTime: clockTime.nullable(),
  endTime: clockTime.nullable(),
  location: z.string().nullable(),
  status: z.enum(MeetingStatus),
  chair: personRefSchema.nullable(),
  project: projectRef.nullable(),
  attendees: z.int().min(0),
  actions: z.object({ total: z.int().min(0), open: z.int().min(0) }),
  /** Typed minutes or a minutes file. */
  hasMinutes: z.boolean(),
  /** The caller chairs it. */
  chairedByMe: z.boolean(),
  /** Only its own people read it, not the Strategy Office. */
  confidential: z.boolean(),
});
export type MeetingSummary = z.infer<typeof meetingSummarySchema>;

export const meetingQuerySchema = z.object({
  /** Only meetings about this project. */
  projectId: z.uuid().optional(),
});
export type MeetingQuery = z.output<typeof meetingQuerySchema>;

export const meetingListSchema = z.object({
  /** The meetings the caller is part of, latest first. */
  items: z.array(meetingSummarySchema),
});
export type MeetingList = z.infer<typeof meetingListSchema>;

/** Every meeting in the organisation, for the Strategy Office (ADR-049). */
export const meetingRegisterSchema = z.object({
  items: z.array(
    meetingSummarySchema.extend({
      createdBy: personRefSchema.nullable(),
      /** Open action items past their due date. */
      overdueActions: z.int().min(0),
      /** The caller may open it: not confidential, or they are part of it. */
      canOpen: z.boolean(),
    }),
  ),
});
export type MeetingRegister = z.infer<typeof meetingRegisterSchema>;
export type MeetingRegisterItem = MeetingRegister['items'][number];

export const meetingActionViewSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  notes: z.string().nullable(),
  assignee: personRefSchema.nullable(),
  invitee: inviteeRefSchema.nullable(),
  dueDate: isoDate.nullable(),
  /** The due date first set, when it has since moved (slice 48c). */
  firstDueDate: isoDate.nullable(),
  dueDateMoves: z.int().min(0),
  status: z.enum(TaskStatus),
  completedAt: isoDateTime.nullable(),
  overdue: z.boolean(),
  /** The latest response; written by whoever can change its status (slice 49a). */
  response: latestResponseSchema.nullable(),
  can: z.object({
    /** Change or remove it (whoever runs the meeting). */
    edit: z.boolean(),
    /** Change its status (whoever it is given to, too). */
    status: z.boolean(),
  }),
});
export type MeetingActionView = z.infer<typeof meetingActionViewSchema>;

export const meetingDetailSchema = meetingSummarySchema.extend({
  /** With whether the caller can open the project's page. */
  project: projectRef.extend({ canOpen: z.boolean() }).nullable(),
  agenda: z.string().nullable(),
  minutes: z.string().nullable(),
  createdBy: personRefSchema.nullable(),
  attendeeList: z.array(
    z.object({ person: personRefSchema, attended: z.boolean().nullable() }),
  ),
  actionItems: z.array(meetingActionViewSchema),
  files: z.array(documentViewSchema),
  /** False when the caller reads it from the Strategy Office's register. */
  partOf: z.boolean(),
  can: z.object({
    /** Change it, its attendees, minutes and action items (the chair and whoever scheduled it). */
    edit: z.boolean(),
    remove: z.boolean(),
  }),
});
export type MeetingDetail = z.infer<typeof meetingDetailSchema>;

// --------------------------------------------------- bulk upload, one sheet

export const meetingImportRowSchema = z.object({
  row: z.int().min(2),
  meeting: z.string(),
  /** The action item, when the row has one. */
  action: z.string().nullable(),
  /** Date, chair, attendees or the action's assignee, in words. */
  details: z.string().nullable(),
  status: z.enum(IMPORT_ROW_STATUSES),
  problems: z.array(z.string()),
});
export type MeetingImportRow = z.infer<typeof meetingImportRowSchema>;

const meetingImportCounts = z.object({
  meetings: z.int().min(0),
  actions: z.int().min(0),
});
export type MeetingImportCounts = z.infer<typeof meetingImportCounts>;

export const meetingImportPreviewSchema = z.object({
  rows: z.array(meetingImportRowSchema),
  create: meetingImportCounts,
  existing: meetingImportCounts,
  errors: z.int().min(0),
});
export type MeetingImportPreview = z.infer<typeof meetingImportPreviewSchema>;

export const meetingImportResultSchema = z.object({
  created: meetingImportCounts,
  /** People invited, not joined yet, emailed about their action items. */
  emailed: z.int().min(0),
});
export type MeetingImportResult = z.infer<typeof meetingImportResultSchema>;
