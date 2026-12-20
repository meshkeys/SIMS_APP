import {
  BadRequestException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PlanImportPreview, PlanImportResult } from '@sims/contracts';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { suggestInitiativeCode } from '../../domain/delivery/permissions.js';
import { REVIEWER_ROLES } from '../../domain/roles/roles.js';
import { nextElementCode } from '../../domain/strategy/element-codes.js';
import {
  type ImportContext,
  type ImportInput,
  type ImportPerson,
  type ImportRef,
  planImport,
} from '../../domain/strategy/plan-import.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import type { IncomingFile } from '../documents/documents.service.js';
import type { RequestedWork } from '../invitations/work-request-email.js';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import {
  buildImportTemplate,
  readImportWorkbook,
} from './plan-import-workbook.js';
import { PlansService } from './plans.service.js';

const toDate = (iso: string | null) =>
  iso ? new Date(`${iso}T00:00:00Z`) : null;

type WorkItem = Extract<RequestedWork, { kind: 'SEVERAL' }>['items'][number];

/**
 * Bulk set-up from a spreadsheet (ADR-041): a template to download, a
 * preview that changes nothing, and an import that adds every row at once
 * or nothing at all.
 */
@Injectable()
export class PlanImportService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly plans: PlansService,
    private readonly workRequests: WorkRequestsService,
  ) {}

  async template(): Promise<{ fileName: string; content: Buffer }> {
    const planId = await this.plans.currentPlanId();
    const [pillars, organisation] = await Promise.all([
      this.db.client.strategyElement.findMany({
        where: { planId, parentId: null },
        select: { title: true, description: true },
        orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      }),
      this.db.client.organisation.findUniqueOrThrow({
        where: { id: TenantContext.require().organisationId },
        select: { name: true },
      }),
    ]);
    return {
      fileName: 'SIMS bulk set-up template.xlsx',
      content: await buildImportTemplate(pillars, organisation.name),
    };
  }

  async preview(file: IncomingFile | undefined): Promise<PlanImportPreview> {
    const input = await this.read(file);
    const planId = await this.plans.currentPlanId();
    const context = await this.db.transaction((tx) => this.context(tx, planId));
    return planImport(input, context).preview;
  }

  async apply(
    caller: AuthContext,
    file: IncomingFile | undefined,
  ): Promise<PlanImportResult> {
    const input = await this.read(file);
    const planId = await this.plans.currentPlanId();
    const reviewed = caller.roles.some((role) =>
      (REVIEWER_ROLES as readonly string[]).includes(role),
    );
    const { organisationId } = TenantContext.require();
    const now = new Date();
    const requests = new Map<string, WorkItem[]>();
    const ask = (invitationId: string | null, item: WorkItem) => {
      if (!invitationId) return;
      requests.set(invitationId, [...(requests.get(invitationId) ?? []), item]);
    };

    const created = await this.db.transaction(
      async (tx) => {
        const context = await this.context(tx, planId);
        const { preview, operations } = planImport(input, context);
        if (preview.errors > 0) {
          throw new UnprocessableEntityException({
            code: 'IMPORT_HAS_ERRORS',
            message: `${preview.errors} ${preview.errors === 1 ? 'row has a problem' : 'rows have problems'}. Fix them and upload again; nothing was added.`,
          });
        }
        const levels = await tx.frameworkLevel.findMany({
          where: { planId, depth: { in: [1, 2] } },
        });
        const levelAt = (depth: number) =>
          levels.find((l) => l.depth === depth);
        const ids = new Map<string, string>(); // new row key → id
        const idOf = (ref: ImportRef) =>
          'existingId' in ref ? ref.existingId : ids.get(ref.newKey)!;

        // Codes and order continue from what each parent already has.
        const elements = await tx.strategyElement.findMany({
          where: { planId },
          select: {
            id: true,
            code: true,
            parentId: true,
            sortOrder: true,
            title: true,
          },
        });
        const children = new Map<
          string | null,
          { code: string; sortOrder: number }[]
        >();
        for (const e of elements)
          children.set(e.parentId, [...(children.get(e.parentId) ?? []), e]);
        const codeOf = new Map(elements.map((e) => [e.id, e.code]));
        const pillarTitleOf = new Map(
          elements.filter((e) => !e.parentId).map((e) => [e.id, e.title]),
        );
        const parentOf = new Map(elements.map((e) => [e.id, e.parentId]));

        const addElement = async (
          depth: number,
          parentId: string | null,
          row: { key: string; title: string; description: string | null },
          ownerId: string | null,
        ) => {
          const level = levelAt(depth)!;
          const siblings = children.get(parentId) ?? [];
          const code = nextElementCode({
            prefix: level.codePrefix ?? level.label.charAt(0).toUpperCase(),
            parentCode: parentId ? codeOf.get(parentId) : undefined,
            siblingCodes: siblings.map((s) => s.code),
          });
          const sortOrder = siblings.reduce(
            (max, s) => Math.max(max, s.sortOrder + 1),
            0,
          );
          const id = uuidv7();
          await tx.strategyElement.create({
            data: {
              id,
              organisationId,
              planId,
              levelId: level.id,
              parentId,
              code,
              title: row.title,
              description: row.description,
              ownerId,
              sortOrder,
            },
          });
          children.set(parentId, [...siblings, { code, sortOrder }]);
          codeOf.set(id, code);
          parentOf.set(id, parentId);
          if (!parentId) pillarTitleOf.set(id, row.title);
          ids.set(row.key, id);
        };

        for (const p of operations.pillars) await addElement(1, null, p, null);
        for (const o of operations.objectives)
          await addElement(2, idOf(o.pillar), o, o.ownerId);

        // Initiatives: drafts, coded from their pillar, e.g. OPE-003.
        const codes = (
          await tx.initiative.findMany({ select: { code: true } })
        ).map((i) => i.code);
        const initiativeInfo = new Map<
          string,
          { code: string; title: string }
        >();
        for (const i of operations.initiatives) {
          const objectiveId = idOf(i.objective);
          let top = objectiveId;
          while (parentOf.get(top)) top = parentOf.get(top)!;
          const code = suggestInitiativeCode(
            pillarTitleOf.get(top) ?? null,
            codes,
          );
          codes.push(code);
          const id = uuidv7();
          await tx.initiative.create({
            data: {
              id,
              organisationId,
              planId,
              code,
              title: i.title,
              ownerId: i.owner.memberId,
              ownerInvitationId: i.owner.invitationId,
              status: 'DRAFT',
              ...(reviewed
                ? { reviewedAt: now, reviewedById: caller.membershipId }
                : {}),
              baselineStart: toDate(i.start),
              baselineEnd: toDate(i.end),
              baselineBudget: i.budget,
            },
          });
          await tx.initiativeObjectiveLink.create({
            data: {
              organisationId,
              initiativeId: id,
              elementId: objectiveId,
              contributionWeight: 100,
              isPrimary: true,
            },
          });
          await recordAudit(tx, {
            action: 'INITIATIVE_DRAFTED',
            entityType: 'Initiative',
            entityId: id,
            after: { code, title: i.title, imported: true, reviewed },
          });
          ids.set(i.key, id);
          initiativeInfo.set(id, { code, title: i.title });
          ask(i.owner.invitationId, {
            kind: 'INITIATIVE',
            label: `${code} · ${i.title}`,
            dueDate: toDate(i.end),
          });
        }

        // Tasks go under the initiative's first milestone, made if missing.
        const targets = [
          ...new Set(operations.tasks.map((t) => idOf(t.initiative))),
        ];
        const existing = await tx.initiative.findMany({
          where: { id: { in: targets } },
          select: {
            id: true,
            code: true,
            title: true,
            baselineEnd: true,
            milestones: {
              select: { id: true },
              orderBy: [{ sortOrder: 'asc' }, { baselineDate: 'asc' }],
              take: 1,
            },
          },
        });
        const plan = await tx.strategicPlan.findUniqueOrThrow({
          where: { id: planId },
          select: { endDate: true },
        });
        const milestoneOf = new Map<string, string>();
        for (const initiative of existing) {
          initiativeInfo.set(initiative.id, initiative);
          if (initiative.milestones[0]) {
            milestoneOf.set(initiative.id, initiative.milestones[0].id);
            continue;
          }
          const dues = operations.tasks
            .filter((t) => idOf(t.initiative) === initiative.id && t.dueDate)
            .map((t) => t.dueDate!)
            .sort();
          const id = uuidv7();
          await tx.milestone.create({
            data: {
              id,
              organisationId,
              initiativeId: initiative.id,
              title: 'Delivery',
              weight: 100,
              baselineDate:
                initiative.baselineEnd ??
                toDate(dues.at(-1) ?? null) ??
                plan.endDate,
            },
          });
          milestoneOf.set(initiative.id, id);
        }
        for (const t of operations.tasks) {
          const initiativeId = idOf(t.initiative);
          await tx.task.create({
            data: {
              id: uuidv7(),
              organisationId,
              milestoneId: milestoneOf.get(initiativeId)!,
              title: t.title,
              assigneeId: t.owner.memberId,
              assigneeInvitationId: t.owner.invitationId,
              dueDate: toDate(t.dueDate),
            },
          });
          const initiative = initiativeInfo.get(initiativeId)!;
          ask(t.owner.invitationId, {
            kind: 'TASK',
            label: `${t.title} (${initiative.code} · ${initiative.title})`,
            dueDate: toDate(t.dueDate),
          });
        }

        const counts = {
          Pillars: operations.pillars.length,
          Objectives: operations.objectives.length,
          Initiatives: operations.initiatives.length,
          Tasks: operations.tasks.length,
        };
        await recordAudit(tx, {
          action: 'PLAN_IMPORTED',
          entityType: 'StrategicPlan',
          entityId: planId,
          after: { created: counts, skipped: preview.existing },
        });
        return counts;
      },
      { timeout: 120_000 },
    );

    // After commit: one email per person invited, listing all their work.
    let emailed = 0;
    for (const [invitationId, items] of requests) {
      const work: RequestedWork = { kind: 'SEVERAL', items };
      if (await this.workRequests.send(caller, invitationId, work)) emailed++;
    }
    return { created, emailed };
  }

  private async read(file: IncomingFile | undefined): Promise<ImportInput> {
    if (!file) {
      throw new BadRequestException({
        code: 'UPLOAD_INVALID',
        message: 'Choose the filled-in template to upload.',
      });
    }
    return readImportWorkbook(file.buffer);
  }

  /** What the plan already holds, and who can be named as an owner. */
  private async context(
    tx: TenantTransactionClient,
    planId: string,
  ): Promise<ImportContext> {
    const [levels, elements, initiatives, tasks, members, invitations] =
      await Promise.all([
        tx.frameworkLevel.findMany({
          where: { planId },
          select: { depth: true },
        }),
        tx.strategyElement.findMany({
          where: { planId, level: { depth: { in: [1, 2] } } },
          select: {
            id: true,
            code: true,
            title: true,
            parentId: true,
            level: { select: { depth: true } },
          },
        }),
        tx.initiative.findMany({
          where: { planId },
          select: { id: true, code: true, title: true },
        }),
        tx.task.findMany({
          where: { milestone: { initiative: { planId } } },
          select: {
            title: true,
            milestone: { select: { initiativeId: true } },
          },
        }),
        tx.membership.findMany({
          where: { status: 'ACTIVE' },
          select: { id: true, user: { select: { email: true, name: true } } },
        }),
        tx.invitation.findMany({
          where: {
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          select: { id: true, email: true, name: true },
        }),
      ]);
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
      hasObjectiveLevel: levels.some((l) => l.depth === 2),
      pillars: elements.filter((e) => e.level.depth === 1),
      objectives: elements
        .filter((e) => e.level.depth === 2 && e.parentId)
        .map((e) => ({ ...e, parentId: e.parentId! })),
      initiatives,
      tasks: tasks.map((t) => ({
        initiativeId: t.milestone.initiativeId,
        title: t.title,
      })),
      people,
    };
  }
}
