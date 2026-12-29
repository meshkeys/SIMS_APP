import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CreateBudgetLineInput,
  CreateResourceInput,
  DecideResourceInput,
  ProjectBudget,
  UpdateBudgetLineInput,
  UpdateResourceInput,
} from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate, toNumber } from '../../common/data/numbers.js';
import { isUniqueViolation } from '../../common/data/prisma-errors.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import {
  canSeeProject,
  isClosed,
} from '../../domain/projects/project-access.js';
import {
  budgetTotals,
  canEditBudget,
  canRequestFor,
  lineTotals,
  resourcePermissions,
} from '../../domain/projects/project-budget.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthContext } from '../auth/index.js';
import { toDate } from '../delivery/write-access.js';
import { alertResource } from '../alerts/raise-alerts.js';
import { personSelect, toPersonRef } from '../people/person.js';
import {
  alertDeciders,
  rerouteAndAlert,
  routeResourceRequest,
} from './resource-routing.js';

const budgetInclude = {
  workstreams: {
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, leadId: true },
  },
  tasks: { select: { assigneeId: true } },
  budgetLines: { orderBy: [{ sortOrder: 'asc' }, { category: 'asc' }] },
  resources: {
    orderBy: [{ createdAt: 'asc' }],
    include: {
      workstream: { select: { id: true, name: true } },
      budgetLine: { select: { id: true, category: true } },
      requestedBy: personSelect,
      decidedBy: personSelect,
      routedTo: personSelect,
    },
  },
} satisfies Prisma.ProjectInclude;
export type BudgetProject = Prisma.ProjectGetPayload<{
  include: typeof budgetInclude;
}>;

const notAllowed = (message: string) =>
  new ForbiddenException({ code: 'NOT_ALLOWED', message });
const projectClosed = () =>
  new ConflictException({
    code: 'PROJECT_CLOSED',
    message:
      'This project is completed or cancelled. Reopen it (set it back to Active) to change its budget or resources.',
  });

/** Loads a project with its money, if the caller may see it. */
export async function loadBudgetProject(
  db: Pick<TenantTransactionClient, 'project'>,
  caller: AuthContext,
  projectId: string,
): Promise<BudgetProject> {
  const project = await db.project.findUnique({
    where: { id: projectId },
    include: budgetInclude,
  });
  if (
    !project ||
    !canSeeProject(caller, {
      status: project.status,
      createdById: project.createdById,
      ownerId: project.ownerId,
      sponsorId: project.sponsorId,
      approverId: project.approverId,
      leadIds: project.workstreams.flatMap((w) => (w.leadId ? [w.leadId] : [])),
      assigneeIds: project.tasks.flatMap((t) =>
        t.assigneeId ? [t.assigneeId] : [],
      ),
    })
  )
    throw new NotFoundException({
      code: 'PROJECT_NOT_FOUND',
      message: 'Project not found.',
    });
  return project;
}

/**
 * A project's budget lines and the resources it needs (ADR-048). The owner
 * keeps the budget; the owner and workstream leads request resources; the
 * project's approver or the MD/CEO decides them (ADR-079).
 */
