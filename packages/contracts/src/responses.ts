import { z } from 'zod';
import { isoDateTime, personRefSchema } from './common.js';

// ---------------------------------------------------------------------------
// The latest response on a task, project task, action item or initiative
// (slice 49a): one note, replaced by the next, with who wrote it and when.
// Earlier responses stay in the audit log.
// ---------------------------------------------------------------------------

export const latestResponseSchema = z.object({
  text: z.string(),
  at: isoDateTime,
  by: personRefSchema.nullable(),
});
export type LatestResponse = z.infer<typeof latestResponseSchema>;

export const setResponseSchema = z.object({
  /** Empty or null clears it. */
  response: z
    .string()
    .trim()
    .max(2000)
    .nullable()
    .transform((text) => (text ? text : null)),
});
export type SetResponseInput = z.output<typeof setResponseSchema>;
