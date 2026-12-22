/**
 * Who sees and runs a meeting (ADR-049). A meeting belongs to its own people,
 * not to a department or a project. The Strategy Office keeps a register of
 * every meeting and reads those not marked confidential. Pure: the service
 * loads the facts, these rules decide.
 */
import { MEETING_REGISTER_ROLES, type Role } from '@sims/contracts';

export interface MeetingFacts {
  chairId: string;
  createdById: string;
  attendeeIds: readonly string[];
  /** Whoever holds one of its action items. */
  assigneeIds: readonly string[];
  confidential: boolean;
}

interface Viewer {
  membershipId: string;
  roles?: readonly Role[];
}

/** Keeps the register of every meeting. */
export const keepsMeetingRegister = (viewer: Viewer) =>
  (viewer.roles ?? []).some((role) =>
    (MEETING_REGISTER_ROLES as readonly Role[]).includes(role),
  );

/** Its chair, whoever scheduled it, its attendees and its action holders. */
export function isPartOfMeeting(
  viewer: Viewer,
  meeting: Omit<MeetingFacts, 'confidential'>,
): boolean {
  const me = viewer.membershipId;
  return (
    canRunMeeting(viewer, meeting) ||
    meeting.attendeeIds.includes(me) ||
    meeting.assigneeIds.includes(me)
  );
}

/** Its own people; the Strategy Office too, unless it is confidential. */
export function canSeeMeeting(viewer: Viewer, meeting: MeetingFacts): boolean {
  return (
    isPartOfMeeting(viewer, meeting) ||
    (keepsMeetingRegister(viewer) && !meeting.confidential)
  );
}

/** Its chair and whoever scheduled it change it, its minutes and actions. */
export function canRunMeeting(
  viewer: Viewer,
  meeting: Pick<MeetingFacts, 'chairId' | 'createdById'>,
): boolean {
  const me = viewer.membershipId;
  return meeting.chairId === me || meeting.createdById === me;
}

/** Whoever runs the meeting, and whoever the action item is given to. */
export function canChangeActionStatus(
  viewer: Viewer,
  meeting: Pick<MeetingFacts, 'chairId' | 'createdById'>,
  action: { assigneeId: string | null },
): boolean {
  return (
    canRunMeeting(viewer, meeting) || action.assigneeId === viewer.membershipId
  );
}
