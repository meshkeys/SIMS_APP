import type { InviteeRef } from '@sims/contracts';

/**
 * People pickers hold one value for "who": a membership id, or someone
 * invited who has not joined yet, as `invitation:<id>` (ADR-040). The API
 * takes them as two fields, e.g. `assigneeId` and `assigneeInvitationId`.
 */
const INVITED = 'invitation:';

export const inviteeValue = (invitationId: string) =>
  `${INVITED}${invitationId}`;

export function splitPerson(value: string | null | undefined): {
  memberId: string | null;
  invitationId: string | null;
} {
  if (!value) return { memberId: null, invitationId: null };
  return value.startsWith(INVITED)
    ? { memberId: null, invitationId: value.slice(INVITED.length) }
    : { memberId: value, invitationId: null };
}

/** The picker value for what is assigned now. */
export function personValue(
  member: { membershipId: string } | null | undefined,
  invitee: { invitationId: string } | null | undefined,
): string | null {
  if (member) return member.membershipId;
  if (invitee) return inviteeValue(invitee.invitationId);
  return null;
}

/** "Ngozi Eze (invited)"; the email when no name was given. */
export function inviteeName(invitee: Pick<InviteeRef, 'name' | 'email'>) {
  return invitee.name ?? invitee.email;
}

/** One line about someone invited, for wherever an owner name would show. */
export function inviteeNote(invitee: InviteeRef): string {
  return invitee.expired
    ? `${inviteeName(invitee)} · invitation expired, invite again`
    : `${inviteeName(invitee)} · invited, not joined yet`;
}
