import { readFile } from 'node:fs/promises';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  LicenceDetail,
  LicenceStatus,
  LicenceTerms as LicenceTermsView,
} from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import {
  decodeLicence,
  type LicenceProblem,
  type LicenceTerms,
} from '../../domain/licensing/licence-codec.js';
import {
  licenceStanding,
  utcDay,
} from '../../domain/licensing/licence-standing.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  PrismaService,
  TenantPrismaService,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/auth-context.js';

/** The public keys licences are checked with (overridden in tests). */
export const LICENCE_KEYS = Symbol('LICENCE_KEYS');

/** How long a looked-up licence is reused: the guard asks on every change. */
const CACHE_MS = 30_000;

interface Resolved {
  source: LicenceDetail['source'];
  terms: LicenceTerms | null;
  problem: LicenceProblem | null;
  startedAt: Date;
  installedAt: Date | null;
  installedBy: string | null;
}

interface Usage {
  users: number;
  organisations: number;
  pendingInvitations: number;
  userCounted: boolean;
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

const formatDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

const invalid = (problem: LicenceProblem) =>
  new UnprocessableEntityException({
    code: 'LICENCE_INVALID',
    message:
      problem === 'MALFORMED'
        ? 'This is not a SIMS licence. Paste the whole licence, from BEGIN SIMS LICENCE to END SIMS LICENCE, or choose the licence file.'
        : 'This licence could not be checked: it was changed after it was issued, or not issued for SIMS. Ask your SIMS supplier for a new copy.',
  });

/**
 * The install's licence (ADR-068): where it comes from, where it stands and
 * what it allows. One licence covers every organisation on the install.
 */
@Injectable()
export class LicenceService {
  private cache: { until: number; value: Promise<Resolved> } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly db: TenantPrismaService,
    @Inject(ENV) private readonly env: Env,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(LICENCE_KEYS)
    private readonly keys: Readonly<Record<string, string>>,
  ) {}

  async status(): Promise<LicenceStatus> {
    const resolved = await this.resolve();
    return this.standing(resolved);
  }

  async detail(): Promise<LicenceDetail> {
    const resolved = await this.resolve();
    const usage = await this.usage(null, null);
    return {
      ...this.standing(resolved),
      source: resolved.source,
      licence: resolved.terms ? termsView(resolved.terms) : null,
      problem: resolved.problem,
      trialStartedOn: utcDay(resolved.startedAt),
      installedAt: resolved.installedAt?.toISOString() ?? null,
      installedBy: resolved.installedBy,
      usage: {
        users: usage.users,
        pendingInvitations: usage.pendingInvitations,
        organisations: usage.organisations,
      },
      canInstall: resolved.source !== 'SERVER_SETTINGS',
    };
  }

  /** Checks and stores a licence pasted or uploaded in Administration. */
  async install(caller: AuthContext, text: string): Promise<LicenceDetail> {
    if (this.fromSettings()) {
      throw new ConflictException({
        code: 'LICENCE_FROM_SETTINGS',
        message:
          'This server’s settings provide the licence (SIMS_LICENCE or SIMS_LICENCE_FILE), so it is changed there, not here.',
      });
    }
    const decoded = decodeLicence(text, this.keys);
    if (!decoded.ok) throw invalid(decoded.problem);
    const { terms } = decoded;

    const usage = await this.usage(null, null);
    const tooSmall: string[] = [];
    if (terms.maxUsers !== null && usage.users > terms.maxUsers) {
      tooSmall.push(
        `${plural(terms.maxUsers, 'person', 'people')}, and ${usage.users} have access now`,
      );
    }
    if (
      terms.maxOrganisations !== null &&
      usage.organisations > terms.maxOrganisations
    ) {
      tooSmall.push(
        `${plural(terms.maxOrganisations, 'company', 'companies')}, and there are ${usage.organisations}`,
      );
    }
    if (tooSmall.length) {
      throw new ConflictException({
        code: 'LICENCE_TOO_SMALL',
        message: `This licence allows ${tooSmall.join('; it allows ')}. Deactivate people who no longer need access, or ask for a larger licence.`,
      });
    }

    const who = await this.prisma.user.findUnique({
      where: { id: caller.userId },
      select: { name: true, email: true },
    });
    const installedBy = who ? `${who.name} (${who.email})` : null;
    await this.db.transaction(async (tx) => {
      await tx.installation.upsert({
        where: { id: 1 },
        create: {
          id: 1,
          licence: text.trim(),
          licenceInstalledAt: this.clock.now(),
          licenceInstalledBy: installedBy,
        },
        update: {
          licence: text.trim(),
          licenceInstalledAt: this.clock.now(),
          licenceInstalledBy: installedBy,
        },
      });
      await recordAudit(tx, {
        // Kept in the installer's organisation; the licence covers the install.
        action: 'LICENCE_INSTALLED',
        entityType: 'Organisation',
        entityId: caller.organisationId,
        after: termsView(terms),
      });
    });
    this.cache = null;
    return this.detail();
  }

  /** Looks the licence up again on the next request (tests, and after a change). */
  forget(): void {
    this.cache = null;
  }

  /** Refuses a change while the install is read-only. */
  async assertWritable(): Promise<void> {
    const status = await this.status();
    if (!status.readOnly) return;
    throw new ForbiddenException({
      code: 'LICENCE_READ_ONLY',
      message: `SIMS is read-only because ${
        !status.trial
          ? `the licence ended on ${formatDay(status.endsOn!)}`
          : `the trial ended on ${formatDay(status.endsOn!)}`
      }. You can still see everything. A system administrator can install a licence in Administration → Licence.`,
    });
  }

