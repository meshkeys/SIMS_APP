import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  ProjectImportPreview,
  ProjectImportResult,
} from '@sims/contracts';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import {
  canSeeProject,
  isClosed,
  projectPermissions,
} from '../../domain/projects/project-access.js';
import {
  type ProjectImportContext,
  projectImport,
} from '../../domain/projects/project-import.js';
import type {
  ImportPerson,
  SheetRow,
} from '../../domain/strategy/plan-import.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import { toDate } from '../delivery/write-access.js';
import type { IncomingFile } from '../documents/documents.service.js';
import type { RequestedWork } from '../invitations/work-request-email.js';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import {
  buildProjectTemplate,
  readProjectWorkbook,
} from './project-import-workbook.js';

type WorkItem = Extract<RequestedWork, { kind: 'SEVERAL' }>['items'][number];

/**
 * Bulk upload of a project's workstreams and tasks from one sheet
 * (ADR-046): a template, a preview that changes nothing, and an import that
 * adds every row at once or nothing.
 */
@Injectable()
export class ProjectImportService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly workRequests: WorkRequestsService,
  ) {}

  async template(
    caller: AuthContext,
    projectId: string,
  ): Promise<{ fileName: string; content: Buffer }> {
    const { project, departments } = await this.db.transaction(async (tx) => {
      const project = await this.planned(tx, caller, projectId);
      const departments = await tx.department.findMany({
        select: { name: true },
        orderBy: { name: 'asc' },
      });
      return { project, departments };
    });
    const content = await buildProjectTemplate({
      code: project.code,
      name: project.name,
      workstreams: project.workstreams.map((w) => ({
        name: w.name,
        leadEmail: w.lead?.user.email ?? null,
      })),
      departments: departments.map((d) => d.name),
    });
    return { fileName: `SIMS ${project.code} plan.xlsx`, content };
  }

  async preview(
    caller: AuthContext,
    projectId: string,
    file: IncomingFile | undefined,
  ): Promise<ProjectImportPreview> {
    const rows = await this.read(file);
    return this.db.transaction(async (tx) => {
      const project = await this.planned(tx, caller, projectId);
      return projectImport(rows, await this.context(tx, project)).preview;
    });
  }

  async apply(
    caller: AuthContext,
    projectId: string,
    file: IncomingFile | undefined,
  ): Promise<ProjectImportResult> {
    const rows = await this.read(file);
    const requests = new Map<string, WorkItem[]>();
    const created = await this.db.transaction(
      async (tx) => {
        const project = await this.planned(tx, caller, projectId);
        const { preview, operations } = projectImport(
          rows,
          await this.context(tx, project),
        );
        if (preview.errors > 0) {
          throw new UnprocessableEntityException({
            code: 'IMPORT_HAS_ERRORS',
            message: `${preview.errors} ${preview.errors === 1 ? 'row has a problem' : 'rows have problems'}. Fix them and upload again; nothing was added.`,
          });
        }
        const organisationId = TenantContext.require().organisationId;
        const newIds = new Map<string, string>();
        let order = project.workstreams.length;
        for (const w of operations.workstreams) {
          const id = uuidv7();
          newIds.set(w.key, id);
          await tx.projectWorkstream.create({
            data: {
              id,
              organisationId,
              projectId,
              name: w.name,
              departmentId: w.departmentId,
              leadId: w.leadId,
              sortOrder: order++,
            },
          });
        }
        const taskOrder = new Map(
          project.workstreams.map((w) => [w.id, w._count.tasks]),
        );
        for (const t of operations.tasks) {
          const workstreamId =
            'existingId' in t.workstream
              ? t.workstream.existingId
              : newIds.get(t.workstream.newKey)!;
          const sortOrder = taskOrder.get(workstreamId) ?? 0;
          taskOrder.set(workstreamId, sortOrder + 1);
          await tx.projectTask.create({
            data: {
              id: uuidv7(),
              organisationId,
              projectId,
              workstreamId,
              title: t.title,
              notes: t.notes,
              assigneeId: t.assignee.memberId,
              assigneeInvitationId: t.assignee.invitationId,
              startDate: toDate(t.startDate),
              dueDate: toDate(t.dueDate),
              isMilestone: t.isMilestone,
              sortOrder,
            },
          });
          if (t.assignee.invitationId) {
            const list = requests.get(t.assignee.invitationId) ?? [];
            list.push({
              kind: 'TASK',
              label: `${t.title} (${project.code} · ${project.name})`,
              dueDate: toDate(t.dueDate) ?? null,
            });
            requests.set(t.assignee.invitationId, list);
          }
        }
        const counts = {
          workstreams: operations.workstreams.length,
          tasks: operations.tasks.length,
        };
        await recordAudit(tx, {
          action: 'PROJECT_IMPORTED',
          entityType: 'Project',
          entityId: projectId,
          after: { created: counts, skipped: preview.existing },
        });
        return counts;
      },
      { timeout: 120_000 },
    );

    // After commit: one email per person invited, listing all their tasks.
    let emailed = 0;
    for (const [invitationId, items] of requests) {
      const work: RequestedWork = { kind: 'SEVERAL', items };
      if (await this.workRequests.send(caller, invitationId, work)) emailed++;
    }
    return { created, emailed };
  }

  private async read(file: IncomingFile | undefined): Promise<SheetRow[]> {
    if (!file) {
      throw new BadRequestException({
        code: 'UPLOAD_INVALID',
        message: 'Choose the filled-in template to upload.',
      });
    }
    return readProjectWorkbook(file.buffer);
  }

  /** The project, if the caller plans it (owner or Strategy Office). */
  private async planned(
    tx: TenantTransactionClient,
    caller: AuthContext,
    projectId: string,
  ) {
    const project = await tx.project.findUnique({
      where: { id: projectId },
      include: {
        workstreams: {
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          include: {
            lead: {
              select: {
                id: true,
                user: { select: { name: true, email: true } },
              },
            },
            _count: { select: { tasks: true } },
          },
        },
        tasks: {
          select: { assigneeId: true, workstreamId: true, title: true },
        },
      },
    });
    const facts = project && {
      status: project.status,
      createdById: project.createdById,
      ownerId: project.ownerId,
      sponsorId: project.sponsorId,
      leadIds: project.workstreams.flatMap((w) => (w.leadId ? [w.leadId] : [])),
      assigneeIds: project.tasks.flatMap((t) =>
        t.assigneeId ? [t.assigneeId] : [],
      ),
    };
    if (!project || !facts || !canSeeProject(caller, facts))
      throw new NotFoundException({
        code: 'PROJECT_NOT_FOUND',
        message: 'Project not found.',
      });
    if (isClosed(project.status) || !projectPermissions(caller, project).plan)
      throw new ForbiddenException({
        code: 'NOT_ALLOWED',
        message: isClosed(project.status)
          ? 'This project is completed or cancelled. Reopen it to add to its plan.'
          : 'Only the Strategy Office and the project’s owner upload its plan.',
      });
    return project;
  }

  private async context(
    tx: TenantTransactionClient,
    project: Awaited<ReturnType<ProjectImportService['planned']>>,
  ): Promise<ProjectImportContext> {
    // One after another: a transaction runs one query at a time.
    const departments = await tx.department.findMany({
      select: { id: true, name: true },
    });
    const members = await tx.membership.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, user: { select: { email: true, name: true } } },
    });
    const invitations = await tx.invitation.findMany({
      where: {
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, email: true, name: true },
    });
    const people = new Map<string, ImportPerson>();
    for (const i of invitations)
      people.set(i.email.toLowerCase(), {
        kind: 'INVITEE',
        id: i.id,
        name: i.name ?? i.email,
      });
    // Someone who has joined is always matched as a member.
    for (const m of members)
      people.set(m.user.email.toLowerCase(), {
        kind: 'MEMBER',
        id: m.id,
        name: m.user.name,
      });
    return {
      workstreams: project.workstreams.map((w) => ({
        id: w.id,
        name: w.name,
        leadId: w.leadId,
        leadName: w.lead?.user.name ?? null,
      })),
      tasks: project.tasks.map((t) => ({
        workstreamId: t.workstreamId,
        title: t.title,
      })),
      departments,
      people,
    };
  }
}
