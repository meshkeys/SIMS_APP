import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate, toNumber } from '../../common/data/numbers.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { canSeeInitiative } from '../../domain/access/initiative-visibility.js';
import { relationTo } from '../../domain/delivery/permissions.js';
import {
  plannedCompletion,
  verifiedCompletion,
} from '../../domain/delivery/progress.js';
import { canPerform, owesUpdate } from '../../domain/reporting/obligations.js';
import {
  evaluateUpdate,
  type UpdateLineFacts,
} from '../../domain/reporting/update-checklist.js';
import type {
  CommentKind,
  UpdateStatus,
} from '../../generated/prisma/enums.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import { HealthRecalculationService } from '../delivery/health-recalculation.service.js';
import { DecisionsService } from '../governance/decisions.service.js';
import {
  seesAllInitiatives,
  visibleInitiativeWhere,
} from '../delivery/visibility.js';
import { documentSelect, toDocumentViews } from '../documents/document-view.js';
import { personSelect, toPersonRef } from '../people/person.js';
import { PlansService } from '../strategy/plans.service.js';
import { periodNotFound } from './periods.service.js';
import type {
  ApproveInput,
  CycleCadence,
  ChallengeInput,
  CommentInput,
  MyUpdates,
  MyUpdatesQuery,
  MyUpdateStatus,
  UpdateDraftInput,
  UpdateForm,
  UpdateListItem,
  UpdatesQuery,
  VerifyInput,
} from '@sims/contracts';
import { UPDATE_DISCUSSANT_ROLES } from '@sims/contracts';

const STATUS_PRIORITY: Record<MyUpdateStatus, number> = {
  CHALLENGED: 0,
  NOT_STARTED: 1,
  DRAFT: 2,
  SUBMITTED: 3,
  REVIEWED: 4,
  APPROVED: 5,
};

const updateNotFound = () =>
  new NotFoundException({
    code: 'UPDATE_NOT_FOUND',
    message: 'No update has been started for this period.',
  });

const wrongStatus = (status: UpdateStatus, action: string) =>
  new ConflictException({
    code: 'INVALID_UPDATE_STATUS',
    message: `A ${status.toLowerCase()} update cannot be ${action}.`,
  });

const invalid = (errors: { path: string; message: string }[]) =>
  new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: 'Some fields are missing or invalid.',
    errors: errors.map((e) => ({ ...e, code: 'custom' })),
  });

