import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { SetResponseInput } from '@sims/contracts';
import {
  ALWAYS_PROJECT_CREATORS,
  type CreateProjectInput,
  CreateProjectTaskInput,
  CreateWorkstreamInput,
  type ProjectDetail,
  type ProjectList,
  type ProjectSettings,
  type ProjectSummary,
  type Role,
  type UpdateProjectInput,
  type UpdateProjectSettingsInput,
  type UpdateProjectTaskInput,
  type UpdateWorkstreamInput,
} from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate, toNumber } from '../../common/data/numbers.js';
import { budgetTotals } from '../../domain/projects/project-budget.js';
import { isUniqueViolation } from '../../common/data/prisma-errors.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import {
  canChangeTaskStatus,
  canCreateProject,
  canManageWorkstreamTasks,
  canSeeProject,
  isClosed,
  isProjectOffice,
  projectPermissions,
  seesAllProjects,
} from '../../domain/projects/project-access.js';
import {
  isOverdue,
  nextMilestone,
  progressOf,
  projectHealth,
  taskCounts,
} from '../../domain/projects/project-health.js';
import {
  dueDateMove,
  firstDueDateOf,
  movedDate,
} from '../../domain/delivery/due-date-move.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  alertProjectTask,
  changeWords,
  describeUpdate,
} from '../alerts/raise-alerts.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthContext } from '../auth/index.js';
import { responseData } from '../delivery/response-data.js';
import { invalidField, toDate } from '../delivery/write-access.js';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import {
  assertActiveMembers,
  assertPendingInvitations,
  inviteeSelect,
  personSelect,
  toInviteeRef,
  toPersonRef,
  toLatestResponse,
} from '../people/person.js';
import { rerouteAndAlert } from './resource-routing.js';

const projectNotFound = () =>
  new NotFoundException({
    code: 'PROJECT_NOT_FOUND',
    message: 'Project not found.',
  });
const notAllowed = (message: string) =>
  new ForbiddenException({ code: 'NOT_ALLOWED', message });
const projectClosed = () =>
  new ConflictException({
    code: 'PROJECT_CLOSED',
    message:
      'This project is completed or cancelled. Reopen it (set it back to Active) to change its plan.',
  });

/** Everything a project page shows, in one query. */
const projectInclude = {
  owner: personSelect,
  ownerInvitation: inviteeSelect,
  sponsor: personSelect,
  approver: personSelect,
  workstreams: {
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    include: {
      department: { select: { id: true, name: true } },
      lead: personSelect,
      tasks: {
        orderBy: [
          { sortOrder: 'asc' },
          { dueDate: { sort: 'asc', nulls: 'last' } },
          { id: 'asc' },
        ],
        include: {
          assignee: personSelect,
          assigneeInvitation: inviteeSelect,
          respondedBy: personSelect,
        },
      },
    },
  },
  budgetLines: { select: { id: true, budgeted: true, spent: true } },
  resources: {
    select: { status: true, estimatedCost: true, budgetLineId: true },
  },
} satisfies Prisma.ProjectInclude;
type LoadedProject = Prisma.ProjectGetPayload<{
  include: typeof projectInclude;
}>;

/** Lighter, for the list: no people on tasks. */
const summaryInclude = {
  owner: personSelect,
  ownerInvitation: inviteeSelect,
  sponsor: personSelect,
  approver: personSelect,
  _count: { select: { workstreams: true } },
  tasks: {
    select: { title: true, status: true, dueDate: true, isMilestone: true },
  },
  budgetLines: { select: { id: true, budgeted: true, spent: true } },
  resources: {
    select: { status: true, estimatedCost: true, budgetLineId: true },
  },
} satisfies Prisma.ProjectInclude;

type Money = Pick<LoadedProject, 'budgetLines' | 'resources'>;

/** Budget used, for the card; null until the project has a budget. */
const financeOf = (project: Money) => {
  const resources = project.resources.map((r) => ({
    budgetLineId: r.budgetLineId,
    status: r.status,
    estimatedCost: toNumber(r.estimatedCost),
  }));
  const totals = budgetTotals(
    project.budgetLines.map((l) => ({
      id: l.id,
      budgeted: toNumber(l.budgeted),
      spent: toNumber(l.spent),
    })),
    resources,
  );
  return {
    finance: project.budgetLines.length
      ? {
          budgeted: totals.budgeted,
          spent: totals.spent,
          committed: totals.committed,
          overBudget: totals.overBudget,
        }
      : null,
    resourcesWaiting: project.resources.filter((r) => r.status === 'REQUESTED')
      .length,
  };
};

