import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { toNumber } from '../../common/data/numbers.js';
import type { Health, PlanStatus, Role } from '../../generated/prisma/enums.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  PrismaService,
  TenantContext,
  TenantPrismaService,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import { pickCurrentPlan } from './plans.service.js';
import type {
  GroupContribution,
  GroupObjectiveRef,
  GroupObjectives,
  LinkGroupObjectiveInput,
} from '@sims/contracts';

/** A row of sims_group_elements(): the parent's plans and their elements. */
interface GroupElementRow {
  organisation_id: string;
  organisation_name: string;
  plan_id: string;
  plan_name: string;
  plan_status: PlanStatus;
  plan_start: Date;
  plan_end: Date;
  element_id: string;
  parent_id: string | null;
  depth: number;
  level_label: string;
  code: string;
  title: string;
}

/** What Postgres returns for a numeric column. */
type Decimal = { toNumber(): number } | number | string;

/** A row of sims_group_contributions(): a subsidiary's linked element. */
interface ContributionRow {
  organisation_id: string;
  organisation_name: string;
  group_element_id: string;
  element_id: string;
  code: string;
  title: string;
  level_label: string;
  execution_score: Decimal | null;
  impact_score: Decimal | null;
  health: Health;
}

/** Who sets the links: a subsidiary's Strategy Office. */
const LINKER_ROLES: readonly Role[] = ['STRATEGY_OFFICE', 'SYSTEM_ADMIN'];
/** Who in a parent sees how each group objective is doing in its companies. */
const OVERSEER_ROLES: readonly Role[] = ['STRATEGY_OFFICE', 'CEO'];

const notASubsidiary = () =>
  new ConflictException({
    code: 'NOT_A_SUBSIDIARY',
    message:
      'Only a company in a group links its objectives to the group’s: this one has no parent company.',
  });

/**
 * Group objectives (slice 56c, ADR-075). A subsidiary may link any of its
 * strategy elements to an element of its parent's plan; the parent sees how
 * each of its elements is doing in the companies that link to it.
 *
 * Companies stay walled apart: what crosses the wall comes only from two
 * narrow SECURITY DEFINER functions, always called with the caller's own
 * organisation.
 */
