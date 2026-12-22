import {
  BadRequestException,
  ConflictException,
  GoneException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  generateSecureToken,
  hashSecureToken,
} from '../../common/crypto/secure-token.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  PrismaService,
  TenantPrismaService,
} from '../../infrastructure/database/index.js';
import {
  MAILER,
  type Mailer,
  type MailMessage,
} from '../../infrastructure/mail/index.js';
import type { AuthContext } from './auth-context.js';
import { AuthDirectory } from './auth-directory.js';
import { hashPassword, verifyPassword } from './passwords.js';
import {
  passwordChangedEmail,
  passwordResetEmail,
} from './password-reset-email.js';
import type { ClientMeta } from './tokens/refresh-token.service.js';
import {
  ADMIN_PASSWORD_RESET_TTL_HOURS,
  type ChangePasswordInput,
  PASSWORD_RESET_TTL_MINUTES,
  type PasswordResetCompleteInput,
  type PasswordResetPreview,
  type PasswordResetRequestInput,
} from '@sims/contracts';

/** One new link per account per minute, on top of the per-IP limit. */
const RESEND_GAP_MS = 60_000;

/** The same shape as every other validation error, naming the field. */
const invalidField = (path: string, message: string) =>
  new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: 'Some fields are missing or invalid.',
    errors: [{ path, message, code: 'custom' }],
  });

const invalidLink = () =>
  new NotFoundException({
    code: 'RESET_LINK_INVALID',
    message: 'This password reset link is not valid.',
  });
const usedLink = () =>
  new GoneException({
    code: 'RESET_LINK_USED',
    message: 'This password reset link has already been used.',
  });
const expiredLink = () =>
  new GoneException({
    code: 'RESET_LINK_EXPIRED',
    message: 'This password reset link has expired. Ask for a new one.',
  });

