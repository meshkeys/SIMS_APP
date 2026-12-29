import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { toNumber } from '../../common/data/numbers.js';
import { isUniqueViolation } from '../../common/data/prisma-errors.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { canSeeInitiative } from '../../domain/access/initiative-visibility.js';
import { STRATEGY_EDITOR_ROLES } from '../../domain/roles/roles.js';
import { nextElementCode } from '../../domain/strategy/element-codes.js';
import type { Health, InitiativeStatus } from '../../generated/prisma/enums.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import { kpiTargetsInclude, toKpiSummary } from '../kpis/kpi-view.js';
import {
  assertActiveMembers,
  personSelect,
  toPersonRef,
} from '../people/person.js';
import { GroupObjectivesService } from './group-objectives.service.js';
import { PlansService } from './plans.service.js';
import type {
  CreateElementInput,
  ElementDetail,
  UpdateElementInput,
} from '@sims/contracts';

/** The Strategy Office and admins change everything; heads of unit, their own objectives. */
const isStrategyEditor = (caller: AuthContext) =>
  caller.roles.some((role) =>
    (STRATEGY_EDITOR_ROLES as readonly string[]).includes(role),
  );

const headsOfUnitOnly = (message: string) =>
  new ForbiddenException({ code: 'OBJECTIVES_ONLY', message });

/** What a head of unit may change on an objective they own. */
const OWNER_EDITABLE: readonly string[] = ['title', 'description'];

/** Initiatives in these states are not (or no longer) delivering, so they are not scored. */
const NOT_CONTRIBUTING: InitiativeStatus[] = ['DRAFT', 'PROPOSED', 'CANCELLED'];
/** Not delivering yet, but shown so they can be found (and drafts deleted). */
const PIPELINE: InitiativeStatus[] = ['DRAFT', 'PROPOSED'];

/** Linked initiatives, cancelled ones left out; strongest contribution first. */
const linksInclude = {
  where: { initiative: { status: { not: 'CANCELLED' as const } } },
  orderBy: [{ contributionWeight: 'desc' as const }],
  include: {
    initiative: {
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        reviewedAt: true,
        isSensitive: true,
        ownerId: true,
        sponsorId: true,
        benefitsOwnerId: true,
        calculatedHealth: true,
        healthOverride: true,
        verifiedProgress: true,
      },
    },
  },
};

/** What Prisma returns for a Decimal column. */
type Decimal = { toNumber(): number } | number | string;

interface LinkRow {
  contributionWeight: Decimal;
  isPrimary: boolean;
  initiative: {
    id: string;
    code: string;
    title: string;
    status: InitiativeStatus;
    reviewedAt: Date | null;
    isSensitive: boolean;
    ownerId: string | null;
    sponsorId: string | null;
    benefitsOwnerId: string | null;
    calculatedHealth: Health;
    healthOverride: Health | null;
    verifiedProgress: Decimal;
  };
}

/** Delivering work, the pipeline, and how many delivering ones the viewer may not see. */
function splitLinks(viewer: AuthContext, links: LinkRow[]) {
  const delivering = links.filter(
    (link) => !NOT_CONTRIBUTING.includes(link.initiative.status),
  );
  const visible = delivering.filter((link) =>
    canSeeInitiative(viewer, link.initiative),
  );
  return {
    contributors: visible.map((link) => ({
      initiativeId: link.initiative.id,
      code: link.initiative.code,
      title: link.initiative.title,
      status: link.initiative.status,
      toReview: link.initiative.reviewedAt === null,
      health:
        link.initiative.healthOverride ?? link.initiative.calculatedHealth,
      verifiedProgress: toNumber(link.initiative.verifiedProgress),
      contributionWeight: toNumber(link.contributionWeight),
      isPrimary: link.isPrimary,
    })),
    hiddenContributors: delivering.length - visible.length,
    pipeline: links
      .filter(
        (link) =>
          PIPELINE.includes(link.initiative.status) &&
          canSeeInitiative(viewer, link.initiative),
      )
      .map((link) => ({
        initiativeId: link.initiative.id,
        code: link.initiative.code,
        title: link.initiative.title,
        status: link.initiative.status,
        toReview: link.initiative.reviewedAt === null,
        isPrimary: link.isPrimary,
      })),
  };
}

const elementNotFound = () =>
  new NotFoundException({
    code: 'ELEMENT_NOT_FOUND',
    message: 'Strategy item not found.',
  });

const invalid = (path: string, message: string) =>
  new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: 'Some fields are missing or invalid.',
    errors: [{ path, message, code: 'custom' }],
  });

const codeTaken = (code: string) =>
  new ConflictException({
    code: 'CODE_TAKEN',
    message: `Another item in this plan already uses the code ${code}.`,
  });