const taskFacts = (
  tasks: {
    title: string;
    status: LoadedProject['workstreams'][number]['tasks'][number]['status'];
    dueDate: Date | null;
    isMilestone: boolean;
  }[],
) =>
  tasks.map((t) => ({
    title: t.title,
    status: t.status,
    dueDate: toIsoDate(t.dueDate),
    isMilestone: t.isMilestone,
  }));

/**
 * Projects (ADR-046): work outside the strategic plan, split into a
 * workstream per department or team, each with its lead and tasks.
 * The Strategy Office creates a project and gives it to an owner.
 */
@Injectable()
export class ProjectsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly workRequests: WorkRequestsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private today() {
    return toIsoDate(this.clock.now());
  }

  // ------------------------------------------------------------------ reads

  async list(caller: AuthContext): Promise<ProjectList> {
    const me = caller.membershipId;
    const rows = await this.db.client.project.findMany({
      where: seesAllProjects(caller)
        ? {}
        : {
            OR: [
              { ownerId: me },
              { sponsorId: me },
              { approverId: me },
              { createdById: me },
              { workstreams: { some: { leadId: me } } },
              { tasks: { some: { assigneeId: me } } },
            ],
          },
      include: summaryInclude,
      orderBy: { code: 'asc' },
    });
    const today = this.today();
    return {
      items: rows.map((row) =>
        this.summary(row, row._count.workstreams, taskFacts(row.tasks), today),
      ),
      can: {
        create: canCreateProject(caller, await this.creatorRoles()),
      },
    };
  }

  async detail(caller: AuthContext, id: string): Promise<ProjectDetail> {
    const project = await this.db.client.project.findUnique({
      where: { id },
      include: projectInclude,
    });
    if (!project || !canSeeProject(caller, this.facts(project)))
      throw projectNotFound();
    const creator = await this.db.client.membership.findUnique({
      where: { id: project.createdById },
      ...personSelect,
    });
    return this.toDetail(caller, project, toPersonRef(creator));
  }

  private facts(project: LoadedProject) {
    return {
      status: project.status,
      createdById: project.createdById,
      ownerId: project.ownerId,
      sponsorId: project.sponsorId,
      approverId: project.approverId,
      leadIds: project.workstreams.flatMap((w) => (w.leadId ? [w.leadId] : [])),
      assigneeIds: project.workstreams.flatMap((w) =>
        w.tasks.flatMap((t) => (t.assigneeId ? [t.assigneeId] : [])),
      ),
    };
  }

  private summary(
    project: Pick<
      LoadedProject,
      | 'id'
      | 'code'
      | 'name'
      | 'status'
      | 'startDate'
      | 'endDate'
      | 'owner'
      | 'ownerInvitation'
      | 'sponsor'
      | 'approver'
      | 'budgetLines'
      | 'resources'
    >,
    workstreams: number,
    tasks: ReturnType<typeof taskFacts>,
    today: string,
  ): ProjectSummary {
    const counts = taskCounts(tasks, today);
    const endDate = toIsoDate(project.endDate);
    return {
      id: project.id,
      code: project.code,
      name: project.name,
      status: project.status,
      health: projectHealth({
        status: project.status,
        endDate,
        tasks,
        today,
      }),
      progress: progressOf(counts),
      owner: toPersonRef(project.owner),
      ownerInvitee: toInviteeRef(project.ownerInvitation, this.clock.now()),
      sponsor: toPersonRef(project.sponsor),
      approver: toPersonRef(project.approver),
      startDate: toIsoDate(project.startDate),
      endDate,
      tasks: counts,
      workstreams,
      nextMilestone: nextMilestone(tasks),
      ...financeOf(project),
    };
  }

  private toDetail(
    caller: AuthContext,
    project: LoadedProject,
    createdBy: ProjectDetail['createdBy'],
  ): ProjectDetail {
    const today = this.today();
    const now = this.clock.now();
    const all = project.workstreams.flatMap((w) => w.tasks);
    const can = projectPermissions(caller, project);
    return {
      ...this.summary(
        project,
        project.workstreams.length,
        taskFacts(all),
        today,
      ),
      description: project.description,
      createdBy,
      createdAt: project.createdAt.toISOString(),
      workstreams: project.workstreams.map((w) => {
        const facts = taskFacts(w.tasks);
        const counts = taskCounts(facts, today);
        const manageTasks = canManageWorkstreamTasks(caller, project, w);
        return {
          id: w.id,
          name: w.name,
          department: w.department,
          lead: toPersonRef(w.lead),
          progress: progressOf(counts),
          counts,
          can: { edit: can.plan, manageTasks },
          tasks: w.tasks.map((t, index) => ({
            id: t.id,
            title: t.title,
            notes: t.notes,
            assignee: toPersonRef(t.assignee),
            invitee: toInviteeRef(t.assigneeInvitation, now),
            startDate: toIsoDate(t.startDate),
            dueDate: toIsoDate(t.dueDate),
            firstDueDate: toIsoDate(firstDueDateOf(t)),
            dueDateMoves: t.dueDateMoves,
            isMilestone: t.isMilestone,
            status: t.status,
            completedAt: t.completedAt?.toISOString() ?? null,
            overdue: isOverdue(facts[index]!, today),
            response: toLatestResponse(t),
            can: {
              edit: manageTasks,
              status: canChangeTaskStatus(caller, project, w, t),
            },
          })),
        };
      }),
      can,
    };
  }

  /** The project for a change, and what the caller may do to it. */
  private async loadForWrite(
    tx: TenantTransactionClient,
    caller: AuthContext,
    id: string,
  ) {
    const project = await tx.project.findUnique({
      where: { id },
      include: projectInclude,
    });
    if (!project || !canSeeProject(caller, this.facts(project)))
      throw projectNotFound();
    return { project, can: projectPermissions(caller, project) };
  }

  // --------------------------------------------------------------- projects

  async create(
    caller: AuthContext,
    input: CreateProjectInput,
  ): Promise<ProjectDetail> {
    const id = uuidv7();
    await this.db.transaction(async (tx) => {
      if (!canCreateProject(caller, await this.creatorRoles(tx)))
        throw notAllowed(
          'Your role may not create projects. The Strategy Office chooses who can (Administration → Projects).',
        );
      if (input.approverId && !isProjectOffice(caller))
        throw notAllowed(
          'Only the Strategy Office names who approves a project’s resources.',
        );
      // Someone other than the Strategy Office owns what they create,
      // unless they name an owner.
      const ownerId =
        input.ownerId ??
        (isProjectOffice(caller) || input.ownerInvitationId
          ? null
          : caller.membershipId);
      await assertActiveMembers(tx, {
        ownerId,
        sponsorId: input.sponsorId,
        approverId: input.approverId,
      });
      await assertPendingInvitations(tx, {
        ownerInvitationId: input.ownerInvitationId,
      });
      const code = await this.nextCode(tx);
      await tx.project.create({
        data: {
          id,
          organisationId: TenantContext.require().organisationId,
          code,
          name: input.name,
          description: input.description,
          ownerId,
          ownerInvitationId: input.ownerInvitationId,
          sponsorId: input.sponsorId,
          approverId: input.approverId,
          startDate: toDate(input.startDate),
          endDate: toDate(input.endDate),
          createdById: caller.membershipId,
        },
      });
      await recordAudit(tx, {
        action: 'PROJECT_CREATED',
        entityType: 'Project',
        entityId: id,
        after: { code, name: input.name },
      });
    });
    if (input.ownerInvitationId) await this.requestOwnership(caller, id);
    return this.detail(caller, id);
  }

  // --------------------------------------------------------------- settings

  /** The ticked roles; inside a transaction when one is given. */
  private async creatorRoles(tx?: TenantTransactionClient): Promise<Role[]> {
    const args = {
      where: { id: TenantContext.require().organisationId },
      select: { projectCreatorRoles: true },
    } as const;
    const o = tx
      ? await tx.organisation.findUniqueOrThrow(args)
      : await this.db.client.organisation.findUniqueOrThrow(args);
    return o.projectCreatorRoles;
  }

  async settings(): Promise<ProjectSettings> {
    const roles = await this.creatorRoles();
    return {
      creatorRoles: [...new Set<Role>([...ALWAYS_PROJECT_CREATORS, ...roles])],
      alwaysAllowed: [...ALWAYS_PROJECT_CREATORS],
    };
  }

  async updateSettings(
    input: UpdateProjectSettingsInput,
  ): Promise<ProjectSettings> {
    const { organisationId } = TenantContext.require();
    const roles = [
      ...new Set<Role>([...ALWAYS_PROJECT_CREATORS, ...input.creatorRoles]),
    ];
    await this.db.transaction(async (tx) => {
      const before = await this.creatorRoles(tx);
      await tx.organisation.update({
        where: { id: organisationId },
        data: { projectCreatorRoles: roles },
      });
      await recordAudit(tx, {
        action: 'PROJECT_SETTINGS_CHANGED',
        entityType: 'Organisation',
        entityId: organisationId,
        before: { creatorRoles: before },
        after: { creatorRoles: roles },
      });
    });
    return this.settings();
  }

  /** PRJ-001, PRJ-002…: one more than the highest so far. */
  private async nextCode(tx: TenantTransactionClient): Promise<string> {
    const codes = await tx.project.findMany({
      where: { code: { startsWith: 'PRJ-' } },
      select: { code: true },
    });
    const highest = codes.reduce((max, { code }) => {
      const n = Number(code.slice(4));
      return Number.isInteger(n) && n > max ? n : max;
    }, 0);
    return `PRJ-${String(highest + 1).padStart(3, '0')}`;
  }

  async update(
    caller: AuthContext,
    id: string,
    input: UpdateProjectInput,
  ): Promise<ProjectDetail> {
    let requested = false;
    await this.db.transaction(async (tx) => {
      const { project, can } = await this.loadForWrite(tx, caller, id);
      if (!can.edit)
        throw notAllowed(
          'Only the Strategy Office and the project’s owner can change it.',
        );
      const assigning = [
        'ownerId',
        'ownerInvitationId',
        'sponsorId',
        'approverId',
      ].some((key) => key in input);
      if (assigning && !can.assign)
        throw notAllowed(
          'Only the Strategy Office changes the owner, sponsor and approver.',
        );
      await assertActiveMembers(tx, {
        ownerId: input.ownerId,
        sponsorId: input.sponsorId,
        approverId: input.approverId,
      });
      await assertPendingInvitations(tx, {
        ownerInvitationId: input.ownerInvitationId,
      });
      const start =
        input.startDate !== undefined
          ? input.startDate
          : toIsoDate(project.startDate);
      const end =
        input.endDate !== undefined
          ? input.endDate
          : toIsoDate(project.endDate);
      if (start && end && end < start)
        throw invalidField(
          'endDate',
          'The end date must be on or after the start date',
        );
      requested =
        Boolean(input.ownerInvitationId) &&
        input.ownerInvitationId !== project.ownerInvitationId;
      await tx.project.update({
        where: { id },
        data: {
          ...input,
          ...(input.ownerId ? { ownerInvitationId: null } : {}),
          ...(input.ownerInvitationId ? { ownerId: null } : {}),
          startDate: toDate(input.startDate),
          endDate: toDate(input.endDate),
        },
      });
      await recordAudit(tx, {
        action:
          input.status && input.status !== project.status
            ? 'PROJECT_STATUS_CHANGED'
            : 'PROJECT_UPDATED',
        entityType: 'Project',
        entityId: id,
        before: Object.fromEntries(
          Object.keys(input).map((key) => [
            key,
            (project as Record<string, unknown>)[key],
          ]),
        ),
        after: input,
      });
      // Waiting resource requests go to the new approver (ADR-079).
      if (
        input.approverId !== undefined &&
        input.approverId !== project.approverId
      )
        await rerouteAndAlert(tx, id);
    });
    if (requested) await this.requestOwnership(caller, id);
    return this.detail(caller, id);
  }

  async remove(caller: AuthContext, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { project, can } = await this.loadForWrite(tx, caller, id);
      if (!can.remove)
        throw notAllowed('Only the Strategy Office deletes projects.');
      await tx.project.delete({ where: { id } });
      await recordAudit(tx, {
        action: 'PROJECT_DELETED',
        entityType: 'Project',
        entityId: id,
        before: {
          code: project.code,
          name: project.name,
          workstreams: project.workstreams.length,
          tasks: project.workstreams.reduce((n, w) => n + w.tasks.length, 0),
        },
      });
    });
  }

  // ------------------------------------------------------------ workstreams

  async addWorkstream(
    caller: AuthContext,
    projectId: string,
    input: CreateWorkstreamInput,
  ): Promise<ProjectDetail> {
    await this.db.transaction(async (tx) => {
      const { project, can } = await this.loadForWrite(tx, caller, projectId);
      this.assertPlan(project, can.plan);
      await assertActiveMembers(tx, { leadId: input.leadId });
      const department = input.departmentId
        ? await tx.department.findUnique({
            where: { id: input.departmentId },
            select: { id: true, name: true },
          })
        : null;
      if (input.departmentId && !department)
        throw new NotFoundException({
          code: 'DEPARTMENT_NOT_FOUND',
          message: 'Department not found.',
        });
      const name = input.name || department!.name;
      const id = uuidv7();
      try {
        await tx.projectWorkstream.create({
          data: {
            id,
            organisationId: TenantContext.require().organisationId,
            projectId,
            name,
            departmentId: department?.id ?? null,
            leadId: input.leadId,
            sortOrder: project.workstreams.length,
          },
        });
      } catch (error) {
        if (isUniqueViolation(error, 'name')) throw workstreamTaken(name);
        throw error;
      }
      await recordAudit(tx, {
        action: 'WORKSTREAM_ADDED',
        entityType: 'ProjectWorkstream',
        entityId: id,
        after: { project: project.code, name },
      });
    });
    return this.detail(caller, projectId);
  }

  async updateWorkstream(
    caller: AuthContext,
    id: string,
    input: UpdateWorkstreamInput,
  ): Promise<ProjectDetail> {
    const projectId = await this.db.transaction(async (tx) => {
      const workstream = await this.findWorkstream(tx, id);
      const { project, can } = await this.loadForWrite(
        tx,
        caller,
        workstream.projectId,
      );
      this.assertPlan(project, can.plan);
      await assertActiveMembers(tx, { leadId: input.leadId });
      try {
        await tx.projectWorkstream.update({ where: { id }, data: input });
      } catch (error) {
        if (isUniqueViolation(error, 'name'))
          throw workstreamTaken(input.name ?? workstream.name);
        throw error;
      }
      await recordAudit(tx, {
        action: 'WORKSTREAM_CHANGED',
        entityType: 'ProjectWorkstream',
        entityId: id,
        before: Object.fromEntries(
          Object.keys(input).map((key) => [
            key,
            (workstream as Record<string, unknown>)[key],
          ]),
        ),
        after: input,
      });
      return project.id;
    });
    return this.detail(caller, projectId);
  }

  async removeWorkstream(
    caller: AuthContext,
    id: string,
  ): Promise<ProjectDetail> {
    const projectId = await this.db.transaction(async (tx) => {
      const workstream = await this.findWorkstream(tx, id);
      const { project, can } = await this.loadForWrite(
        tx,
        caller,
        workstream.projectId,
      );
      this.assertPlan(project, can.plan);
      const tasks = await tx.projectTask.count({ where: { workstreamId: id } });
      if (tasks > 0)
        throw new ConflictException({
          code: 'WORKSTREAM_NOT_EMPTY',
          message: `${workstream.name} still has ${tasks === 1 ? '1 task' : `${tasks} tasks`}. Move or remove them first.`,
        });
      await tx.projectWorkstream.delete({ where: { id } });
      await recordAudit(tx, {
        action: 'WORKSTREAM_REMOVED',
        entityType: 'ProjectWorkstream',
        entityId: id,
        before: { project: project.code, name: workstream.name },
      });
      return project.id;
    });
    return this.detail(caller, projectId);
  }

  private async findWorkstream(tx: TenantTransactionClient, id: string) {
    const workstream = await tx.projectWorkstream.findUnique({ where: { id } });
    if (!workstream)
      throw new NotFoundException({
        code: 'WORKSTREAM_NOT_FOUND',
        message: 'Workstream not found.',
      });
    return workstream;
  }

  private assertPlan(project: LoadedProject, allowed: boolean) {
    if (isClosed(project.status)) throw projectClosed();
    if (!allowed)
      throw notAllowed(
        'Only the Strategy Office and the project’s owner can change its workstreams.',
      );
  }

  // ------------------------------------------------------------------ tasks

  async addTask(
    caller: AuthContext,
    projectId: string,
    input: CreateProjectTaskInput,
  ): Promise<ProjectDetail> {
    const id = uuidv7();
    await this.db.transaction(async (tx) => {
      const { project } = await this.loadForWrite(tx, caller, projectId);
      const workstream = this.workstreamIn(project, input.workstreamId);
      this.assertTasks(caller, project, workstream);
      await assertActiveMembers(tx, { assigneeId: input.assigneeId });
      await assertPendingInvitations(tx, {
        assigneeInvitationId: input.assigneeInvitationId,
      });
      await tx.projectTask.create({
        data: {
          id,
          organisationId: TenantContext.require().organisationId,
          projectId,
          workstreamId: workstream.id,
          title: input.title,
          notes: input.notes,
          assigneeId: input.assigneeId,
          assigneeInvitationId: input.assigneeInvitationId,
          startDate: toDate(input.startDate),
          dueDate: toDate(input.dueDate),
          isMilestone: input.isMilestone,
          sortOrder: workstream.tasks.length,
        },
      });
      await recordAudit(tx, {
        action: 'PROJECT_TASK_ADDED',
        entityType: 'ProjectTask',
        entityId: id,
        after: {
          project: project.code,
          workstream: workstream.name,
          title: input.title,
        },
      });
      await alertProjectTask(tx, id, changeWords.added());
    });
    if (input.assigneeInvitationId) await this.requestTask(caller, id);
    return this.detail(caller, projectId);
  }

  async updateTask(
    caller: AuthContext,
    id: string,
    input: UpdateProjectTaskInput,
  ): Promise<ProjectDetail> {
    let requested = false;
    const projectId = await this.db.transaction(async (tx) => {
      const task = await this.findTask(tx, id);
      const { project } = await this.loadForWrite(tx, caller, task.projectId);
      const workstream = this.workstreamIn(project, task.workstreamId);
      const statusOnly = Object.keys(input).every((key) => key === 'status');
      if (statusOnly) {
        if (isClosed(project.status)) throw projectClosed();
        if (!canChangeTaskStatus(caller, project, workstream, task))
          throw notAllowed(
            'Only the person it is given to, its workstream lead, the project’s owner and the Strategy Office can change this task.',
          );
      } else {
        this.assertTasks(caller, project, workstream);
        // Moving it: the caller must manage the workstream it goes to, too.
        if (input.workstreamId && input.workstreamId !== workstream.id)
          this.assertTasks(
            caller,
            project,
            this.workstreamIn(project, input.workstreamId),
          );
      }
      await assertActiveMembers(tx, { assigneeId: input.assigneeId });
      await assertPendingInvitations(tx, {
        assigneeInvitationId: input.assigneeInvitationId,
      });
      const start =
        input.startDate !== undefined
          ? input.startDate
          : toIsoDate(task.startDate);
      const due =
        input.dueDate !== undefined ? input.dueDate : toIsoDate(task.dueDate);
      if (start && due && due < start)
        throw invalidField(
          'dueDate',
          'The due date must be on or after the start date',
        );
      requested =
        Boolean(input.assigneeInvitationId) &&
        input.assigneeInvitationId !== task.assigneeInvitationId;
      const now = this.clock.now();
      const { dueDateReason, ...changes } = input;
      await tx.projectTask.update({
        where: { id },
        data: {
          ...changes,
          ...(input.assigneeId ? { assigneeInvitationId: null } : {}),
          ...(input.assigneeInvitationId ? { assigneeId: null } : {}),
          startDate: toDate(input.startDate),
          dueDate: toDate(input.dueDate),
          ...dueDateMove(task, toDate(input.dueDate), { followUp: true }),
          ...(input.status
            ? {
                completedAt:
                  input.status === 'DONE' ? (task.completedAt ?? now) : null,
              }
            : {}),
        },
      });
      await recordAudit(tx, {
        action:
          input.status === 'DONE' && task.status !== 'DONE'
            ? 'PROJECT_TASK_COMPLETED'
            : dueDateReason !== undefined || movedDate(task.dueDate, input)
              ? 'PROJECT_TASK_DUE_DATE_MOVED'
              : 'PROJECT_TASK_UPDATED',
        entityType: 'ProjectTask',
        entityId: id,
        before: Object.fromEntries(
          Object.keys(changes).map((key) => [
            key,
            (task as Record<string, unknown>)[key],
          ]),
        ),
        after: input,
      });
      const change = describeUpdate(task, input);
      if (change)
        // The holder it was taken from, and the part it left, hear too.
        await alertProjectTask(tx, id, change, [
          task.assigneeId,
          workstream.leadId,
        ]);
      return project.id;
    });
    if (requested) await this.requestTask(caller, id);
    return this.detail(caller, projectId);
  }

  /** A project task's latest response: whoever can change its status (slice 49a). */
  async setTaskResponse(
    caller: AuthContext,
    id: string,
    input: SetResponseInput,
  ): Promise<ProjectDetail> {
    const projectId = await this.db.transaction(async (tx) => {
      const task = await this.findTask(tx, id);
      const { project } = await this.loadForWrite(tx, caller, task.projectId);
      const workstream = this.workstreamIn(project, task.workstreamId);
      if (!canChangeTaskStatus(caller, project, workstream, task))
        throw notAllowed(
          'Only the person it is given to, its workstream lead, the project’s owner and the Strategy Office can respond on this task.',
        );
      await tx.projectTask.update({
        where: { id },
        data: responseData(caller, input, this.clock.now()),
      });
      await recordAudit(tx, {
        action: 'PROJECT_TASK_RESPONSE_WRITTEN',
        entityType: 'ProjectTask',
        entityId: id,
        before: { response: task.response },
        after: { response: input.response },
      });
      await alertProjectTask(tx, id, changeWords.response(input.response));
      return project.id;
    });
    return this.detail(caller, projectId);
  }

  async removeTask(caller: AuthContext, id: string): Promise<ProjectDetail> {
    const projectId = await this.db.transaction(async (tx) => {
      const task = await this.findTask(tx, id);
      const { project } = await this.loadForWrite(tx, caller, task.projectId);
      this.assertTasks(
        caller,
        project,
        this.workstreamIn(project, task.workstreamId),
      );
      await alertProjectTask(tx, id, changeWords.removed());
      await tx.projectTask.delete({ where: { id } });
      await recordAudit(tx, {
        action: 'PROJECT_TASK_REMOVED',
        entityType: 'ProjectTask',
        entityId: id,
        before: { project: project.code, title: task.title },
      });
      return project.id;
    });
    return this.detail(caller, projectId);
  }

  private async findTask(tx: TenantTransactionClient, id: string) {
    const task = await tx.projectTask.findUnique({ where: { id } });
    if (!task)
      throw new NotFoundException({
        code: 'PROJECT_TASK_NOT_FOUND',
        message: 'Task not found.',
      });
    return task;
  }

  /** A workstream of this project (any other answers 404). */
  private workstreamIn(project: LoadedProject, workstreamId: string) {
    const workstream = project.workstreams.find((w) => w.id === workstreamId);
    if (!workstream)
      throw new NotFoundException({
        code: 'WORKSTREAM_NOT_FOUND',
        message: 'That workstream is not part of this project.',
      });
    return workstream;
  }

  private assertTasks(
    caller: AuthContext,
    project: LoadedProject,
    workstream: { leadId: string | null; name: string },
  ) {
    if (isClosed(project.status)) throw projectClosed();
    if (!canManageWorkstreamTasks(caller, project, workstream))
      throw notAllowed(
        `Only ${workstream.name}’s lead, the project’s owner and the Strategy Office manage its tasks.`,
      );
  }

  // ------------------------------------------------- emails to the invited

  /** Tells someone invited, not joined yet, that a project is theirs (ADR-040). */
  private async requestOwnership(caller: AuthContext, id: string) {
    const project = await this.db.client.project.findUnique({
      where: { id },
      select: {
        code: true,
        name: true,
        endDate: true,
        ownerInvitationId: true,
      },
    });
    if (!project?.ownerInvitationId) return;
    await this.workRequests.send(caller, project.ownerInvitationId, {
      kind: 'PROJECT',
      code: project.code,
      title: project.name,
      dueDate: project.endDate,
    });
  }

  private async requestTask(caller: AuthContext, id: string) {
    const task = await this.db.client.projectTask.findUnique({
      where: { id },
      select: {
        title: true,
        dueDate: true,
        assigneeInvitationId: true,
        project: { select: { code: true, name: true } },
      },
    });
    if (!task?.assigneeInvitationId) return;
    await this.workRequests.send(caller, task.assigneeInvitationId, {
      kind: 'PROJECT_TASK',
      title: task.title,
      project: { code: task.project.code, title: task.project.name },
      dueDate: task.dueDate,
    });
  }
}

const workstreamTaken = (name: string) =>
  new ConflictException({
    code: 'WORKSTREAM_EXISTS',
    message: `This project already has a workstream called ${name}.`,
  });