/**
 * "Forgot password": an emailed, one-time link to choose a new password.
 *
 * - Asking never reveals whether an email has an account: the answer is the
 *   same, and the email is sent after answering.
 * - Only the SHA-256 hash of the link's secret is stored; a link works once,
 *   for PASSWORD_RESET_TTL_MINUTES, and asking again replaces it.
 * - Setting the password signs the account out everywhere and sends a
 *   confirmation email.
 *
 * Users and their tokens are global (not tenant data), so this uses the base
 * client, like the rest of the auth module.
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);
  private readonly appUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly db: TenantPrismaService,
    private readonly directory: AuthDirectory,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(ENV) env: Env,
  ) {
    this.appUrl = env.APP_URL.replace(/\/+$/, '');
  }

  async request(
    input: PasswordResetRequestInput,
    meta: ClientMeta,
  ): Promise<void> {
    const user = await this.directory.findUserByEmail(input.email);
    // No account, or one that signs in only with single sign-on: nothing to do,
    // and the caller cannot tell.
    if (!user?.passwordHash) return;

    const now = new Date();
    const recent = await this.prisma.passwordResetToken.findFirst({
      where: {
        userId: user.id,
        createdAt: { gt: new Date(now.getTime() - RESEND_GAP_MS) },
      },
      select: { id: true },
    });
    if (recent) return;

    const token = await this.issue(
      user.id,
      PASSWORD_RESET_TTL_MINUTES * 60_000,
      meta.ipAddress ?? null,
    );
    this.sendLater(user.email, 'reset link', {
      ...passwordResetEmail({
        name: user.name,
        resetUrl: this.resetUrl(token),
        validFor: `${PASSWORD_RESET_TTL_MINUTES} minutes`,
      }),
    });
  }

  /**
   * An administrator sends someone who cannot sign in a link (ADR-055). The
   * caller has already checked who may send it to whom. The link lasts longer
   * than a self-service one, since the person may not be at their desk.
   */
  async sendFor(
    user: { id: string; email: string; name: string },
    sentBy: { name: string; organisationName: string },
  ): Promise<void> {
    const recent = await this.prisma.passwordResetToken.findFirst({
      where: {
        userId: user.id,
        createdAt: { gt: new Date(Date.now() - RESEND_GAP_MS) },
      },
      select: { id: true },
    });
    if (recent) {
      throw new ConflictException({
        code: 'RESET_RECENTLY_SENT',
        message: `A link was sent to ${user.name} less than a minute ago. Ask them to check their inbox and junk folder.`,
      });
    }
    const token = await this.issue(
      user.id,
      ADMIN_PASSWORD_RESET_TTL_HOURS * 3_600_000,
      null,
    );
    this.sendLater(user.email, 'reset link', {
      ...passwordResetEmail({
        name: user.name,
        resetUrl: this.resetUrl(token),
        validFor: `${ADMIN_PASSWORD_RESET_TTL_HOURS} hours`,
        sentBy,
      }),
    });
  }

  /**
   * Changing the password while signed in. The current password proves it is
   * them; every other device is signed out, this one stays (ADR-055).
   */
  async change(caller: AuthContext, input: ChangePasswordInput): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: caller.userId },
      select: { email: true, name: true, passwordHash: true },
    });
    if (!user?.passwordHash) {
      throw new ConflictException({
        code: 'NO_PASSWORD',
        message:
          'Your account signs in with single sign-on, so it has no SIMS password to change.',
      });
    }
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw invalidField(
        'currentPassword',
        'This is not your current password. Check it, or sign out and use Forgot your password',
      );
    }
    if (await verifyPassword(user.passwordHash, input.newPassword)) {
      throw invalidField(
        'newPassword',
        'Choose a password different from your current one',
      );
    }
    const passwordHash = await hashPassword(input.newPassword);
    const now = new Date();

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: caller.userId },
        data: { passwordHash },
      }),
      // A reset link asked for earlier must not undo this change.
      this.prisma.passwordResetToken.deleteMany({
        where: { userId: caller.userId, usedAt: null },
      }),
      // Whoever knew the old password is signed out; this device stays.
      this.prisma.refreshToken.updateMany({
        where: {
          userId: caller.userId,
          revokedAt: null,
          familyId: { not: caller.sessionId },
        },
        data: { revokedAt: now },
      }),
    ]);
    await this.db.transaction((tx) =>
      recordAudit(tx, {
        action: 'USER_PASSWORD_CHANGED',
        entityType: 'User',
        entityId: caller.userId,
      }),
    );

    this.sendLater(user.email, 'password-changed notice', {
      ...passwordChangedEmail({
        name: user.name,
        changedAt: now,
        signInUrl: `${this.appUrl}/login`,
        thisDeviceKept: true,
      }),
    });
  }

  /** What the "choose a new password" page shows, if the link still works. */
  async check(token: string): Promise<PasswordResetPreview> {
    const link = await this.open(token);
    return {
      email: link.user.email,
      expiresAt: link.expiresAt.toISOString(),
    };
  }

  async complete(input: PasswordResetCompleteInput): Promise<void> {
    const link = await this.open(input.token);
    const passwordHash = await hashPassword(input.password);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      // Claiming the link and changing the password happen together, once.
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: link.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count === 0) throw usedLink();
      await tx.user.update({
        where: { id: link.userId },
        data: {
          passwordHash,
          // Opening the emailed link proves the address.
          emailVerifiedAt: link.user.emailVerifiedAt ?? now,
        },
      });
      await tx.passwordResetToken.deleteMany({
        where: { userId: link.userId, usedAt: null },
      });
      // Every session ends: whoever knew the old password is signed out.
      await tx.refreshToken.updateMany({
        where: { userId: link.userId, revokedAt: null },
        data: { revokedAt: now },
      });
    });

    this.logger.log(`Password reset for user ${link.userId}`);
    this.sendLater(link.user.email, 'password-changed notice', {
      ...passwordChangedEmail({
        name: link.user.name,
        changedAt: now,
        signInUrl: `${this.appUrl}/login`,
      }),
    });
  }

  // ---------------------------------------------------------------------------

  /** A new link, replacing any unused one: only the newest link works. */
  private async issue(
    userId: string,
    validMs: number,
    requestedIp: string | null,
  ): Promise<string> {
    const token = generateSecureToken();
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.deleteMany({
        where: { userId, usedAt: null },
      }),
      this.prisma.passwordResetToken.create({
        data: {
          id: uuidv7(),
          userId,
          tokenHash: hashSecureToken(token),
          expiresAt: new Date(Date.now() + validMs),
          requestedIp,
        },
      }),
    ]);
    return token;
  }

  private resetUrl(token: string) {
    return `${this.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  }

  private async open(token: string) {
    const link = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashSecureToken(token) },
      include: {
        user: {
          select: {
            email: true,
            name: true,
            emailVerifiedAt: true,
            passwordHash: true,
          },
        },
      },
    });
    if (!link || !link.user.passwordHash) throw invalidLink();
    if (link.usedAt) throw usedLink();
    if (link.expiresAt <= new Date()) throw expiredLink();
    return link;
  }

  /**
   * Sends without making the caller wait: the answer then takes the same
   * time whether or not an email goes out. A failure is logged; the person
   * can ask again.
   */
  private sendLater(
    to: string,
    what: string,
    message: Omit<MailMessage, 'to'>,
  ) {
    void this.mailer.send({ to, ...message }).catch((error: unknown) => {
      this.logger.warn(
        `Could not send the ${what}: ${(error as Error).message}`,
      );
    });
  }
}
