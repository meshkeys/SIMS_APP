import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type CreatedSubsidiary,
  type CreateSubsidiaryInput,
  GROUP_VIEW_ROLES,
  type GroupCompany,
  type GroupView,
} from '@sims/contracts';
import { isUniqueViolation } from '../../common/data/prisma-errors.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { DEFAULT_RULESET_CONFIG } from '../../domain/rulesets/ruleset-config.js';
import type {
  GroupRole,
  OrganisationStatus,
  Role,
  SubscriptionPlan,
  SubscriptionStatus,
} from '../../generated/prisma/enums.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  PrismaService,
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/auth-context.js';
import { FOUNDER_ROLES, randomSuffix, slugify } from '../auth/auth.service.js';
import { InvitationsService } from '../invitations/invitations.service.js';
import { LicenceService } from '../licensing/licence.service.js';

interface RelatedRow {
  organisation_id: string;
  name: string;
  slug: string;
  status: OrganisationStatus;
  relation: 'PARENT' | 'SUBSIDIARY';
  created_at: Date;
}

const notAParent = () =>
  new ConflictException({
    code: 'NOT_A_PARENT',
    message:
      'This company is a subsidiary. Only its parent company adds companies to the group.',
  });

const memberNotFound = () =>
  new NotFoundException({
    code: 'MEMBER_NOT_FOUND',
    message: 'That person is not an active member here.',
  });

const company = (row: RelatedRow): GroupCompany => ({
  id: row.organisation_id,
  name: row.name,
  slug: row.slug,
  status: row.status,
  createdAt: row.created_at.toISOString(),
});

/**
 * Groups of companies (ADR-069). A parent creates its subsidiaries; people it
 * gives a group role get a view-only GROUP membership in each, which the
 * sign-in token marks read-only. Subsidiaries learn only their parent, and
 * every write here happens inside the organisation it belongs to.
 */