@Injectable()
export class ProjectBudgetService {
  constructor(
    private readonly db: TenantPrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async budget(caller: AuthContext, projectId: string): Promise<ProjectBudget> {
    const project = await this.db.transaction((tx) =>
      loadBudgetProject(tx, caller, projectId),
    );
    const organisation = await this.db.client.organisation.findUniqueOrThrow({
      where: { id: TenantContext.require().organisationId },
      select: { currency: true },
    });
    return this.view(caller, project, organisation.currency);
  }

  private view(
    caller: AuthContext,
    project: BudgetProject,
    currency: string,
  ): ProjectBudget {
    const today = toIsoDate(this.clock.now());
    const money = project.resources.map((r) => ({
      budgetLineId: r.budgetLineId,
      status: r.status,
      estimatedCost: toNumber(r.estimatedCost),
    }));
    const lines = project.budgetLines.map((l) => ({
      id: l.id,
      budgeted: toNumber(l.budgeted),
      spent: toNumber(l.spent),
    }));
    return {
      project: {
        id: project.id,
        code: project.code,
        name: project.name,
        status: project.status,
      },
      currency,
      totals: budgetTotals(lines, money),
      lines: project.budgetLines.map((l, index) => ({
        id: l.id,
        category: l.category,
        description: l.description,
        budgeted: lines[index]!.budgeted,
        spent: lines[index]!.spent,
        ...lineTotals(lines[index]!, money),
      })),
      resources: project.resources.map((r) => {
        const neededBy = toIsoDate(r.neededBy);
        return {
          id: r.id,
          name: r.name,
          type: r.type,
          quantity: r.quantity,
          estimatedCost: toNumber(r.estimatedCost),
          neededBy,
          justification: r.justification,
          status: r.status,
          workstream: r.workstream,
          budgetLine: r.budgetLine,
          requestedBy: toPersonRef(r.requestedBy),
          requestedAt: r.createdAt.toISOString(),
          decidedBy: toPersonRef(r.decidedBy),
          decidedAt: r.decidedAt?.toISOString() ?? null,
          decisionNote: r.decisionNote,
          securedAt: r.securedAt?.toISOString() ?? null,
          late:
            neededBy !== null &&
            neededBy < today &&
            r.status !== 'SECURED' &&
            r.status !== 'DECLINED',
          decider: deciderView(r),
          can: resourcePermissions(caller, project, r),
        };
      }),
      workstreams: project.workstreams
        .filter((w) => canRequestFor(caller, project, w))
        .map((w) => ({ id: w.id, name: w.name })),
      can: {
        editBudget: canEditBudget(caller, project),
        request:
          canRequestFor(caller, project, null) ||
          project.workstreams.some((w) => canRequestFor(caller, project, w)),
        decide: project.resources.some(
          (r) => resourcePermissions(caller, project, r).decide,
        ),
      },
    };
  }

  // ----------------------------------------------------------- budget lines

  async addLine(
    caller: AuthContext,
    projectId: string,
    input: CreateBudgetLineInput,
  ): Promise<ProjectBudget> {
    await this.db.transaction(async (tx) => {
      const project = await loadBudgetProject(tx, caller, projectId);
      this.assertBudget(caller, project);
      const id = uuidv7();
      try {
        await tx.projectBudgetLine.create({
          data: {
            id,
            organisationId: TenantContext.require().organisationId,
            projectId,
            category: input.category,
            description: input.description,
            budgeted: input.budgeted,
            spent: input.spent,
            sortOrder: project.budgetLines.length,
          },
        });
      } catch (error) {
        if (isUniqueViolation(error, 'category'))
          throw lineTaken(input.category);
        throw error;
      }
      await recordAudit(tx, {
        action: 'BUDGET_LINE_ADDED',
        entityType: 'ProjectBudgetLine',
        entityId: id,
        after: { project: project.code, ...input },
      });
      await this.reroute(tx, project.id);
    });
    return this.budget(caller, projectId);
  }

  async updateLine(
    caller: AuthContext,
    id: string,
    input: UpdateBudgetLineInput,
  ): Promise<ProjectBudget> {
    const projectId = await this.db.transaction(async (tx) => {
      const line = await tx.projectBudgetLine.findUnique({ where: { id } });
      if (!line) throw lineNotFound();
      const project = await loadBudgetProject(tx, caller, line.projectId);
      this.assertBudget(caller, project);
      try {
        await tx.projectBudgetLine.update({ where: { id }, data: input });
      } catch (error) {
        if (isUniqueViolation(error, 'category'))
          throw lineTaken(input.category ?? line.category);
        throw error;
      }
      await recordAudit(tx, {
        action: Object.keys(input).every((key) => key === 'spent')
          ? 'BUDGET_SPEND_RECORDED'
          : 'BUDGET_LINE_CHANGED',
        entityType: 'ProjectBudgetLine',
        entityId: id,
        before: {
          category: line.category,
          description: line.description,
          budgeted: line.budgeted.toString(),
          spent: line.spent.toString(),
        },
        after: input,
      });
      if (input.budgeted !== undefined) await this.reroute(tx, project.id);
      return project.id;
    });
    return this.budget(caller, projectId);
  }

  async removeLine(caller: AuthContext, id: string): Promise<ProjectBudget> {
    const projectId = await this.db.transaction(async (tx) => {
      const line = await tx.projectBudgetLine.findUnique({ where: { id } });
      if (!line) throw lineNotFound();
      const project = await loadBudgetProject(tx, caller, line.projectId);
      this.assertBudget(caller, project);
      await tx.projectBudgetLine.delete({ where: { id } });
      await recordAudit(tx, {
        action: 'BUDGET_LINE_REMOVED',
        entityType: 'ProjectBudgetLine',
        entityId: id,
        before: {
          project: project.code,
          category: line.category,
          budgeted: line.budgeted.toString(),
        },
      });
      await this.reroute(tx, project.id);
      return project.id;
    });
    return this.budget(caller, projectId);
  }

  /** Waiting requests follow the project's budget and cost to whoever decides them now. */
  private async reroute(tx: TenantTransactionClient, projectId: string) {
    await rerouteAndAlert(tx, projectId);
  }

  private assertBudget(caller: AuthContext, project: BudgetProject) {
    if (isClosed(project.status)) throw projectClosed();
    if (!canEditBudget(caller, project))
      throw notAllowed(
        'Only the Strategy Office and the project’s owner keep its budget.',
      );
  }

  // -------------------------------------------------------------- resources

  async request(
    caller: AuthContext,
    projectId: string,
    input: CreateResourceInput,
  ): Promise<ProjectBudget> {
    await this.db.transaction(async (tx) => {
      const project = await loadBudgetProject(tx, caller, projectId);
      const workstream = this.workstreamIn(project, input.workstreamId);
      this.lineIn(project, input.budgetLineId);
      if (isClosed(project.status)) throw projectClosed();
      if (!canRequestFor(caller, project, workstream))
        throw notAllowed(
          'Only the project’s owner, the Strategy Office and workstream leads (for their own workstream) request resources.',
        );
      const id = uuidv7();
      const route = await routeResourceRequest(tx, {
        approverId: project.approverId,
        requestedById: caller.membershipId,
        cost: input.estimatedCost,
        budget: budgetOf(project),
      });
      await tx.projectResource.create({
        data: {
          id,
          organisationId: TenantContext.require().organisationId,
          projectId,
          name: input.name,
          type: input.type,
          quantity: input.quantity,
          estimatedCost: input.estimatedCost,
          neededBy: toDate(input.neededBy),
          justification: input.justification,
          workstreamId: input.workstreamId,
          budgetLineId: input.budgetLineId,
          requestedById: caller.membershipId,
          ...route,
        },
      });
      await recordAudit(tx, {
        action: 'RESOURCE_REQUESTED',
        entityType: 'ProjectResource',
        entityId: id,
        after: { project: project.code, ...input, ...route },
      });
      await alertDeciders(tx, id, route, 'asked for it', caller.membershipId);
    });
    return this.budget(caller, projectId);
  }

  async update(
    caller: AuthContext,
    id: string,
    input: UpdateResourceInput,
  ): Promise<ProjectBudget> {
    const projectId = await this.db.transaction(async (tx) => {
      const { project, resource } = await this.findResource(tx, caller, id);
      const can = resourcePermissions(caller, project, resource);
      // Which budget line pays for it can change at any stage.
      const onlyLine = Object.keys(input).every(
        (key) => key === 'budgetLineId',
      );
      if (isClosed(project.status)) throw projectClosed();
      if (
        !can.edit &&
        !(onlyLine && (can.secure || canEditBudget(caller, project)))
      ) {
        if (resource.status !== 'REQUESTED')
          throw new ConflictException({
            code: 'RESOURCE_DECIDED',
            message:
              'This request has been decided. Withdraw it and request again to change it.',
          });
        throw notAllowed(
          'Only whoever requested it, the project’s owner and the Strategy Office change this request.',
        );
      }
      if (input.workstreamId !== undefined) {
        const workstream = this.workstreamIn(project, input.workstreamId);
        if (!canRequestFor(caller, project, workstream))
          throw notAllowed(
            'You can only request resources for your own workstream.',
          );
      }
      this.lineIn(project, input.budgetLineId ?? null);
      await tx.projectResource.update({
        where: { id },
        data: { ...input, neededBy: toDate(input.neededBy) },
      });
      await recordAudit(tx, {
        action: 'RESOURCE_CHANGED',
        entityType: 'ProjectResource',
        entityId: id,
        after: input,
      });
      // A new cost may take it past the approver's limit, or back within it.
      if (input.estimatedCost !== undefined) await this.reroute(tx, project.id);
      return project.id;
    });
    return this.budget(caller, projectId);
  }

  async remove(caller: AuthContext, id: string): Promise<ProjectBudget> {
    const projectId = await this.db.transaction(async (tx) => {
      const { project, resource } = await this.findResource(tx, caller, id);
      if (isClosed(project.status)) throw projectClosed();
      if (!resourcePermissions(caller, project, resource).remove)
        throw new ConflictException({
          code: 'RESOURCE_DECIDED',
          message:
            resource.status === 'REQUESTED'
              ? 'Only whoever requested it, the project’s owner and the Strategy Office withdraw this request.'
              : 'An approved or secured resource cannot be withdrawn.',
        });
      await tx.projectResource.delete({ where: { id } });
      await recordAudit(tx, {
        action: 'RESOURCE_WITHDRAWN',
        entityType: 'ProjectResource',
        entityId: id,
        before: {
          project: project.code,
          name: resource.name,
          status: resource.status,
        },
      });
      return project.id;
    });
    return this.budget(caller, projectId);
  }

  async decide(
    caller: AuthContext,
    id: string,
    input: DecideResourceInput,
  ): Promise<ProjectBudget> {
    const projectId = await this.db.transaction(async (tx) => {
      const { project, resource } = await this.findResource(tx, caller, id);
      if (isClosed(project.status)) throw projectClosed();
      if (resource.status !== 'REQUESTED')
        throw new ConflictException({
          code: 'RESOURCE_DECIDED',
          message: 'This request has already been decided.',
        });
      if (!resourcePermissions(caller, project, resource).decide)
        throw notAllowed(
          resource.requestedById === caller.membershipId
            ? 'You asked for this, so someone else decides it.'
            : `This request goes to ${deciderView(resource).label}.`,
        );
      await tx.projectResource.update({
        where: { id },
        data: {
          status: input.decision,
          decidedById: caller.membershipId,
          decidedAt: this.clock.now(),
          decisionNote: input.note,
        },
      });
      await recordAudit(tx, {
        action:
          input.decision === 'APPROVED'
            ? 'RESOURCE_APPROVED'
            : 'RESOURCE_DECLINED',
        entityType: 'ProjectResource',
        entityId: id,
        after: { project: project.code, name: resource.name, note: input.note },
      });
      await alertResource(
        tx,
        id,
        input.decision === 'APPROVED'
          ? 'approved it'
          : `declined it${input.note ? ` (${input.note.slice(0, 120)})` : ''}`,
        [resource.requestedById, project.ownerId],
      );
      return project.id;
    });
    return this.budget(caller, projectId);
  }

  async secure(caller: AuthContext, id: string): Promise<ProjectBudget> {
    const projectId = await this.db.transaction(async (tx) => {
      const { project, resource } = await this.findResource(tx, caller, id);
      if (isClosed(project.status)) throw projectClosed();
      if (!resourcePermissions(caller, project, resource).secure)
        throw new ConflictException({
          code:
            resource.status === 'APPROVED'
              ? 'NOT_ALLOWED'
              : 'RESOURCE_NOT_APPROVED',
          message:
            resource.status === 'APPROVED'
              ? 'Only whoever requested it, the project’s owner and the Strategy Office mark it secured.'
              : 'Only an approved request can be marked secured.',
        });
      await tx.projectResource.update({
        where: { id },
        data: { status: 'SECURED', securedAt: this.clock.now() },
      });
      await recordAudit(tx, {
        action: 'RESOURCE_SECURED',
        entityType: 'ProjectResource',
        entityId: id,
        after: { project: project.code, name: resource.name },
      });
      return project.id;
    });
    return this.budget(caller, projectId);
  }

  private async findResource(
    tx: TenantTransactionClient,
    caller: AuthContext,
    id: string,
  ) {
    const found = await tx.projectResource.findUnique({
      where: { id },
      select: { projectId: true },
    });
    if (!found)
      throw new NotFoundException({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Resource request not found.',
      });
    const project = await loadBudgetProject(tx, caller, found.projectId);
    const resource = project.resources.find((r) => r.id === id)!;
    return { project, resource };
  }

  private workstreamIn(project: BudgetProject, workstreamId: string | null) {
    if (!workstreamId) return null;
    const workstream = project.workstreams.find((w) => w.id === workstreamId);
    if (!workstream)
      throw new NotFoundException({
        code: 'WORKSTREAM_NOT_FOUND',
        message: 'That workstream is not part of this project.',
      });
    return workstream;
  }

  private lineIn(project: BudgetProject, budgetLineId: string | null) {
    if (budgetLineId && !project.budgetLines.some((l) => l.id === budgetLineId))
      throw lineNotFound();
  }
}

const lineNotFound = () =>
  new NotFoundException({
    code: 'BUDGET_LINE_NOT_FOUND',
    message: 'That budget line is not part of this project.',
  });
const lineTaken = (category: string) =>
  new ConflictException({
    code: 'BUDGET_LINE_EXISTS',
    message: `This project already has a budget line for ${category}.`,
  });

const budgetOf = (project: BudgetProject) =>
  project.budgetLines.reduce((sum, l) => sum + toNumber(l.budgeted), 0);

const LEVEL_LABEL = {
  CEO: 'MD/CEO',
  STRATEGY_OFFICE: 'Strategy Office',
} as const;

/** Who a request waits on, in words: "Ada Obi (ED Finance)", "MD/CEO". */
function deciderView(resource: {
  deciderLevel: string;
  deciderReason: string | null;
  routedTo: { jobTitle: string | null; user: { name: string } } | null;
}) {
  const level =
    resource.deciderLevel === 'APPROVER' && resource.routedTo
      ? ('APPROVER' as const)
      : resource.deciderLevel === 'STRATEGY_OFFICE'
        ? ('STRATEGY_OFFICE' as const)
        : ('CEO' as const);
  const person = resource.routedTo;
  return {
    level,
    label:
      level === 'APPROVER' && person
        ? person.jobTitle
          ? `${person.user.name} (${person.jobTitle})`
          : person.user.name
        : LEVEL_LABEL[level === 'APPROVER' ? 'CEO' : level],
    reason: resource.deciderReason,
  };
}