@Injectable()
export class GroupObjectivesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly db: TenantPrismaService,
  ) {}

  /** The parent's current plan, for the subsidiary's Strategy Office to choose from. */
  async options(): Promise<GroupObjectives> {
    const rows = await this.currentGroupPlan();
    const first = rows[0];
    return {
      company: first
        ? { id: first.organisation_id, name: first.organisation_name }
        : null,
      plan: first ? { id: first.plan_id, name: first.plan_name } : null,
      elements: rows.map((row) => ({
        id: row.element_id,
        parentId: row.parent_id,
        depth: row.depth,
        levelLabel: row.level_label,
        code: row.code,
        title: row.title,
      })),
    };
  }

  /** Link one of this company's elements to a group element, or unlink it. */
  async link(elementId: string, input: LinkGroupObjectiveInput): Promise<void> {
    const { organisationId } = TenantContext.require();
    if (!(await this.isSubsidiary(organisationId))) throw notASubsidiary();
    const target = input.groupElementId
      ? (await this.currentGroupPlan()).find(
          (row) => row.element_id === input.groupElementId,
        )
      : null;
    if (input.groupElementId && !target)
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Some fields are missing or invalid.',
        errors: [
          {
            path: 'groupElementId',
            message: 'Choose an objective from the group’s current plan',
            code: 'custom',
          },
        ],
      });

    await this.db.transaction(async (tx) => {
      const element = await tx.strategyElement.findUnique({
        where: { id: elementId },
        select: { id: true, code: true, groupElementId: true },
      });
      if (!element)
        throw new NotFoundException({
          code: 'ELEMENT_NOT_FOUND',
          message: 'Strategy item not found.',
        });
      if (element.groupElementId === (input.groupElementId ?? null)) return;
      await tx.strategyElement.update({
        where: { id: elementId },
        data: { groupElementId: input.groupElementId },
      });
      await recordAudit(tx, {
        action: target ? 'GROUP_OBJECTIVE_LINKED' : 'GROUP_OBJECTIVE_UNLINKED',
        entityType: 'StrategyElement',
        entityId: elementId,
        before: { groupElementId: element.groupElementId },
        after: target
          ? {
              groupElementId: target.element_id,
              code: target.code,
              title: target.title,
              company: target.organisation_name,
            }
          : { groupElementId: null },
      });
    });
  }

  /** What an element's detail shows of the group. */
  async forElement(
    viewer: AuthContext,
    element: { id: string; groupElementId: string | null },
  ): Promise<{
    groupObjective: GroupObjectiveRef | null;
    canLinkGroupObjective: boolean;
    groupContributions: GroupContribution[] | null;
  }> {
    const related = await this.related(viewer.organisationId);
    const isSubsidiary = related.some((r) => r.relation === 'PARENT');
    const isParent = related.some((r) => r.relation === 'SUBSIDIARY');

    let groupObjective: GroupObjectiveRef | null = null;
    if (isSubsidiary && element.groupElementId) {
      const row = (await this.groupElements(viewer.organisationId)).find(
        (r) => r.element_id === element.groupElementId,
      );
      if (row)
        groupObjective = {
          id: row.element_id,
          code: row.code,
          title: row.title,
          levelLabel: row.level_label,
          companyName: row.organisation_name,
        };
    }

    const groupContributions =
      isParent && (await this.oversees(viewer))
        ? (await this.contributions(viewer.organisationId))
            .filter((row) => row.group_element_id === element.id)
            .map((row) => ({
              organisationId: row.organisation_id,
              organisationName: row.organisation_name,
              elementId: row.element_id,
              code: row.code,
              title: row.title,
              levelLabel: row.level_label,
              executionScore: toNumber(row.execution_score),
              impactScore: toNumber(row.impact_score),
              health: row.health,
            }))
        : null;

    return {
      groupObjective,
      canLinkGroupObjective:
        isSubsidiary &&
        !viewer.groupView &&
        viewer.roles.some((role) => LINKER_ROLES.includes(role)),
      groupContributions,
    };
  }

  /** People with a group role, and the parent's Strategy Office and MD/CEO. */
  private async oversees(viewer: AuthContext): Promise<boolean> {
    if (viewer.roles.some((role) => OVERSEER_ROLES.includes(role))) return true;
    const membership = await this.db.client.membership.findUnique({
      where: { id: viewer.membershipId },
      select: { groupRole: true },
    });
    return Boolean(membership?.groupRole);
  }

  /** The parent's current plan, elements top level first. */
  private async currentGroupPlan(): Promise<GroupElementRow[]> {
    const rows = await this.groupElements(
      TenantContext.require().organisationId,
    );
    const plans = new Map<
      string,
      { id: string; status: PlanStatus; startDate: Date; endDate: Date }
    >();
    for (const row of rows)
      plans.set(row.plan_id, {
        id: row.plan_id,
        status: row.plan_status,
        startDate: row.plan_start,
        endDate: row.plan_end,
      });
    const current = pickCurrentPlan([...plans.values()]);
    return rows.filter((row) => row.plan_id === current);
  }

  private async isSubsidiary(organisationId: string): Promise<boolean> {
    return (await this.related(organisationId)).some(
      (r) => r.relation === 'PARENT',
    );
  }

  private related(
    organisationId: string,
  ): Promise<{ relation: 'PARENT' | 'SUBSIDIARY' }[]> {
    return this.prisma.$queryRaw`
      SELECT relation FROM sims_organisation_group(${organisationId}::uuid)`;
  }

  private groupElements(organisationId: string): Promise<GroupElementRow[]> {
    return this.prisma.$queryRaw`
      SELECT * FROM sims_group_elements(${organisationId}::uuid)`;
  }

  private contributions(organisationId: string): Promise<ContributionRow[]> {
    return this.prisma.$queryRaw`
      SELECT * FROM sims_group_contributions(${organisationId}::uuid)`;
  }
}
