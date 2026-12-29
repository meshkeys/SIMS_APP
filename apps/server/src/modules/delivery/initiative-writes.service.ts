import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate } from '../../common/data/numbers.js';
import { isUniqueViolation } from '../../common/data/prisma-errors.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import {
  activationGaps,
  allowedTransitions,
  canTransition,
  mayMakeTransition,
  isBaselineLocked,
  transitionNeedsReason,
} from '../../domain/delivery/lifecycle.js';
import {
  deniedFields,
  OFFICE_DATE_FIELDS,
  suggestInitiativeCode,
} from '../../domain/delivery/permissions.js';
import { REVIEWER_ROLES } from '../../domain/roles/roles.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import { alertInitiative, changeWords } from '../alerts/raise-alerts.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import {
  assertActiveMembers,
  assertPendingInvitations,
} from '../people/person.js';
import { PlansService } from '../strategy/plans.service.js';
import { HealthRecalculationService } from './health-recalculation.service.js';
import { InitiativesService } from './initiatives.service.js';
import {
  assertDepartmentExists,
  baselineLocked,
  invalidField,
  loadForWrite,
  toDate,
} from './write-access.js';
import type {
  CreateInitiativeInput,
  InitiativeDetail,
  ObjectivesInput,
  StatusChangeInput,
  UpdateInitiativeInput,
} from '@sims/contracts';

const BASELINE_FIELDS = ['baselineStart', 'baselineEnd', 'baselineBudget'];

