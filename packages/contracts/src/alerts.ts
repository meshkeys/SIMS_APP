import { z } from 'zod';
import { isoDateTime, personRefSchema } from './common.js';

// ---------------------------------------------------------------------------
// Alerts (slice 49b): a change to someone's task, project task, action item
// or initiative, made by someone else, for their bell and their email.
// ---------------------------------------------------------------------------

export const ALERT_SUBJECTS = [
  'TASK',
  'PROJECT_TASK',
  'MEETING_ACTION',
  'INITIATIVE',
  /** A board question, intervention or comment, and replies to it (slice 56b). */
  'QUESTION',
  /** A project's resource request: sent to its decider, then decided (slice 51i). */
  'PROJECT_RESOURCE',
] as const;
export const alertSubjectSchema = z.enum(ALERT_SUBJECTS);
export type AlertSubject = z.infer<typeof alertSubjectSchema>;

/** Emails about changes: as they happen, once a day, or none (the bell stays). */
export const ALERT_EMAIL_CHOICES = ['IMMEDIATE', 'DAILY', 'OFF'] as const;
export const alertEmailChoiceSchema = z.enum(ALERT_EMAIL_CHOICES);
export type AlertEmailChoice = z.infer<typeof alertEmailChoiceSchema>;

export const alertViewSchema = z.object({
  id: z.uuid(),
  subject: alertSubjectSchema,
  /** The item's name. */
  title: z.string(),
  /** Where it sits: "DIG-004 · Launch Digital Investment Platform". */
  context: z.string().nullable(),
  /** What happened, after the actor's name: "marked it Done". */
  change: z.string(),
  /** App path to open it. */
  link: z.string(),
  actor: personRefSchema.nullable(),
  at: isoDateTime,
  read: z.boolean(),
});
export type AlertView = z.infer<typeof alertViewSchema>;

export const alertListSchema = z.object({
  /** The latest 50, newest first. */
  items: z.array(alertViewSchema),
  unread: z.number().int(),
  alertEmails: alertEmailChoiceSchema,
});
export type AlertList = z.infer<typeof alertListSchema>;

export const alertCountSchema = z.object({ unread: z.number().int() });
export type AlertCount = z.infer<typeof alertCountSchema>;

export const markAlertsReadSchema = z.object({
  /** Leave out to mark every alert read. */
  ids: z.array(z.uuid()).max(100).optional(),
});
export type MarkAlertsReadInput = z.infer<typeof markAlertsReadSchema>;

export const alertEmailsSchema = z.object({
  alertEmails: alertEmailChoiceSchema,
});
export type AlertEmails = z.infer<typeof alertEmailsSchema>;
