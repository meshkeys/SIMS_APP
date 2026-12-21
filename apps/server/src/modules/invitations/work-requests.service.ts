import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  generateSecureToken,
  hashSecureToken,
} from '../../common/crypto/secure-token.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { TenantPrismaService } from '../../infrastructure/database/index.js';
import { MAILER, type Mailer } from '../../infrastructure/mail/index.js';
import type { AuthContext } from '../auth/index.js';
import {
  type RequestedWork,
  requestedWorkTitle,
  workRequestEmail,
} from './work-request-email.js';

/** Same lifetime as an invitation link. */
const LINK_TTL_DAYS = 7;

/**
 * Tells someone invited, not joined yet, that work was given to them
 * (ADR-040). Their invitation gets a fresh link, valid for another week,
 * which goes out in the email; joining hands them the work.
 *
 * Called after the write that gave the work has committed: a failed email
 * never undoes it (the work waits; the invitation can be resent).
 */
@Injectable()
export class WorkRequestsService {
  private readonly logger = new Logger(WorkRequestsService.name);
  private readonly appUrl: string;

  constructor(
    private readonly db: TenantPrismaService,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(ENV) env: Env,
  ) {
    this.appUrl = env.APP_URL.replace(/\/+$/, '');
  }

  /** Returns false when the email could not be sent. */
  async send(
    caller: AuthContext,
    invitationId: string,
    work: RequestedWork,
    options: { reminder?: boolean } = {},
  ): Promise<boolean> {
    const token = generateSecureToken();
    try {
      const details = await this.db.transaction(async (tx) => {
        const invitation = await tx.invitation.update({
          where: { id: invitationId },
          data: {
            tokenHash: hashSecureToken(token),
            expiresAt: new Date(Date.now() + LINK_TTL_DAYS * 86_400_000),
          },
          select: {
            email: true,
            name: true,
            expiresAt: true,
            organisation: { select: { name: true, timezone: true } },
          },
        });
        const requester = await tx.membership.findUniqueOrThrow({
          where: { id: caller.membershipId },
          select: { user: { select: { name: true } } },
        });
        await tx.auditEvent.create({
          data: {
            id: uuidv7(),
            organisationId: caller.organisationId,
            actorId: caller.membershipId,
            action: 'WORK_REQUESTED',
            entityType: 'Invitation',
            entityId: invitationId,
            after: {
              email: invitation.email,
              kind: work.kind,
              title: requestedWorkTitle(work),
              ...(options.reminder ? { reminder: true } : {}),
            },
          },
        });
        return { invitation, requesterName: requester.user.name };
      });
      await this.mailer.send({
        to: details.invitation.email,
        ...workRequestEmail({
          organisationName: details.invitation.organisation.name,
          requesterName: details.requesterName,
          inviteeName: details.invitation.name,
          work,
          acceptUrl: `${this.appUrl}/accept-invitation?token=${encodeURIComponent(token)}`,
          expiresAt: details.invitation.expiresAt,
          timezone: details.invitation.organisation.timezone,
          reminder: options.reminder,
        }),
      });
      return true;
    } catch (error) {
      this.logger.warn(
        `Work given to invitation ${invitationId} but the email failed: ${(error as Error).message}`,
      );
      return false;
    }
  }
}