  /**
   * Before inviting someone: is there a place for them? People who already
   * have access to any organisation on the install take no new place.
   */
  async assertRoomToInvite(email: string): Promise<void> {
    const terms = (await this.resolve()).terms;
    if (terms?.maxUsers == null) return;
    const user = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: { id: true },
    });
    const usage = await this.usage(user?.id ?? null, email);
    if (usage.userCounted) return;
    if (usage.users + usage.pendingInvitations >= terms.maxUsers) {
      throw this.userLimit(terms.maxUsers, usage.pendingInvitations > 0);
    }
  }

  /** Before someone joins or is given access back: is there a place for them? */
  async assertRoomToJoin(userId: string | null): Promise<void> {
    const terms = (await this.resolve()).terms;
    if (terms?.maxUsers == null) return;
    const usage = await this.usage(userId, null);
    if (usage.userCounted) return;
    if (usage.users >= terms.maxUsers) {
      throw this.userLimit(terms.maxUsers, false);
    }
  }

  /** Before a new organisation is created on the install (sign-up). */
  async assertRoomForOrganisation(): Promise<void> {
    const terms = (await this.resolve()).terms;
    if (!terms) return;
    const usage = await this.usage(null, null);
    if (
      terms.maxOrganisations !== null &&
      usage.organisations >= terms.maxOrganisations
    ) {
      throw new ConflictException({
        code: 'LICENCE_ORGANISATION_LIMIT',
        message: `This SIMS licence allows ${plural(terms.maxOrganisations, 'company', 'companies')}, and ${terms.maxOrganisations === 1 ? 'it is' : 'all are'} set up. Ask your SIMS supplier for a larger licence.`,
      });
    }
    if (
      terms.maxUsers !== null &&
      usage.users + usage.pendingInvitations >= terms.maxUsers
    ) {
      throw this.userLimit(terms.maxUsers, usage.pendingInvitations > 0);
    }
  }

  // ---------------------------------------------------------------------------

  private userLimit(max: number, pending: boolean) {
    return new ConflictException({
      code: 'LICENCE_USER_LIMIT',
      message: `Your SIMS licence allows ${plural(max, 'person', 'people')}, and every place is taken${
        pending ? ' or held by an invitation not yet accepted' : ''
      }. Deactivate someone who no longer needs access${
        pending ? ', withdraw an invitation' : ''
      }, or ask for a larger licence.`,
    });
  }

  private standing(resolved: Resolved): LicenceStatus {
    return {
      trial: !resolved.terms,
      ...licenceStanding(
        resolved.terms,
        utcDay(resolved.startedAt),
        utcDay(this.clock.now()),
      ),
    };
  }

  private fromSettings(): boolean {
    return Boolean(this.env.SIMS_LICENCE || this.env.SIMS_LICENCE_FILE);
  }

  private resolve(): Promise<Resolved> {
    const now = Date.now();
    if (this.cache && this.cache.until > now) return this.cache.value;
    const value = this.lookUp();
    this.cache = { until: now + CACHE_MS, value };
    // A failed look-up is not kept: the next request tries again.
    value.catch(() => {
      if (this.cache?.value === value) this.cache = null;
    });
    return value;
  }

  private async lookUp(): Promise<Resolved> {
    const row =
      (await this.prisma.installation.findUnique({ where: { id: 1 } })) ??
      (await this.prisma.installation.upsert({
        where: { id: 1 },
        create: { id: 1, startedAt: this.clock.now() },
        update: {},
      }));

    let source: Resolved['source'] = 'NONE';
    let text: string | null = null;
    if (this.fromSettings()) {
      source = 'SERVER_SETTINGS';
      text =
        this.env.SIMS_LICENCE ??
        (await readFile(this.env.SIMS_LICENCE_FILE!, 'utf8').catch(() => ''));
    } else if (row.licence) {
      source = 'ADMINISTRATION';
      text = row.licence;
    }

    let terms: LicenceTerms | null = null;
    let problem: LicenceProblem | null = null;
    if (text !== null) {
      const decoded = decodeLicence(text, this.keys);
      if (decoded.ok) terms = decoded.terms;
      else problem = decoded.problem;
    }
    return {
      source,
      terms,
      problem,
      startedAt: row.startedAt,
      installedAt: source === 'ADMINISTRATION' ? row.licenceInstalledAt : null,
      installedBy: source === 'ADMINISTRATION' ? row.licenceInstalledBy : null,
    };
  }

  private async usage(
    userId: string | null,
    email: string | null,
  ): Promise<Usage> {
    const [row] = await this.prisma.$queryRaw<
      {
        users: bigint;
        organisations: bigint;
        pending_invitations: bigint;
        user_counted: boolean;
      }[]
    >`SELECT users, organisations, pending_invitations, user_counted
      FROM sims_licence_usage(${userId}::uuid, ${email}::text)`;
    return {
      users: Number(row?.users ?? 0),
      organisations: Number(row?.organisations ?? 0),
      pendingInvitations: Number(row?.pending_invitations ?? 0),
      userCounted: Boolean(row?.user_counted),
    };
  }
}

function termsView(terms: LicenceTerms): LicenceTermsView {
  return {
    id: terms.id,
    licensee: terms.licensee,
    kind: terms.kind,
    maxUsers: terms.maxUsers,
    maxOrganisations: terms.maxOrganisations,
    issuedOn: terms.issuedOn,
    expiresOn: terms.expiresOn,
  };
}