@Injectable()
export class ElementsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly plans: PlansService,
    private readonly group: GroupObjectivesService,
  ) {}

  async detail(viewer: AuthContext, elementId: string): Promise<ElementDetail> {
    const db = this.db.client;
    const element = await db.strategyElement.findUnique({
      where: { id: elementId },
      include: {
        level: { select: { id: true, label: true, depth: true } },
        owner: personSelect,
        sponsor: personSelect,
        children: {
          orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
          select: {
            id: true,
            code: true,
            title: true,
            initiativeLinks: linksInclude,
          },
        },
        kpis: { orderBy: { code: 'asc' }, include: kpiTargetsInclude },
        initiativeLinks: linksInclude,
      },
    });
    if (!element) throw elementNotFound();

    const today = new Date();
    const own = splitLinks(viewer, element.initiativeLinks);

    return {
      id: element.id,
      planId: element.planId,
      code: element.code,
      title: element.title,
      description: element.description,
      depth: element.level.depth,
      level: { id: element.level.id, label: element.level.label },
      breadcrumb: await this.ancestors(element.parentId),
      owner: toPersonRef(element.owner),
      sponsor: toPersonRef(element.sponsor),
      executionScore: toNumber(element.executionScore),
      impactScore: toNumber(element.impactScore),
      health: element.health,
      kpis: element.kpis.map((kpi) => toKpiSummary(kpi, today)),
      ...own,
      ...(await this.group.forElement(viewer, element)),
      children: element.children.map((child) => ({
        id: child.id,
        code: child.code,
        title: child.title,
        ...splitLinks(viewer, child.initiativeLinks),
      })),
    };
  }

  async create(
    viewer: AuthContext,
    planId: string,
    input: CreateElementInput,
  ): Promise<ElementDetail> {
    const elementId = uuidv7();
    try {
      await this.db.transaction(async (tx) => {
        await this.plans.assertPlanExists(planId, tx);
        const parent = input.parentId
          ? await tx.strategyElement.findUnique({
              where: { id: input.parentId },
              select: {
                id: true,
                planId: true,
                code: true,
                title: true,
                level: { select: { depth: true } },
              },
            })
          : null;
        if (input.parentId && (!parent || parent.planId !== planId)) {
          throw invalid('parentId', 'Choose a parent from the same plan');
        }

        const depth = parent ? parent.level.depth + 1 : 1;
        const level = await tx.frameworkLevel.findUnique({
          where: { planId_depth: { planId, depth } },
        });
        if (!level) {
          throw invalid(
            'parentId',
            parent
              ? `There is no level below ${parent.code} ${parent.title}. Add one to the framework first.`
              : 'This plan has no levels yet.',
          );
        }
        // Pillars are the Board's; any head of unit adds objectives under
        // them, and owns what they add.
        const editor = isStrategyEditor(viewer);
        if (!editor) {
          if (!parent)
            throw headsOfUnitOnly(
              'Only the Strategy Office adds pillars. Add objectives under them.',
            );
          if (
            input.code !== undefined ||
            input.sponsorId != null ||
            (input.ownerId != null && input.ownerId !== viewer.membershipId)
          )
            throw headsOfUnitOnly(
              'You add objectives as their owner; the Strategy Office sets codes, sponsors and other owners.',
            );
        }
        const ownerId = editor ? input.ownerId : viewer.membershipId;
        await assertActiveMembers(tx, {
          ownerId,
          sponsorId: input.sponsorId,
        });

        const siblings = await tx.strategyElement.findMany({
          where: { planId, levelId: level.id, parentId: parent?.id ?? null },
          select: { code: true, sortOrder: true },
        });
        const code =
          input.code ??
          nextElementCode({
            prefix: level.codePrefix ?? level.label.charAt(0).toUpperCase(),
            parentCode: parent?.code,
            siblingCodes: siblings.map((sibling) => sibling.code),
          });

        await tx.strategyElement.create({
          data: {
            id: elementId,
            organisationId: TenantContext.require().organisationId,
            planId,
            levelId: level.id,
            parentId: parent?.id ?? null,
            code,
            title: input.title,
            description: input.description ?? null,
            ownerId: ownerId ?? null,
            sponsorId: input.sponsorId ?? null,
            sortOrder: siblings.reduce(
              (max, sibling) => Math.max(max, sibling.sortOrder + 1),
              0,
            ),
          },
        });
        await recordAudit(tx, {
          action: 'ELEMENT_CREATED',
          entityType: 'StrategyElement',
          entityId: elementId,
          after: {
            code,
            title: input.title,
            level: level.label,
            parentId: parent?.id ?? null,
          },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error, 'code')) throw codeTaken(input.code ?? '');
      throw error;
    }
    return this.detail(viewer, elementId);
  }

  async update(
    viewer: AuthContext,
    elementId: string,
    input: UpdateElementInput,
  ): Promise<ElementDetail> {
    try {
      await this.db.transaction(async (tx) => {
        const current = await tx.strategyElement.findUnique({
          where: { id: elementId },
          select: {
            id: true,
            planId: true,
            parentId: true,
            code: true,
            title: true,
            description: true,
            ownerId: true,
            sponsorId: true,
            sortOrder: true,
            level: { select: { depth: true } },
          },
        });
        if (!current) throw elementNotFound();
        if (!isStrategyEditor(viewer)) {
          assertOwnObjective(viewer, current);
          const other = Object.keys(input).find(
            (key) => !OWNER_EDITABLE.includes(key),
          );
          if (other)
            throw headsOfUnitOnly(
              'You can rename your objectives and change their description; the Strategy Office moves, renumbers and reassigns them.',
            );
        }

        if (input.parentId !== undefined) {
          if (current.level.depth === 1)
            throw invalid('parentId', 'Top-level items have no parent');
          const parent = await tx.strategyElement.findUnique({
            where: { id: input.parentId },
            select: { planId: true, level: { select: { depth: true } } },
          });
          if (
            !parent ||
            parent.planId !== current.planId ||
            parent.level.depth !== current.level.depth - 1
          ) {
            throw invalid(
              'parentId',
              'Choose a parent one level up in the same plan',
            );
          }
        }
        await assertActiveMembers(tx, {
          ownerId: input.ownerId,
          sponsorId: input.sponsorId,
        });

        await tx.strategyElement.update({
          where: { id: elementId },
          data: input,
        });
        const { level: _level, id: _id, planId: _planId, ...before } = current;
        await recordAudit(tx, {
          action: 'ELEMENT_UPDATED',
          entityType: 'StrategyElement',
          entityId: elementId,
          before: Object.fromEntries(
            Object.keys(input).map((key) => [
              key,
              before[key as keyof typeof before],
            ]),
          ),
          after: input,
        });
      });
    } catch (error) {
      if (isUniqueViolation(error, 'code')) throw codeTaken(input.code ?? '');
      throw error;
    }
    return this.detail(viewer, elementId);
  }

  /**
   * Deletes an element that holds nothing. Elements with children, KPIs or
   * linked initiatives are refused rather than silently cascading strategy data.
   */
  async remove(viewer: AuthContext, elementId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const element = await tx.strategyElement.findUnique({
        where: { id: elementId },
        select: {
          code: true,
          title: true,
          ownerId: true,
          level: { select: { depth: true } },
          _count: {
            select: { children: true, kpis: true, initiativeLinks: true },
          },
        },
      });
      if (!element) throw elementNotFound();
      if (!isStrategyEditor(viewer)) assertOwnObjective(viewer, element);
      const { children, kpis, initiativeLinks } = element._count;
      if (children + kpis + initiativeLinks > 0) {
        throw new ConflictException({
          code: 'ELEMENT_IN_USE',
          message: `${element.code} still has ${children} sub-item(s), ${kpis} KPI(s) and ${initiativeLinks} linked initiative(s). Move or remove them first.`,
        });
      }
      await tx.strategyElement.delete({ where: { id: elementId } });
      await recordAudit(tx, {
        action: 'ELEMENT_DELETED',
        entityType: 'StrategyElement',
        entityId: elementId,
        before: { code: element.code, title: element.title },
      });
    });
  }

  private async ancestors(
    parentId: string | null,
  ): Promise<ElementDetail['breadcrumb']> {
    const chain: ElementDetail['breadcrumb'] = [];
    // Depth is capped (≤ 10 levels), so this loop is short.
    for (let id = parentId; id;) {
      const node: {
        id: string;
        code: string;
        title: string;
        parentId: string | null;
        level: { label: string };
      } | null = await this.db.client.strategyElement.findUnique({
        where: { id },
        select: {
          id: true,
          code: true,
          title: true,
          parentId: true,
          level: { select: { label: true } },
        },
      });
      if (!node) break;
      chain.unshift({
        id: node.id,
        code: node.code,
        title: node.title,
        levelLabel: node.level.label,
      });
      id = node.parentId;
    }
    return chain;
  }
}

/** Heads of unit change only the objectives (never pillars) they own. */
function assertOwnObjective(
  viewer: AuthContext,
  element: { ownerId: string | null; level: { depth: number } },
): void {
  if (element.level.depth === 1)
    throw headsOfUnitOnly('Only the Strategy Office changes pillars.');
  if (element.ownerId !== viewer.membershipId)
    throw headsOfUnitOnly(
      'You can change only the objectives you own. Ask the Strategy Office or the owner.',
    );
}