@Injectable()
export class UpdatesService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly plans: PlansService,
    private readonly recalculation: HealthRecalculationService,
    private readonly decisions: DecisionsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * "My updates": what the caller owes in an open period, most urgent first.
   * Cycles may overlap (slice 56g): the period asked for, else the oldest
   * open one where the caller still has something to do, else the newest.
   */
  async mine(
    caller: AuthContext,
    query: MyUpdatesQuery = {},
  ): Promise<MyUpdates> {
    const planId = await this.plans.currentPlanId();
    const db = this.db.client;
    const open = await db.reportingPeriod.findMany({
      where: { planId, status: { not: 'LOCKED' } },
      orderBy: { startDate: 'asc' },
    });
    if (open.length === 0)
      return { period: null, toCheck: 0, openPeriods: [], items: [] };
    const toCheck = await db.statusUpdate.count({
      where: {
        periodId: { in: open.map((p) => p.id) },
        status: 'SUBMITTED',
        lineManagerId: caller.membershipId,
        endorsedAt: null,
      },
    });

    const initiatives = await db.initiative.findMany({
      where: {
        planId,
        ownerId: caller.membershipId,
        status: { in: ['ACTIVE', 'ON_HOLD'] },
      },
      select: {
        id: true,
        code: true,
        title: true,
        activatedAt: true,
        baselineStart: true,
        updates: {
          where: { periodId: { in: open.map((p) => p.id) } },
          select: {
            periodId: true,
            status: true,
            updatedAt: true,
            submittedAt: true,
          },
        },
      },
    });
    const now = this.clock.now();
    const itemsFor = (period: (typeof open)[number]) =>
      initiatives
        .filter((i) => owesUpdate(i, period))
        .map((i) => {
          const update = i.updates.find((u) => u.periodId === period.id);
          const status: MyUpdateStatus = update?.status ?? 'NOT_STARTED';
          const actionNeeded = ['NOT_STARTED', 'DRAFT', 'CHALLENGED'].includes(
            status,
          );
          return {
            initiativeId: i.id,
            code: i.code,
            title: i.title,
            status,
            actionNeeded,
            dueAt: period.submissionDueAt?.toISOString() ?? null,
            overdue:
              actionNeeded &&
              status !== 'CHALLENGED' &&
              !!period.submissionDueAt &&
              period.submissionDueAt < now,
            savedAt: update?.updatedAt.toISOString() ?? null,
            submittedAt: update?.submittedAt?.toISOString() ?? null,
          };
        })
        .sort(
          (a, b) =>
            STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] ||
            a.code.localeCompare(b.code),
        );
    const period =
      open.find((p) => p.id === query.periodId) ??
      open.find((p) => itemsFor(p).some((i) => i.actionNeeded)) ??
      open.at(-1)!;
    return {
      period: {
        id: period.id,
        name: period.name,
        status: period.status,
        cadence: period.cadence as CycleCadence,
        submissionDueAt: period.submissionDueAt?.toISOString() ?? null,
      },
      toCheck,
      openPeriods: open.map((p) => ({ id: p.id, name: p.name })),
      items: itemsFor(period),
    };
  }

  /** The Strategy Office's review queue (sponsors see their own initiatives). */
  async list(
    caller: AuthContext,
    periodId: string,
    query: UpdatesQuery,
  ): Promise<UpdateListItem[]> {
    const period = await this.db.client.reportingPeriod.findUnique({
      where: { id: periodId },
      select: { id: true, startDate: true },
    });
    if (!period) throw periodNotFound();
    const scope = seesAllInitiatives(caller)
      ? undefined
      : discusses(caller)
        ? visibleInitiativeWhere(caller)
        : {
            OR: [
              { ownerId: caller.membershipId },
              { sponsorId: caller.membershipId },
            ],
          };
    const updates = await this.db.client.statusUpdate.findMany({
      where: {
        periodId,
        ...(query.status ? { status: query.status } : {}),
        // A line manager also sees the updates they check (slice 56e2).
        ...(seesAllInitiatives(caller)
          ? {}
          : {
              OR: [
                { initiative: scope },
                { lineManagerId: caller.membershipId },
              ],
            }),
      },
      orderBy: [{ submittedAt: 'asc' }],
      include: {
        initiative: {
          select: { id: true, code: true, title: true, owner: personSelect },
        },
        lineManager: personSelect,
        lines: {
          select: {
            milestoneId: true,
            claimedCompletion: true,
            previousVerified: true,
            milestone: { select: { evidenceRequired: true } },
          },
        },
      },
    });
    // Milestones with evidence uploaded during the period.
    const withEvidence = new Set(
      (
        await this.db.client.document.findMany({
          where: {
            deletedAt: null,
            entityType: 'Milestone',
            entityId: {
              in: updates.flatMap((u) => u.lines.map((l) => l.milestoneId)),
            },
            createdAt: { gte: period.startDate },
          },
          select: { entityId: true },
          distinct: ['entityId'],
        })
      ).map((d) => d.entityId),
    );
    return updates.map((u) => ({
      updateId: u.id,
      initiativeId: u.initiative.id,
      code: u.initiative.code,
      title: u.initiative.title,
      owner: toPersonRef(u.initiative.owner),
      status: u.status,
      claimedProgress: toNumber(u.claimedProgress),
      verifiedProgress: toNumber(u.verifiedProgress),
      plannedProgress: toNumber(u.plannedProgress),
      submittedAt: u.submittedAt?.toISOString() ?? null,
      lineManager: toPersonRef(u.lineManager),
      awaitingLineManager: awaitsLineManager(u),
      evidenceFlags: u.lines.filter(
        (l) =>
          l.milestone.evidenceRequired &&
          toNumber(l.claimedCompletion) > toNumber(l.previousVerified) &&
          !withEvidence.has(l.milestoneId),
      ).length,
    }));
  }

  async form(
    caller: AuthContext,
    periodId: string,
    initiativeId: string,
  ): Promise<UpdateForm> {
    return this.db.transaction((tx) =>
      this.buildForm(tx, caller, periodId, initiativeId),
    );
  }

  /** Save without submitting (creates the draft on first save). */
  async saveDraft(
    caller: AuthContext,
    periodId: string,
    initiativeId: string,
    input: UpdateDraftInput,
  ): Promise<UpdateForm> {
    return this.db.transaction(async (tx) => {
      await this.writeDraft(tx, caller, periodId, initiativeId, input);
      return this.buildForm(tx, caller, periodId, initiativeId);
    });
  }

  /**
   * Submit for review (optionally with last-minute changes). Refused until the
   * checklist's blocking items are satisfied. Applies the claims and forecasts
   * to the milestones and clears the overdue flag.
   */
  async submit(
    caller: AuthContext,
    periodId: string,
    initiativeId: string,
    input: UpdateDraftInput,
  ): Promise<UpdateForm> {
    return this.db.transaction(async (tx) => {
      await this.writeDraft(tx, caller, periodId, initiativeId, input);
      const form = await this.buildForm(tx, caller, periodId, initiativeId);
      const update = form.update!;
      if (!canPerform('SUBMIT', update.status))
        throw wrongStatus(update.status, 'submitted');
      if (!form.evaluation.canSubmit) {
        throw new ConflictException({
          code: 'UPDATE_INCOMPLETE',
          message: 'Complete the checklist before submitting.',
          errors: form.evaluation.checklist
            .filter((item) => item.blocking && !item.ok)
            .map((item) => ({
              path: item.key,
              message: item.message,
              code: 'incomplete',
            })),
        });
      }

      const now = this.clock.now();
      const resubmission = update.status === 'CHALLENGED';
      const lineManagerId = await this.lineManagerFor(
        tx,
        periodId,
        initiativeId,
      );
      await tx.statusUpdate.update({
        where: { id: update.id },
        data: {
          status: 'SUBMITTED',
          submittedAt: now,
          // A resubmission is checked again from the start of the line.
          lineManagerId,
          endorsedAt: null,
          endorsedById: null,
          claimedProgress: form.evaluation.claimedCompletion,
          plannedProgress: form.evaluation.plannedCompletion,
          healthAtSubmission: form.evaluation.healthPreview ?? 'UNKNOWN',
        },
      });
      for (const line of form.lines) {
        if (line.claimed === null || line.locked) continue;
        await tx.milestone.update({
          where: { id: line.milestoneId },
          data: {
            claimedCompletion: line.claimed,
            ...(line.forecastDate
              ? { forecastDate: new Date(`${line.forecastDate}T00:00:00Z`) }
              : {}),
          },
        });
      }
      await tx.initiative.update({
        where: { id: initiativeId },
        data: { lastUpdateAt: now },
      });
      await recordAudit(tx, {
        action: resubmission ? 'UPDATE_RESUBMITTED' : 'UPDATE_SUBMITTED',
        entityType: 'Initiative',
        entityId: initiativeId,
        after: {
          period: form.period.name,
          claimedProgress: form.evaluation.claimedCompletion,
          plannedProgress: form.evaluation.plannedCompletion,
        },
      });
      // "I need a management decision" → in front of the sponsor.
      if (update.needsDecision) {
        const period = await tx.reportingPeriod.findUniqueOrThrow({
          where: { id: periodId },
          select: { sponsorReviewDueAt: true },
        });
        await this.decisions.requestFromUpdate(tx, {
          initiativeId,
          code: form.initiative.code,
          title: form.initiative.title,
          sponsorId: form.initiative.sponsor?.membershipId ?? null,
          context: update.varianceExplanation ?? update.progressNarrative,
          dueDate: period.sponsorReviewDueAt,
        });
      }
      if (lineManagerId)
        await this.tellLineManager(tx, lineManagerId, form, resubmission);
      await this.recalculation.recalculateIn(tx, [initiativeId]);
      return this.buildForm(tx, caller, periodId, initiativeId);
    });
  }

  /**
   * The owner's line manager checks a submitted update before the Strategy
   * Office verifies it (slice 56e2). The Office may check it for them, as it
   * may confirm for a sponsor; that is recorded.
   */
  async endorse(
    caller: AuthContext,
    periodId: string,
    initiativeId: string,
    input: ApproveInput,
  ): Promise<UpdateForm> {
    return this.db.transaction(async (tx) => {
      const { update, relation } = await this.context(
        tx,
        caller,
        periodId,
        initiativeId,
      );
      const isLineManager = update.lineManagerId === caller.membershipId;
      if (!isLineManager && relation !== 'OFFICE') {
        throw new ForbiddenException({
          code: 'LINE_MANAGER_ONLY',
          message:
            'Only the owner’s line manager (or the Strategy Office) can check this update first.',
        });
      }
      if (!awaitsLineManager(update))
        throw wrongStatus(update.status, 'checked by a line manager now');
      const now = this.clock.now();
      await tx.statusUpdate.update({
        where: { id: update.id },
        data: { endorsedAt: now, endorsedById: caller.membershipId },
      });
      if (input.comment)
        await this.addComment(tx, caller, update.id, input.comment, 'COMMENT');
      await recordAudit(tx, {
        action: 'UPDATE_ENDORSED',
        entityType: 'Initiative',
        entityId: initiativeId,
        after: { onBehalfOfLineManager: !isLineManager },
      });
      return this.buildForm(tx, caller, periodId, initiativeId);
    });
  }

  /**
   * Strategy Office verification: the verified figure per milestone (never
   * above the claim) becomes the milestone's verified completion, which is
   * what progress and health are measured on.
   */
  async verify(
    caller: AuthContext,
    periodId: string,
    initiativeId: string,
    input: VerifyInput,
  ): Promise<UpdateForm> {
    return this.db.transaction(async (tx) => {
      const { update, relation } = await this.context(
        tx,
        caller,
        periodId,
        initiativeId,
      );
      if (relation !== 'OFFICE') throw officeOnly('verify updates');
      if (!canPerform('VERIFY', update.status))
        throw wrongStatus(update.status, 'verified');
      if (awaitsLineManager(update)) {
        throw new ConflictException({
          code: 'AWAITING_LINE_MANAGER',
          message:
            'The owner’s line manager checks this update first. Check it for them, or wait.',
        });
      }
      const { sponsorConfirms } = await tx.reportingPeriod.findUniqueOrThrow({
        where: { id: periodId },
        select: { sponsorConfirms: true },
      });

      const lines = await tx.statusUpdateLine.findMany({
        where: { updateId: update.id },
        include: { milestone: { select: { title: true, weight: true } } },
      });
      const given = new Map(
        input.lines.map((l) => [l.milestoneId, l.verifiedCompletion]),
      );
      const errors = lines.flatMap((line, index) => {
        const verified = given.get(line.milestoneId);
        if (verified === undefined)
          return [
            {
              path: `lines.${index}`,
              message: `Verify ${line.milestone.title}`,
            },
          ];
        if (verified > toNumber(line.claimedCompletion)) {
          return [
            {
              path: `lines.${index}.verifiedCompletion`,
              message: `Cannot exceed the ${toNumber(line.claimedCompletion)}% claimed for ${line.milestone.title}`,
            },
          ];
        }
        return [];
      });
      const unknown = input.lines.filter(
        (l) => !lines.some((line) => line.milestoneId === l.milestoneId),
      );
      if (unknown.length)
        errors.push({
          path: 'lines',
          message: 'Some milestones are not part of this update',
        });
      if (errors.length) throw invalid(errors);

      const now = this.clock.now();
      for (const line of lines) {
        const verified = given.get(line.milestoneId)!;
        await tx.statusUpdateLine.update({
          where: { id: line.id },
          data: { verifiedCompletion: verified },
        });
        await tx.milestone.update({
          where: { id: line.milestoneId },
          data: {
            verifiedCompletion: verified,
            status:
              verified >= 100
                ? 'COMPLETE'
                : verified > 0
                  ? 'IN_PROGRESS'
                  : 'NOT_STARTED',
            ...(verified >= 100
              ? { actualDate: new Date(`${toIsoDate(now)}T00:00:00Z`) }
              : {}),
          },
        });
      }
      const verifiedProgress = verifiedCompletion(
        (
          await tx.milestone.findMany({
            where: { initiativeId },
            select: { weight: true, verifiedCompletion: true },
          })
        ).map((m) => ({
          weight: toNumber(m.weight),
          verifiedCompletion: toNumber(m.verifiedCompletion),
          baselineStartDate: null,
          baselineDate: now,
        })),
      );
      // Without a sponsor step, verification is the final check.
      await tx.statusUpdate.update({
        where: { id: update.id },
        data: sponsorConfirms
          ? { status: 'REVIEWED', verifiedProgress, reviewedAt: now }
          : {
              status: 'APPROVED',
              verifiedProgress,
              reviewedAt: now,
              approvedAt: now,
            },
      });
      if (!sponsorConfirms)
        await tx.initiative.update({
          where: { id: initiativeId },
          data: { lastVerifiedUpdateAt: now },
        });
      // The evidence behind the verified figures is now part of the record.
      const period = await tx.reportingPeriod.findUniqueOrThrow({
        where: { id: periodId },
        select: { startDate: true },
      });
      await tx.document.updateMany({
        where: {
          entityType: 'Milestone',
          entityId: { in: lines.map((l) => l.milestoneId) },
          deletedAt: null,
          reviewedAt: null,
          createdAt: { gte: period.startDate },
        },
        data: { reviewedById: caller.membershipId, reviewedAt: now },
      });
      if (input.comment)
        await this.addComment(tx, caller, update.id, input.comment, 'COMMENT');
      await recordAudit(tx, {
        action: 'UPDATE_VERIFIED',
        entityType: 'Initiative',
        entityId: initiativeId,
        after: {
          claimedProgress: toNumber(update.claimedProgress),
          verifiedProgress,
          ...(sponsorConfirms ? {} : { approved: true }),
        },
      });
      await this.recalculation.recalculateIn(tx, [initiativeId]);
      return this.buildForm(tx, caller, periodId, initiativeId);
    });
  }

  /** Send back to the owner with a reason (Strategy Office; or the sponsor once verified). */
  async challenge(
    caller: AuthContext,
    periodId: string,
    initiativeId: string,
    input: ChallengeInput,
  ): Promise<UpdateForm> {
    return this.db.transaction(async (tx) => {
      const { update, relation } = await this.context(
        tx,
        caller,
        periodId,
        initiativeId,
      );
      const isLineManager = update.lineManagerId === caller.membershipId;
      const allowed =
        (relation === 'OFFICE' && canPerform('CHALLENGE', update.status)) ||
        (relation === 'SPONSOR' && update.status === 'REVIEWED') ||
        (isLineManager && awaitsLineManager(update));
      if (!allowed) {
        if (relation === 'OFFICE' || relation === 'SPONSOR' || isLineManager)
          throw wrongStatus(update.status, 'challenged');
        throw officeOnly('challenge updates');
      }
      await tx.statusUpdate.update({
        where: { id: update.id },
        data: { status: 'CHALLENGED' },
      });
      await this.addComment(tx, caller, update.id, input.comment, 'CHALLENGE');
      await recordAudit(tx, {
        action: 'UPDATE_CHALLENGED',
        entityType: 'Initiative',
        entityId: initiativeId,
        after: { comment: input.comment },
      });
      return this.buildForm(tx, caller, periodId, initiativeId);
    });
  }

  /** The sponsor confirms the verified status (the Strategy Office may confirm on their behalf). */
  async approve(
    caller: AuthContext,
    periodId: string,
    initiativeId: string,
    input: ApproveInput,
  ): Promise<UpdateForm> {
    return this.db.transaction(async (tx) => {
      const { update, relation } = await this.context(
        tx,
        caller,
        periodId,
        initiativeId,
      );
      if (relation !== 'SPONSOR' && relation !== 'OFFICE') {
        throw new ForbiddenException({
          code: 'SPONSOR_ONLY',
          message:
            'Only the initiative’s sponsor (or the Strategy Office) can confirm an update.',
        });
      }
      if (!canPerform('APPROVE', update.status))
        throw wrongStatus(update.status, 'approved');
      const now = this.clock.now();
      await tx.statusUpdate.update({
        where: { id: update.id },
        data: { status: 'APPROVED', approvedAt: now },
      });
      await tx.initiative.update({
        where: { id: initiativeId },
        data: { lastVerifiedUpdateAt: now },
      });
      if (input.comment)
        await this.addComment(tx, caller, update.id, input.comment, 'COMMENT');
      await recordAudit(tx, {
        action: 'UPDATE_APPROVED',
        entityType: 'Initiative',
        entityId: initiativeId,
        after: { onBehalfOfSponsor: relation === 'OFFICE' },
      });
      return this.buildForm(tx, caller, periodId, initiativeId);
    });
  }

  /** A note on the update. An owner writing while challenged is responding to the challenge. */
  async comment(
    caller: AuthContext,
    periodId: string,
    initiativeId: string,
    input: CommentInput,
  ): Promise<UpdateForm> {
    return this.db.transaction(async (tx) => {
      const { update, relation } = await this.context(
        tx,
        caller,
        periodId,
        initiativeId,
      );
      if (
        relation === 'NONE' &&
        !discusses(caller) &&
        update.lineManagerId !== caller.membershipId
      ) {
        throw new ForbiddenException({
          code: 'NOT_ACCOUNTABLE',
          message:
            'Only the owner, their line manager, the sponsor, the Strategy Office, the MD/CEO and the Board can comment on this update.',
        });
      }
      if (input.parentId) {
        const parent = await tx.comment.findUnique({
          where: { id: input.parentId },
          select: { entityId: true },
        });
        if (!parent || parent.entityId !== update.id)
          throw invalid([
            { path: 'parentId', message: 'Reply to a comment on this update' },
          ]);
      }
      const kind: CommentKind =
        relation === 'OWNER' && update.status === 'CHALLENGED'
          ? 'RESPONSE'
          : 'COMMENT';
      await this.addComment(
        tx,
        caller,
        update.id,
        input.body,
        kind,
        input.parentId,
      );
      return this.buildForm(tx, caller, periodId, initiativeId);
    });
  }

  // ---------------------------------------------------------------------------

  private async writeDraft(
    tx: TenantTransactionClient,
    caller: AuthContext,
    periodId: string,
    initiativeId: string,
    input: UpdateDraftInput,
  ) {
    const period = await tx.reportingPeriod.findUnique({
      where: { id: periodId },
    });
    if (!period) throw periodNotFound();
    if (period.status === 'LOCKED') {
      throw new ConflictException({
        code: 'PERIOD_LOCKED',
        message: `${period.name} is locked.`,
      });
    }
    const initiative = await this.visibleInitiative(tx, caller, initiativeId);
    const relation = relationTo(caller, initiative);
    if (relation !== 'OWNER' && relation !== 'OFFICE') {
      throw new ForbiddenException({
        code: 'OWNER_ONLY',
        message:
          'Only the initiative’s owner (or the Strategy Office) can write its update.',
      });
    }
    if (!['ACTIVE', 'ON_HOLD'].includes(initiative.status)) {
      throw new ConflictException({
        code: 'INITIATIVE_NOT_ACTIVE',
        message: 'Only active initiatives report progress.',
      });
    }

    const milestones = await tx.milestone.findMany({
      where: { initiativeId, status: { not: 'CANCELLED' } },
      select: { id: true, title: true, verifiedCompletion: true },
    });
    const byId = new Map(milestones.map((m) => [m.id, m]));
    const errors = input.lines.flatMap((line, index) => {
      const milestone = byId.get(line.milestoneId);
      if (!milestone)
        return [
          {
            path: `lines.${index}.milestoneId`,
            message: 'Not a milestone of this initiative',
          },
        ];
      if (
        toNumber(milestone.verifiedCompletion) >= 100 &&
        line.claimedCompletion !== 100
      ) {
        return [
          {
            path: `lines.${index}.claimedCompletion`,
            message: `${milestone.title} is verified complete and locked`,
          },
        ];
      }
      return [];
    });
    if (errors.length) throw invalid(errors);

    let update = await tx.statusUpdate.findUnique({
      where: { initiativeId_periodId: { initiativeId, periodId } },
    });
    if (update && !canPerform('EDIT', update.status))
      throw wrongStatus(update.status, 'changed');

    const commentary = {
      progressNarrative: input.progressNarrative,
      varianceExplanation: input.varianceExplanation,
      recoveryAction: input.recoveryAction,
      nextSteps: input.nextSteps,
      needsDecision: input.needsDecision,
    };
    if (!update) {
      update = await tx.statusUpdate.create({
        data: {
          id: uuidv7(),
          organisationId: TenantContext.require().organisationId,
          initiativeId,
          periodId,
          submittedById: caller.membershipId,
          claimedProgress: 0,
          healthAtSubmission: 'UNKNOWN',
          status: 'DRAFT',
          ...commentary,
          needsDecision: input.needsDecision ?? false,
        },
      });
    } else {
      await tx.statusUpdate.update({
        where: { id: update.id },
        data: commentary,
      });
    }

    for (const line of input.lines) {
      const milestone = byId.get(line.milestoneId)!;
      const values = {
        claimedCompletion: line.claimedCompletion,
        forecastDate:
          line.forecastDate === undefined
            ? undefined
            : line.forecastDate
              ? new Date(`${line.forecastDate}T00:00:00Z`)
              : null,
        note: line.note,
      };
      await tx.statusUpdateLine.upsert({
        where: {
          updateId_milestoneId: {
            updateId: update.id,
            milestoneId: line.milestoneId,
          },
        },
        create: {
          id: uuidv7(),
          organisationId: TenantContext.require().organisationId,
          updateId: update.id,
          milestoneId: line.milestoneId,
          previousVerified: milestone.verifiedCompletion,
          ...values,
          note: line.note ?? null,
        },
        update: values,
      });
    }
  }

  private async buildForm(
    tx: TenantTransactionClient,
    caller: AuthContext,
    periodId: string,
    initiativeId: string,
  ): Promise<UpdateForm> {
    const period = await tx.reportingPeriod.findUnique({
      where: { id: periodId },
    });
    if (!period) throw periodNotFound();
    const initiative = await this.visibleInitiative(
      tx,
      caller,
      initiativeId,
      periodId,
    );
    const relation = relationTo(caller, initiative);
    const isLineManager = await this.checksAsLineManager(
      tx,
      caller,
      initiativeId,
      periodId,
    );
    if (
      relation === 'NONE' &&
      !isLineManager &&
      !seesAllInitiatives(caller) &&
      !discusses(caller)
    ) {
      throw new ForbiddenException({
        code: 'NOT_ACCOUNTABLE',
        message: 'You cannot see this update.',
      });
    }

    const details = await tx.initiative.findUniqueOrThrow({
      where: { id: initiativeId },
      select: {
        baselineStart: true,
        owner: personSelect,
        sponsor: personSelect,
        milestones: {
          where: { status: { not: 'CANCELLED' } },
          orderBy: [{ sortOrder: 'asc' }, { baselineDate: 'asc' }],
        },
        risks: {
          where: { status: 'OPEN' },
          select: { id: true, type: true, title: true, severity: true },
        },
      },
    });
    const update = await tx.statusUpdate.findUnique({
      where: { initiativeId_periodId: { initiativeId, periodId } },
      include: {
        lines: true,
        submittedBy: personSelect,
        lineManager: personSelect,
      },
    });
    const rules = await this.recalculation.loadActiveRules(tx);
    const milestoneIds = details.milestones.map((m) => m.id);
    // Evidence for this update: what was uploaded to each milestone during the period.
    const evidenceRows = await tx.document.findMany({
      where: {
        deletedAt: null,
        entityType: 'Milestone',
        entityId: { in: milestoneIds },
        createdAt: { gte: period.startDate },
      },
      orderBy: { createdAt: 'desc' },
      select: documentSelect,
    });
    const evidenceViews = await toDocumentViews(tx, evidenceRows, caller);
    const evidenceOf = (milestoneId: string) =>
      evidenceViews.filter((_, i) => evidenceRows[i]!.entityId === milestoneId);
    const comments = update
      ? await tx.comment.findMany({
          where: { entityType: 'StatusUpdate', entityId: update.id },
          orderBy: { createdAt: 'asc' },
          include: { author: personSelect },
        })
      : [];
    const lineByMilestone = new Map(
      update?.lines.map((l) => [l.milestoneId, l]),
    );

    const now = this.clock.now();
    const facts: (UpdateLineFacts & {
      m: (typeof details.milestones)[number];
    })[] = details.milestones.map((m) => {
      const line = lineByMilestone.get(m.id);
      const lastVerified = line
        ? toNumber(line.previousVerified)
        : toNumber(m.verifiedCompletion);
      const locked = toNumber(m.verifiedCompletion) >= 100;
      return {
        m,
        milestoneId: m.id,
        title: m.title,
        weight: toNumber(m.weight),
        lastVerified,
        claimed: line ? toNumber(line.claimedCompletion) : locked ? 100 : null,
        evidenceRequired: m.evidenceRequired,
        evidenceCount: evidenceOf(m.id).length,
      };
    });
    const planned = plannedCompletion(
      details.milestones.map((m) => ({
        weight: toNumber(m.weight),
        verifiedCompletion: 0,
        baselineStartDate: m.baselineStartDate,
        baselineDate: m.baselineDate,
      })),
      now,
      details.baselineStart,
    );
    const evaluation = evaluateUpdate(
      facts,
      planned,
      {
        progressNarrative: update?.progressNarrative ?? null,
        varianceExplanation: update?.varianceExplanation ?? null,
        recoveryAction: update?.recoveryAction ?? null,
      },
      rules.config,
    );
    const preview = await this.recalculation.previewHealth(
      tx,
      initiativeId,
      evaluation.claimedCompletion,
    );
    const status = update?.status;
    const ownerOrOffice = relation === 'OWNER' || relation === 'OFFICE';
    const open = period.status !== 'LOCKED';
    const withLineManager = !!update && awaitsLineManager(update);

    return {
      period: {
        id: period.id,
        name: period.name,
        status: period.status,
        cadence: period.cadence as CycleCadence,
        submissionDueAt: period.submissionDueAt?.toISOString() ?? null,
        locked: !open,
        reviewLine: {
          lineManagerFirst: period.lineManagerFirst,
          sponsorConfirms: period.sponsorConfirms,
        },
      },
      initiative: {
        id: initiative.id,
        code: initiative.code,
        title: initiative.title,
        owner: toPersonRef(details.owner),
        sponsor: toPersonRef(details.sponsor),
      },
      update: update
        ? {
            id: update.id,
            status: update.status,
            submittedBy: toPersonRef(update.submittedBy),
            savedAt: update.updatedAt.toISOString(),
            submittedAt: update.submittedAt?.toISOString() ?? null,
            reviewedAt: update.reviewedAt?.toISOString() ?? null,
            approvedAt: update.approvedAt?.toISOString() ?? null,
            lineManager: toPersonRef(update.lineManager),
            endorsedAt: update.endorsedAt?.toISOString() ?? null,
            awaitingLineManager: awaitsLineManager(update),
            claimedProgress: toNumber(update.claimedProgress),
            verifiedProgress: toNumber(update.verifiedProgress),
            progressNarrative: update.progressNarrative,
            varianceExplanation: update.varianceExplanation,
            recoveryAction: update.recoveryAction,
            nextSteps: update.nextSteps,
            needsDecision: update.needsDecision,
          }
        : null,
      lines: facts.map((f) => {
        const line = lineByMilestone.get(f.milestoneId);
        return {
          milestoneId: f.milestoneId,
          title: f.title,
          weight: f.weight,
          isCritical: f.m.isCritical,
          baselineDate: toIsoDate(f.m.baselineDate),
          forecastDate: toIsoDate(line?.forecastDate ?? f.m.forecastDate),
          lastVerified: f.lastVerified,
          claimed: f.claimed,
          verified: line ? toNumber(line.verifiedCompletion) : null,
          locked: toNumber(f.m.verifiedCompletion) >= 100,
          evidenceRequired: f.evidenceRequired,
          evidenceCount: f.evidenceCount,
          needsEvidence: evaluation.needsEvidence.includes(f.milestoneId),
          evidence: evidenceOf(f.milestoneId),
          note: line?.note ?? null,
        };
      }),
      evaluation: {
        ...evaluation,
        healthPreview: preview?.health ?? null,
        varianceThresholdPp: rules.config.rag.greenMaxPpBehind,
      },
      risks: details.risks,
      comments: comments.map((c) => ({
        id: c.id,
        parentId: c.parentId,
        kind: c.kind,
        body: c.body,
        author: toPersonRef(c.author),
        at: c.createdAt.toISOString(),
      })),
      can: {
        edit: open && ownerOrOffice && (!status || canPerform('EDIT', status)),
        submit:
          open &&
          ownerOrOffice &&
          (!status || canPerform('SUBMIT', status)) &&
          evaluation.canSubmit,
        endorse:
          open && withLineManager && (isLineManager || relation === 'OFFICE'),
        verify:
          open &&
          relation === 'OFFICE' &&
          status !== undefined &&
          canPerform('VERIFY', status) &&
          !withLineManager,
        challenge:
          open &&
          status !== undefined &&
          ((relation === 'OFFICE' && canPerform('CHALLENGE', status)) ||
            (relation === 'SPONSOR' && status === 'REVIEWED') ||
            (isLineManager && withLineManager)),
        approve:
          open &&
          (relation === 'SPONSOR' || relation === 'OFFICE') &&
          status !== undefined &&
          canPerform('APPROVE', status as UpdateStatus),
        comment:
          (relation !== 'NONE' || isLineManager || discusses(caller)) &&
          status !== undefined,
      },
    };
  }

  private async context(
    tx: TenantTransactionClient,
    caller: AuthContext,
    periodId: string,
    initiativeId: string,
  ) {
    const period = await tx.reportingPeriod.findUnique({
      where: { id: periodId },
      select: { status: true, name: true },
    });
    if (!period) throw periodNotFound();
    if (period.status === 'LOCKED') {
      throw new ConflictException({
        code: 'PERIOD_LOCKED',
        message: `${period.name} is locked.`,
      });
    }
    const initiative = await this.visibleInitiative(
      tx,
      caller,
      initiativeId,
      periodId,
    );
    const update = await tx.statusUpdate.findUnique({
      where: { initiativeId_periodId: { initiativeId, periodId } },
    });
    if (!update) throw updateNotFound();
    return { update, relation: relationTo(caller, initiative) };
  }

  /**
   * The initiative, if the caller may see it. The line manager checking its
   * update in `periodId` may, even when it is sensitive (slice 56e2).
   */
  private async visibleInitiative(
    tx: TenantTransactionClient,
    caller: AuthContext,
    initiativeId: string,
    periodId?: string,
  ) {
    const initiative = await tx.initiative.findUnique({
      where: { id: initiativeId },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        isSensitive: true,
        ownerId: true,
        sponsorId: true,
        benefitsOwnerId: true,
      },
    });
    if (
      !initiative ||
      (!canSeeInitiative(caller, initiative) &&
        !(
          periodId &&
          (await this.checksAsLineManager(tx, caller, initiativeId, periodId))
        ))
    ) {
      throw new NotFoundException({
        code: 'INITIATIVE_NOT_FOUND',
        message: 'Initiative not found.',
      });
    }
    return initiative;
  }

  /** Whether the caller is the line manager on this initiative's update. */
  private async checksAsLineManager(
    tx: TenantTransactionClient,
    caller: AuthContext,
    initiativeId: string,
    periodId: string,
  ): Promise<boolean> {
    const row = await tx.statusUpdate.findFirst({
      where: { initiativeId, periodId, lineManagerId: caller.membershipId },
      select: { id: true },
    });
    return !!row;
  }

  /**
   * Who checks an update before the Strategy Office: the owner's line manager,
   * when the period asks for that step, they are active and are not the owner.
   */
  private async lineManagerFor(
    tx: TenantTransactionClient,
    periodId: string,
    initiativeId: string,
  ): Promise<string | null> {
    const period = await tx.reportingPeriod.findUniqueOrThrow({
      where: { id: periodId },
      select: { lineManagerFirst: true },
    });
    if (!period.lineManagerFirst) return null;
    const initiative = await tx.initiative.findUniqueOrThrow({
      where: { id: initiativeId },
      select: {
        ownerId: true,
        owner: {
          select: { manager: { select: { id: true, status: true } } },
        },
      },
    });
    const manager = initiative.owner?.manager;
    return manager &&
      manager.status === 'ACTIVE' &&
      manager.id !== initiative.ownerId
      ? manager.id
      : null;
  }

  /** The line manager hears that an update waits for their check. */
  private async tellLineManager(
    tx: TenantTransactionClient,
    lineManagerId: string,
    form: UpdateForm,
    resubmission: boolean,
  ): Promise<void> {
    const context = TenantContext.require();
    if (lineManagerId === context.membershipId) return;
    await tx.alert.create({
      data: {
        id: uuidv7(),
        organisationId: context.organisationId,
        membershipId: lineManagerId,
        actorId: context.membershipId ?? null,
        subject: 'INITIATIVE',
        subjectId: form.initiative.id,
        title: `${form.initiative.code} · ${form.initiative.title}`,
        context: form.period.name,
        change: resubmission
          ? 'resubmitted the monthly update for you to check'
          : 'submitted the monthly update for you to check',
        link: `/reviews?stage=with-line-manager&initiative=${form.initiative.id}`,
      },
    });
  }

  private addComment(
    tx: TenantTransactionClient,
    caller: AuthContext,
    updateId: string,
    body: string,
    kind: CommentKind,
    parentId?: string,
  ) {
    return tx.comment.create({
      data: {
        id: uuidv7(),
        organisationId: TenantContext.require().organisationId,
        entityType: 'StatusUpdate',
        entityId: updateId,
        parentId: parentId ?? null,
        authorId: caller.membershipId,
        kind,
        body,
      },
    });
  }
}

/** Submitted, with a line manager who has not checked it yet. */
function awaitsLineManager(update: {
  status: UpdateStatus;
  lineManagerId: string | null;
  endorsedAt: Date | null;
}): boolean {
  return (
    update.status === 'SUBMITTED' &&
    !!update.lineManagerId &&
    !update.endorsedAt
  );
}

/** The MD/CEO and the Board read and comment on any update they can see. */
function discusses(caller: AuthContext): boolean {
  return caller.roles.some((role) =>
    (UPDATE_DISCUSSANT_ROLES as readonly string[]).includes(role),
  );
}

function officeOnly(action: string) {
  return new ForbiddenException({
    code: 'STRATEGY_OFFICE_ONLY',
    message: `Only the Strategy Office can ${action}.`,
  });
}