@Injectable()
export class GroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly db: TenantPrismaService,
    private readonly licence: LicenceService,
    private readonly invitations: InvitationsService,
  ) {}

  async view(caller: AuthContext): Promise<GroupView> {
    const related = await this.related(caller.organisationId);
    const parent = related.find((row) => row.relation === 'PARENT');
    if (parent) {
      const viewers = await this.db.client.membership.findMany({
        where: { viaGroup: true, status: 'GROUP', groupRole: { not: null } },
        select: {
          id: true,
          jobTitle: true,
          groupRole: true,
          user: { select: { name: true, email: true } },
        },
        orderBy: [{ user: { name: 'asc' } }],
      });
      return {
        kind: 'SUBSIDIARY',
        parent: { id: parent.organisation_id, name: parent.name },
        viewers: viewers.map((m) => ({
          membershipId: m.id,
          name: m.user.name,
          email: m.user.email,
          jobTitle: m.jobTitle,
          groupRole: m.groupRole!,
        })),
      };
    }

    const members = await this.db.client.membership.findMany({
      where: { status: 'ACTIVE', viaGroup: false },
      select: {
        id: true,
        jobTitle: true,
        groupRole: true,
        user: { select: { name: true, email: true } },
      },
      orderBy: [{ user: { name: 'asc' } }],
    });
    return {
      kind: 'PARENT',
      subsidiaries: related
        .filter((row) => row.relation === 'SUBSIDIARY')
        .map(company),
      oversight: members
        .filter((m) => m.groupRole)
        .map((m) => ({
          membershipId: m.id,
          name: m.user.name,
          email: m.user.email,
          jobTitle: m.jobTitle,
          groupRole: m.groupRole!,
        })),
      candidates: members
        .filter((m) => !m.groupRole)
        .map((m) => ({
          membershipId: m.id,
          name: m.user.name,
          jobTitle: m.jobTitle,
        })),
    };
  }

  /**
   * Creates a subsidiary in the caller's group and invites its first
   * administrator. The caller is recorded in it as who set it up, without
   * access of their own.
   */
  async createSubsidiary(
    caller: AuthContext,
    input: CreateSubsidiaryInput,
  ): Promise<CreatedSubsidiary> {
    const related = await this.related(caller.organisationId);
    if (related.some((row) => row.relation === 'PARENT')) throw notAParent();
    await this.licence.assertRoomForOrganisation();
    await this.licence.assertRoomToInvite(input.adminEmail);

    const parent = await this.db.client.organisation.findUniqueOrThrow({
      where: { id: caller.organisationId },
      select: {
        name: true,
        subscription: { select: { plan: true, status: true, seats: true } },
      },
    });

    const organisationId = uuidv7();
    const setUpBy = uuidv7();
    let slug = slugify(input.organisationName);
    for (let attempt = 0; ; attempt++) {
      try {
        await TenantContext.run({ organisationId, membershipId: setUpBy }, () =>
          this.db.transaction(async (tx) => {
            await this.insertSubsidiary(tx, {
              caller,
              input,
              organisationId,
              setUpBy,
              slug,
              parentName: parent.name,
              subscription: parent.subscription,
            });
          }),
        );
        break;
      } catch (error) {
        if (isUniqueViolation(error, 'slug') && attempt < 4) {
          slug = `${slugify(input.organisationName).slice(0, 56)}-${randomSuffix()}`;
          continue;
        }
        throw error;
      }
    }

    await this.db.transaction((tx) =>
      recordAudit(tx, {
        action: 'SUBSIDIARY_CREATED',
        entityType: 'Organisation',
        entityId: organisationId,
        after: { name: input.organisationName, admin: input.adminEmail },
      }),
    );

    // Everyone with a group role sees the new company too, once it is set up.
    const people = await this.db.client.membership.findMany({
      where: { status: 'ACTIVE', viaGroup: false, groupRole: { not: null } },
      select: { userId: true, jobTitle: true, groupRole: true },
    });
    for (const person of people) {
      await this.giveView(
        organisationId,
        person.userId,
        person.groupRole!,
        person.jobTitle,
      );
    }

    // Its first administrator, invited as if by the person who set it up.
    const sent = await TenantContext.run(
      { organisationId, membershipId: setUpBy },
      () =>
        this.invitations.invite(
          {
            userId: caller.userId,
            organisationId,
            membershipId: setUpBy,
            roles: ['SYSTEM_ADMIN'],
            sessionId: caller.sessionId,
          },
          {
            email: input.adminEmail,
            name: input.adminName,
            roles: FOUNDER_ROLES,
            jobTitle: input.adminJobTitle,
          },
        ),
    );

    const group = await this.view(caller);
    const subsidiary =
      group.kind === 'PARENT'
        ? group.subsidiaries.find((s) => s.id === organisationId)
        : undefined;
    return {
      subsidiary: subsidiary!,
      emailDelivered: sent.emailDelivered,
      group,
    };
  }

  /** Gives someone here a group role (or takes it away), with their view of every subsidiary. */
  async setGroupRole(
    caller: AuthContext,
    membershipId: string,
    groupRole: GroupRole | null,
  ): Promise<GroupView> {
    const related = await this.related(caller.organisationId);
    if (related.some((row) => row.relation === 'PARENT')) throw notAParent();

    const target = await this.db.transaction(async (tx) => {
      const row = await tx.membership.findFirst({
        where: { id: membershipId, status: 'ACTIVE', viaGroup: false },
        select: { id: true, userId: true, jobTitle: true, groupRole: true },
      });
      if (!row) throw memberNotFound();
      if (row.groupRole !== groupRole) {
        await tx.membership.update({
          where: { id: row.id },
          data: { groupRole },
        });
        await recordAudit(tx, {
          action: 'GROUP_ROLE_CHANGED',
          entityType: 'Membership',
          entityId: row.id,
          before: { groupRole: row.groupRole },
          after: { groupRole },
        });
      }
      return row;
    });

    for (const row of related) {
      if (row.relation !== 'SUBSIDIARY') continue;
      if (groupRole) {
        await this.giveView(
          row.organisation_id,
          target.userId,
          groupRole,
          target.jobTitle,
        );
      } else {
        await this.endView(row.organisation_id, target.userId);
      }
    }
    return this.view(caller);
  }

  /**
   * Called when someone leaves the parent: their group role and their view
   * of every subsidiary end with it. Runs in the parent's tenant context.
   */
  async endGroupAccess(organisationId: string, userId: string): Promise<void> {
    const related = await this.related(organisationId);
    for (const row of related) {
      if (row.relation === 'SUBSIDIARY') {
        await this.endView(row.organisation_id, userId);
      }
    }
  }

  // ---------------------------------------------------------------------------

  /** The caller's own organisation's parent and subsidiaries. */
  private related(organisationId: string): Promise<RelatedRow[]> {
    return this.prisma.$queryRaw<RelatedRow[]>`
      SELECT organisation_id, name, slug, status, relation, created_at
      FROM sims_organisation_group(${organisationId}::uuid)`;
  }

  private async insertSubsidiary(
    tx: TenantTransactionClient,
    facts: {
      caller: AuthContext;
      input: CreateSubsidiaryInput;
      organisationId: string;
      setUpBy: string;
      slug: string;
      parentName: string;
      subscription: {
        plan: SubscriptionPlan;
        status: SubscriptionStatus;
        seats: number;
      } | null;
    },
  ): Promise<void> {
    const { caller, input, organisationId, setUpBy, slug } = facts;
    const now = new Date();
    await tx.organisation.create({
      data: {
        id: organisationId,
        name: input.organisationName,
        slug,
        sector: input.sector,
        country: input.country,
        currency: input.currency,
        timezone: input.timezone,
        status: 'ONBOARDING',
        onboardingStep: 1,
        parentId: caller.organisationId,
      },
    });
    // The same plan as the parent, where it has one.
    if (facts.subscription) {
      await tx.subscription.create({
        data: {
          id: uuidv7(),
          organisationId,
          plan: facts.subscription.plan,
          status: facts.subscription.status,
          seats: facts.subscription.seats,
        },
      });
    }
    // Who set it up: kept for the record, with no access (ADR-069).
    await tx.membership.create({
      data: {
        id: setUpBy,
        organisationId,
        userId: caller.userId,
        roles: ['SYSTEM_ADMIN'],
        jobTitle: `Set up from ${facts.parentName}`,
        status: 'DEACTIVATED',
        viaGroup: true,
      },
    });
    await tx.ruleset.create({
      data: {
        id: uuidv7(),
        organisationId,
        version: 1,
        status: 'ACTIVE',
        config: DEFAULT_RULESET_CONFIG,
        changeSummary: 'Default rules created when the company was set up',
        proposedById: setUpBy,
        approvedById: setUpBy,
        effectiveFrom: now,
      },
    });
    await recordAudit(tx, {
      action: 'ORGANISATION_CREATED',
      entityType: 'Organisation',
      entityId: organisationId,
      after: {
        name: input.organisationName,
        slug,
        parent: facts.parentName,
      },
    });
  }

  /** A view-only GROUP membership in one subsidiary; its own members are left as they are. */
  private giveView(
    organisationId: string,
    userId: string,
    groupRole: GroupRole,
    jobTitle: string | null,
  ): Promise<void> {
    const roles: Role[] = [...GROUP_VIEW_ROLES[groupRole]];
    return TenantContext.run({ organisationId }, () =>
      this.db.transaction(async (tx) => {
        const current = await tx.membership.findUnique({
          where: { organisationId_userId: { organisationId, userId } },
          select: { id: true, viaGroup: true, status: true, groupRole: true },
        });
        if (current && !current.viaGroup) return;
        if (current?.status === 'GROUP' && current.groupRole === groupRole) {
          return;
        }
        const id = current?.id ?? uuidv7();
        if (current) {
          await tx.membership.update({
            where: { id },
            data: { status: 'GROUP', roles, groupRole },
          });
        } else {
          await tx.membership.create({
            data: {
              id,
              organisationId,
              userId,
              roles,
              jobTitle,
              status: 'GROUP',
              groupRole,
              viaGroup: true,
            },
          });
        }
        await recordAudit(tx, {
          action: 'GROUP_VIEW_GIVEN',
          entityType: 'Membership',
          entityId: id,
          after: { groupRole },
        });
      }),
    );
  }

  private endView(organisationId: string, userId: string): Promise<void> {
    return TenantContext.run({ organisationId }, () =>
      this.db.transaction(async (tx) => {
        const current = await tx.membership.findUnique({
          where: { organisationId_userId: { organisationId, userId } },
          select: { id: true, viaGroup: true, status: true, groupRole: true },
        });
        if (!current?.viaGroup || current.status !== 'GROUP') return;
        await tx.membership.update({
          where: { id: current.id },
          data: { status: 'DEACTIVATED', groupRole: null },
        });
        await recordAudit(tx, {
          action: 'GROUP_VIEW_ENDED',
          entityType: 'Membership',
          entityId: current.id,
          before: { groupRole: current.groupRole },
        });
      }),
    );
  }
}
