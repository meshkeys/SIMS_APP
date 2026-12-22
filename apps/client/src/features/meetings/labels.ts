import type { MeetingImportCounts, MeetingStatus } from '@sims/contracts';
import { plural } from '@/lib/format';
import type { Tone } from '@/lib/health';

export const MEETING_STATUS: Record<
  MeetingStatus,
  { label: string; tone: Tone }
> = {
  SCHEDULED: { label: 'Scheduled', tone: 'info' },
  HELD: { label: 'Held', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

/** "1 meeting and 3 action items"; empty when both are 0. */
export function meetingWords(counts: MeetingImportCounts): string {
  return [
    counts.meetings ? plural(counts.meetings, 'meeting') : null,
    counts.actions ? plural(counts.actions, 'action item') : null,
  ]
    .filter(Boolean)
    .join(' and ');
}

/** "09:30–10:30", "09:30" or empty. */
export function meetingTimes(start: string | null, end: string | null) {
  if (!start) return '';
  return end ? `${start}–${end}` : start;
}

/** Today as "2027-03-15", in the browser's time zone. */
export function todayIso(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
