import { z } from 'zod';
import { isoDate } from './common.js';

// ---------------------------------------------------------------------------
// Reminder emails (ADR-043)
// ---------------------------------------------------------------------------

/** 1 = Monday … 7 = Sunday. */
export const WEEKDAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export const reminderSettingsSchema = z.object({
  /** Off stops every reminder email for the organisation. */
  enabled: z.boolean(),
  /** The weekly email's day, 1 = Monday … 7 = Sunday. */
  day: z.int().min(1).max(7),
  /** The hour reminders go out, 0–23, in the organisation's time zone. */
  hour: z.int().min(0).max(23),
  /** How many days ahead "due soon" looks; 0 sends no due-soon emails. */
  dueSoonDays: z.int().min(0).max(14),
  /**
   * Overdue project tasks and action items: after this many days those
   * running them (part lead and project owner, or chair and scheduler) are
   * told; 0 is off (slice 48c).
   */
  overdueLeadDays: z.int().min(0).max(60),
  /** After this many days overdue the Strategy Office is told; 0 is off. */
  overdueOfficeDays: z.int().min(0).max(120),
  /** The organisation's time zone, for showing the hour (read-only here). */
  timezone: z.string(),
  /** Local dates the daily and weekly reminders last went out. */
  lastDailyOn: isoDate.nullable(),
  lastWeeklyOn: isoDate.nullable(),
});
export type ReminderSettings = z.infer<typeof reminderSettingsSchema>;

export const updateReminderSettingsSchema = reminderSettingsSchema
  .pick({
    enabled: true,
    day: true,
    hour: true,
    dueSoonDays: true,
    overdueLeadDays: true,
    overdueOfficeDays: true,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one setting');
export type UpdateReminderSettingsInput = z.output<
  typeof updateReminderSettingsSchema
>;

export const runRemindersSchema = z.object({
  /** DAILY: due soon and invitation nudges. WEEKLY: everyone's weekly email. */
  run: z.enum(['DAILY', 'WEEKLY']),
});
export type RunRemindersInput = z.output<typeof runRemindersSchema>;

export const reminderRunResultSchema = z.object({
  /** Emails sent now. */
  sent: z.int().min(0),
  /** People skipped because they already had this one, or nothing to act on. */
  skipped: z.int().min(0),
});
export type ReminderRunResult = z.infer<typeof reminderRunResultSchema>;

export const emailPreferencesSchema = z.object({
  emailReminders: z.boolean(),
});
export type EmailPreferences = z.infer<typeof emailPreferencesSchema>;
