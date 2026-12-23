import { z } from 'zod';
import { isoDate } from './common.js';

// ---------------------------------------------------------------------------
// Early warning of slipping work (slice 51e, ADR-060): signs that an active
// initiative still Green or Amber is heading for trouble.
// ---------------------------------------------------------------------------

export const EARLY_WARNING_KINDS = [
  'HEADING_FOR_RED',
  'MILESTONE_SLIPPING',
  'STALLED',
  'FINISHING_LATE',
  'DATES_KEEP_MOVING',
] as const;
export const earlyWarningKindSchema = z.enum(EARLY_WARNING_KINDS);
export type EarlyWarningKind = z.infer<typeof earlyWarningKindSchema>;

export const EARLY_WARNING_LABELS: Record<EarlyWarningKind, string> = {
  HEADING_FOR_RED: 'Heading for Red',
  MILESTONE_SLIPPING: 'Milestone slipping',
  STALLED: 'Stalled',
  FINISHING_LATE: 'Finishing late',
  DATES_KEEP_MOVING: 'Dates keep moving',
};

export const earlyWarningSchema = z.object({
  kind: earlyWarningKindSchema,
  /** In words: "At this pace it turns Red around 14 Feb 2027". */
  detail: z.string(),
  /** The date it points to (when it turns Red, the finish, the milestone), if any. */
  date: isoDate.nullable(),
});
export type EarlyWarning = z.infer<typeof earlyWarningSchema>;
