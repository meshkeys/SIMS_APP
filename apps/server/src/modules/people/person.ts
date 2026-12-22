import { BadRequestException } from '@nestjs/common';
import type { TenantTransactionClient } from '../../infrastructure/database/index.js';
import type { InviteeRef, LatestResponse, PersonRef } from '@sims/contracts';

/** Prisma `select` that yields everything `toPersonRef` needs. */
export const personSelect = {
  select: { id: true, jobTitle: true, user: { select: { name: true } } },
} as const;

export function toPersonRef(
  membership: {
    id: string;
    jobTitle: string | null;
    user: { name: string };
  } | null,
): PersonRef | null {
  return membership
    ? {
        membershipId: membership.id,
        name: membership.user.name,
        jobTitle: membership.jobTitle,
      }
    : null;
}

/**
 * Checks that membership ids given as owner/sponsor belong to active members
 * of the current organisation.
 *
 * Required: these columns are plain foreign keys, and Postgres checks foreign
 * keys without row-level security — so without this check a request could
 * point at another tenant's member. Row-level security makes such ids
 * invisible here, so they are rejected like unknown ones.
 */
export async function assertActiveMembers(
  tx: TenantTransactionClient,
  fields: Record<string, string | null | undefined>,
): Promise<void> {
  const entries = Object.entries(fields).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  if (entries.length === 0) return;

  const found = await tx.membership.findMany({
    where: { id: { in: entries.map(([, id]) => id) }, status: 'ACTIVE' },
    select: { id: true },
  });
  const known = new Set(found.map((m) => m.id));
  const errors = entries
    .filter(([, id]) => !known.has(id))
    .map(([path]) => ({
      path,
      message: 'Choose an active member of your organisation',
      code: 'not_found',
    }));
  if (errors.length) {
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: 'Some fields are missing or invalid.',
      errors,
    });
  }
}

/** Prisma `select` that yields everything `toInviteeRef` needs. */
export const inviteeSelect = {
  select: {
    id: true,
    name: true,
    email: true,
    expiresAt: true,
    acceptedAt: true,
    revokedAt: true,
  },
} as const;

/**
 * Someone invited holding work until they join (ADR-040). Accepting hands the
 * work over and revoking frees it, so a link to an accepted or revoked
 * invitation is not shown.
 */
export function toInviteeRef(
  invitation: {
    id: string;
    name: string | null;
    email: string;
    expiresAt: Date;
    acceptedAt: Date | null;
    revokedAt: Date | null;
  } | null,
  now = new Date(),
): InviteeRef | null {
  if (!invitation || invitation.acceptedAt || invitation.revokedAt) return null;
  return {
    invitationId: invitation.id,
    name: invitation.name,
    email: invitation.email,
    expired: invitation.expiresAt <= now,
  };
}

/**
 * Checks that invitation ids given as owner or assignee are pending,
 * unexpired invitations of the current organisation (row-level security
 * hides other tenants' invitations, so theirs are rejected like unknown ones).
 */
export async function assertPendingInvitations(
  tx: TenantTransactionClient,
  fields: Record<string, string | null | undefined>,
): Promise<void> {
  const entries = Object.entries(fields).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  if (entries.length === 0) return;

  const found = await tx.invitation.findMany({
    where: {
      id: { in: entries.map(([, id]) => id) },
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });
  const known = new Set(found.map((i) => i.id));
  const errors = entries
    .filter(([, id]) => !known.has(id))
    .map(([path]) => ({
      path,
      message:
        'Choose someone whose invitation is still open, or invite them again',
      code: 'not_found',
    }));
  if (errors.length) {
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: 'Some fields are missing or invalid.',
      errors,
    });
  }
}

/** Prisma fields that yield everything `toLatestResponse` needs (slice 49a). */
export const responseSelect = {
  response: true,
  respondedAt: true,
  respondedBy: personSelect,
} as const;

export function toLatestResponse(row: {
  response: string | null;
  respondedAt: Date | null;
  respondedBy: {
    id: string;
    jobTitle: string | null;
    user: { name: string };
  } | null;
}): LatestResponse | null {
  if (!row.response || !row.respondedAt) return null;
  return {
    text: row.response,
    at: row.respondedAt.toISOString(),
    by: toPersonRef(row.respondedBy),
  };
}