@Injectable()
export class InitiativeWritesService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly plans: PlansService,
    private readonly initiatives: InitiativesService,
    private readonly recalculation: HealthRecalculationService,
    private readonly workRequests: WorkRequestsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Emails someone invited, not joined yet, that an initiative is theirs to
   * own once they join (ADR-040). After the write has committed.
   */
  private async requestOwnership(caller: AuthContext, id: string) {
    const initiative = await this.db.client.initiative.findUnique({
      where: { id },
      select: {
        code: true,
        title: true,
        baselineEnd: true,
        ownerInvitationId: true,
      },
    });
    if (!initiative?.ownerInvitationId) return;
    await this.workRequests.send(caller, initiative.ownerInvitationId, {
      kind: 'INITIATIVE',
      code: initiative.code,
      title: initiative.title,
      dueDate: initiative.baselineEnd,
    });
  }

  /**
   * Proposes (or, for the Strategy Office, drafts) an initiative. A proposer
   * who is not in the Strategy Office becomes its owner unless one is named.
   */
  async create(
    caller: AuthContext,
    input: CreateInitiativeInput,
  ): Promise<InitiativeDetail> {
    const planId = input.planId ?? (await this.plans.currentPlanId());
    const id = uuidv7();
    const isOffice =
      caller.roles.includes('STRATEGY_OFFICE') ||
      caller.roles.includes('SYSTEM_ADMIN');
    // Someone invited can be named owner-to-be; they own it on joining.
    const ownerId =
      input.ownerId ??
      (isOffice || input.ownerInvitationId ? null : caller.membershipId);
    // No approval step: what a reviewer adds is reviewed as it is added;
    // anyone else's shows "to be reviewed" while the work goes ahead.
    const reviewed = isReviewer(caller);

    try {
      await this.db.transaction(async (tx) => {
        await this.plans.assertPlanExists(planId, tx);
        await this.assertObjectives(tx, planId, input.objectives);
        await assertActiveMembers(tx, {
          ownerId,
          sponsorId: input.sponsorId,
          benefitsOwnerId: input.benefitsOwnerId,
        });
        await assertPendingInvitations(tx, {
          ownerInvitationId: input.ownerInvitationId,
        });
        await assertDepartmentExists(tx, input.departmentId);

        const code =
          input.code ?? (await this.suggestCode(tx, input.objectives));
        const { organisationId } = TenantContext.require();
        await tx.initiative.create({
          data: {
            id,
            organisationId,
            planId,
            code,
            title: input.title,
            description: input.description ?? null,
            businessCase: input.businessCase ?? null,
            scope: input.scope ?? null,
            ownerId,
            ownerInvitationId: input.ownerInvitationId,
            sponsorId: input.sponsorId,
            benefitsOwnerId: input.benefitsOwnerId,
            departmentId: input.departmentId,
            priority: input.priority,
            isSensitive: input.isSensitive,
            status: input.status,
            ...(reviewed
              ? {
                  reviewedAt: this.clock.now(),
                  reviewedById: caller.membershipId,
                }
              : {}),
            baselineStart: toDate(input.baselineStart),
            baselineEnd: toDate(input.baselineEnd),
            baselineBudget: input.baselineBudget,
          },
        });
        await tx.initiativeObjectiveLink.createMany({
          data: input.objectives.map((link) => ({
            organisationId,
            initiativeId: id,
            elementId: link.elementId,
            contributionWeight: link.weight,
            isPrimary: link.isPrimary,
          })),
        });
        await recordAudit(tx, {
          action: 'INITIATIVE_DRAFTED',
          entityType: 'Initiative',
          entityId: id,
          after: {
            code,
            title: input.title,
            objectives: input.objectives,
            reviewed,
          },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error, 'code')) {
        throw new ConflictException({
          code: 'CODE_TAKEN',
          message: `Another initiative already uses the code ${input.code}.`,
        });
      }
      throw error;
    }
    if (input.ownerInvitationId) await this.requestOwnership(caller, id);
    return this.initiatives.detail(caller, id);
  }

  async update(
    caller: AuthContext,
    id: string,
    { datesReason, ...input }: UpdateInitiativeInput,
  ): Promise<InitiativeDetail> {
    let requested = false;
    await this.db.transaction(async (tx) => {
      const { initiative, relation } = await loadForWrite(tx, caller, id);
      const changed = Object.keys(input);
      const denied = deniedFields(relation, initiative.status, changed);
      const notPermitted = denied.filter((d) => d.reason === 'NOT_PERMITTED');
      if (notPermitted.length) {
        throw new ForbiddenException({
          code: 'FIELDS_NOT_PERMITTED',
          message: 'You cannot change some of these fields.',
          errors: notPermitted.map((d) => ({
            path: d.field,
            message: 'Not permitted for your role',
            code: 'forbidden',
          })),
        });
      }
      if (denied.length) throw baselineLocked();
      // The Strategy Office moving a locked initiative's dates says why (slice 56g).
      const movesLockedDates =
        isBaselineLocked(initiative.status) &&
        OFFICE_DATE_FIELDS.some(
          (field) =>
            field in input &&
            (input as Record<string, string | null>)[field] !==
              toIsoDate(
                field === 'baselineStart'
                  ? initiative.baselineStart
                  : initiative.baselineEnd,
              ),
        );
      if (movesLockedDates && !datesReason)
        throw invalidField('datesReason', 'Say why the dates are moving');

      const start =
        input.baselineStart !== undefined
          ? input.baselineStart
          : toIsoDate(initiative.baselineStart);
      const end =
        input.baselineEnd !== undefined
          ? input.baselineEnd
          : toIsoDate(initiative.baselineEnd);
      if (start && end && end < start)
        throw invalidField(
          'baselineEnd',
          'The end date must be on or after the start date',
        );

      await assertActiveMembers(tx, {
        ownerId: input.ownerId,
        sponsorId: input.sponsorId,
        benefitsOwnerId: input.benefitsOwnerId,
      });
      await assertPendingInvitations(tx, {
        ownerInvitationId: input.ownerInvitationId,
      });
      await assertDepartmentExists(tx, input.departmentId);

      const before = await tx.initiative.findUniqueOrThrow({ where: { id } });
      requested =
        Boolean(input.ownerInvitationId) &&
        input.ownerInvitationId !== before.ownerInvitationId;
      await tx.initiative.update({
        where: { id },
        data: {
          ...input,
          // A member or someone invited, never both.
          ...(input.ownerId ? { ownerInvitationId: null } : {}),
          ...(input.ownerInvitationId ? { ownerId: null } : {}),
          baselineStart: toDate(input.baselineStart),
          baselineEnd: toDate(input.baselineEnd),
          forecastEnd: toDate(input.forecastEnd),
        },
      });
      const baselineChanged = changed.some((field) =>
        BASELINE_FIELDS.includes(field),
      );
      await recordAudit(tx, {
        action:
          baselineChanged && initiative.status === 'ACTIVE'
            ? 'BASELINE_CHANGED'
            : 'INITIATIVE_UPDATED',
        entityType: 'Initiative',
        entityId: id,
        before: Object.fromEntries(
          changed.map((key) => [key, (before as Record<string, unknown>)[key]]),
        ),
        after: movesLockedDates ? { ...input, datesReason } : input,
      });
      if (changed.length > 0)
        // Those it was taken from (a former owner or sponsor) hear too.
        await alertInitiative(tx, id, changeWords.details(), [
          (before as { ownerId?: string | null }).ownerId,
          (before as { sponsorId?: string | null }).sponsorId,
        ]);
      await this.recalculation.recalculateIn(tx, [id]);
    });
    if (requested) await this.requestOwnership(caller, id);
    return this.initiatives.detail(caller, id);
  }

  /** Replaces the objectives the initiative contributes to (Strategy Office). */
  async replaceObjectives(
    caller: AuthContext,
    id: string,
    input: ObjectivesInput,
  ): Promise<InitiativeDetail> {
    await this.db.transaction(async (tx) => {
      const { initiative, relation } = await loadForWrite(tx, caller, id);
      if (relation !== 'OFFICE')
        throw officeOnly('change which objectives an initiative delivers');
      await this.assertObjectives(tx, initiative.planId, input.objectives);

      const before = await tx.initiativeObjectiveLink.findMany({
        where: { initiativeId: id },
        select: { elementId: true, contributionWeight: true, isPrimary: true },
      });
      await tx.initiativeObjectiveLink.deleteMany({
        where: { initiativeId: id },
      });
      const { organisationId } = TenantContext.require();
      await tx.initiativeObjectiveLink.createMany({
        data: input.objectives.map((link) => ({
          organisationId,
          initiativeId: id,
          elementId: link.elementId,
          contributionWeight: link.weight,
          isPrimary: link.isPrimary,
        })),
      });
      await recordAudit(tx, {
        action: 'OBJECTIVES_CHANGED',
        entityType: 'Initiative',
        entityId: id,
        before,
        after: input.objectives,
      });
    });
    return this.initiatives.detail(caller, id);
  }

  /**
   * Marks an initiative reviewed (Strategy Office, MD/CEO). Work never waits
   * for this; it only clears the "to be reviewed" marker. Reviewing again
   * keeps the first review.
   */
  async review(caller: AuthContext, id: string): Promise<InitiativeDetail> {
    await this.db.transaction(async (tx) => {
      const { initiative } = await loadForWrite(tx, caller, id, {
        requireRelation: false,
      });
      const current = await tx.initiative.findUniqueOrThrow({
        where: { id },
        select: { reviewedAt: true },
      });
      if (current.reviewedAt) return;
      await tx.initiative.update({
        where: { id },
        data: {
          reviewedAt: this.clock.now(),
          reviewedById: caller.membershipId,
        },
      });
      await recordAudit(tx, {
        action: 'INITIATIVE_REVIEWED',
        entityType: 'Initiative',
        entityId: id,
        after: { code: initiative.code, status: initiative.status },
      });
    });
    return this.initiatives.detail(caller, id);
  }

  /** Moves the initiative through its lifecycle: the Strategy Office, or its owner and sponsor starting it. */
  async changeStatus(
    caller: AuthContext,
    id: string,
    input: StatusChangeInput,
  ): Promise<InitiativeDetail> {
    await this.db.transaction(async (tx) => {
      const { initiative, relation } = await loadForWrite(tx, caller, id);
      if (!canTransition(initiative.status, input.status)) {
        const allowed = allowedTransitions(initiative.status);
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message: allowed.length
            ? `A ${initiative.status.toLowerCase().replace('_', ' ')} initiative can only move to: ${allowed.join(', ')}.`
            : `A ${initiative.status.toLowerCase()} initiative cannot change status.`,
        });
      }
      if (!mayMakeTransition(relation, initiative.status, input.status))
        throw new ForbiddenException({
          code: 'STRATEGY_OFFICE_ONLY',
          message:
            'Its owner and sponsor can start delivery; only the Strategy Office pauses, closes or cancels.',
        });
      if (transitionNeedsReason(input.status) && !input.reason) {
        throw invalidField('reason', 'Explain why');
      }
      if (input.status === 'ACTIVE') await this.assertReady(tx, initiative);

      const now = this.clock.now();
      await tx.initiative.update({
        where: { id },
        data: {
          status: input.status,
          // First activation starts the reporting obligation.
          ...(input.status === 'ACTIVE'
            ? { activatedAt: initiative.activatedAt ?? now }
            : {}),
          ...(input.status === 'CLOSED'
            ? { actualEnd: new Date(`${toIsoDate(now)}T00:00:00Z`) }
            : {}),
        },
      });
      await recordAudit(tx, {
        action: 'STATUS_CHANGED',
        entityType: 'Initiative',
        entityId: id,
        before: { status: initiative.status },
        after: { status: input.status, reason: input.reason ?? null },
      });
      await alertInitiative(tx, id, changeWords.initiativeStatus(input.status));
      if (input.status === 'ACTIVE')
        await this.recalculation.recalculateIn(tx, [id]);
      // Joining or leaving delivery changes what pillars and objectives roll up.
      await this.recalculation.recalculateRollups(tx, [initiative.planId]);
    });
    return this.initiatives.detail(caller, id);
  }

  /**
   * Discards a draft. Nothing is reported, decided or approved on a draft, so
   * it goes entirely (milestones, tasks and links with it); anything further
   * along is cancelled instead, keeping its history.
   */
  async remove(caller: AuthContext, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { initiative, relation } = await loadForWrite(tx, caller, id);
      // The Office, or the owner discarding their own draft.
      if (relation !== 'OFFICE' && relation !== 'OWNER')
        throw officeOnly('delete an initiative');
      if (initiative.status !== 'DRAFT') {
        throw new ConflictException({
          code: 'NOT_A_DRAFT',
          message: 'Only a draft initiative can be deleted. Cancel it instead.',
        });
      }
      await tx.initiative.delete({ where: { id } });
      await recordAudit(tx, {
        action: 'INITIATIVE_DELETED',
        entityType: 'Initiative',
        entityId: id,
        before: { code: initiative.code, status: initiative.status },
      });
      await this.recalculation.recalculateRollups(tx, [initiative.planId]);
    });
  }

  // ---------------------------------------------------------------------------

  private async assertReady(
    tx: TenantTransactionClient,
    initiative: {
      id: string;
      ownerId: string | null;
      sponsorId: string | null;
      baselineStart: Date | null;
      baselineEnd: Date | null;
    },
  ) {
    const primary = await tx.initiativeObjectiveLink.count({
      where: { initiativeId: initiative.id, isPrimary: true },
    });
    const weighted = await tx.milestone.count({
      where: { initiativeId: initiative.id, weight: { gt: 0 } },
    });
    const gaps = activationGaps({
      ownerId: initiative.ownerId,
      sponsorId: initiative.sponsorId,
      baselineStart: initiative.baselineStart,
      baselineEnd: initiative.baselineEnd,
      hasPrimaryObjective: primary > 0,
      weightedMilestones: weighted,
    });
    if (gaps.length) {
      throw new ConflictException({
        code: 'NOT_READY',
        message: 'This initiative is not ready to start delivery.',
        errors: gaps.map((message) => ({
          path: 'status',
          message,
          code: 'not_ready',
        })),
      });
    }
  }

  private async assertObjectives(
    tx: TenantTransactionClient,
    planId: string,
    objectives: CreateInitiativeInput['objectives'],
  ) {
    const found = await tx.strategyElement.findMany({
      where: { id: { in: objectives.map((o) => o.elementId) }, planId },
      select: { id: true },
    });
    const known = new Set(found.map((e) => e.id));
    const errors = objectives
      .map((o, index) => ({ o, index }))
      .filter(({ o }) => !known.has(o.elementId))
      .map(({ index }) => ({
        path: `objectives.${index}.elementId`,
        message: 'Choose an element of this plan',
        code: 'not_found',
      }));
    if (errors.length) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Some fields are missing or invalid.',
        errors,
      });
    }
  }

  /** e.g. DIG-016, from the primary objective's top-level element. */
  private async suggestCode(
    tx: TenantTransactionClient,
    objectives: CreateInitiativeInput['objectives'],
  ) {
    let node = await tx.strategyElement.findUnique({
      where: { id: objectives.find((o) => o.isPrimary)!.elementId },
      select: { title: true, parentId: true },
    });
    while (node?.parentId) {
      node = await tx.strategyElement.findUnique({
        where: { id: node.parentId },
        select: { title: true, parentId: true },
      });
    }
    const codes = await tx.initiative.findMany({ select: { code: true } });
    return suggestInitiativeCode(
      node?.title ?? null,
      codes.map((c) => c.code),
    );
  }
}

function officeOnly(action: string) {
  return new ForbiddenException({
    code: 'STRATEGY_OFFICE_ONLY',
    message: `Only the Strategy Office can ${action}.`,
  });
}

const isReviewer = (caller: AuthContext) =>
  caller.roles.some((role) =>
    (REVIEWER_ROLES as readonly string[]).includes(role),
  );
