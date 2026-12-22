import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AssumptionView,
  CreateAssumptionInput,
  IndicatorDependent,
  IndicatorFrequency,
  InitiativeAssumptions,
  UpdateAssumptionInput,
} from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate, toNumber } from '../../common/data/numbers.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { canSeeInitiative } from '../../domain/access/initiative-visibility.js';
import {
  type AssumptionDirection,
  type AssumptionState,
  assumptionWords,
  boundWords,
  stateFor,
  transition,
  valueWords,
} from '../../domain/indicators/assumptions.js';
import { isStale, roundValue } from '../../domain/indicators/indicators.js';
import { localClock } from '../../domain/reminders/schedule.js';
import type { InitiativeStatus } from '../../generated/prisma/enums.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import { alertAssumption, dayWords } from '../alerts/raise-alerts.js';
import type { AuthContext } from '../auth/index.js';
import { invalidField, loadForWrite } from '../delivery/write-access.js';
import { EscalationsService } from '../governance/escalations.service.js';

/** Finished initiatives no longer depend on anything. */
const FINISHED: InitiativeStatus[] = ['CLOSED', 'CANCELLED'];

const notFound = () =>
  new NotFoundException({
    code: 'ASSUMPTION_NOT_FOUND',
    message: 'Assumption not found.',
  });

const include = {
  indicator: {
    select: {
      id: true,
      name: true,
      unit: true,
      frequency: true,
      archivedAt: true,
    },
  },
  escalation: { select: { id: true, reference: true, status: true } },
} as const;

type Latest = { date: string; value: number } | null;

/**
 * Assumptions (slice 51b, ADR-057): what an initiative depends on in the
 * market. Checked against the indicator's latest value whenever its values
 * change and whenever the assumption itself changes. A break alerts the
 * owner and sponsor and opens an escalation for a decision; holding again is
 * told too, and the escalation stays for whoever must decide.
 */
@Injectable()
export class AssumptionsService {
  constructor(
    private readonly db: TenantPrismaService,
    private readonly escalations: EscalationsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(
    caller: AuthContext,
    initiativeId: string,
  ): Promise<InitiativeAssumptions> {
    return this.db.transaction(async (tx) => {
      const { initiative, relation } = await loadForWrite(
        tx,
        caller,
        initiativeId,
        { requireRelation: false },
      );
      const editable =
        relation !== 'NONE' && !FINISHED.includes(initiative.status);
      const rows = await tx.initiativeAssumption.findMany({
        where: { initiativeId },
        include,
        orderBy: { createdAt: 'asc' },
      });
      const latest = await this.latest(
        tx,
        rows.map((r) => r.indicatorId),
      );
      const today = await this.today(tx);
      const organisation = await tx.organisation.findUniqueOrThrow({
        where: { id: TenantContext.require().organisationId },
        select: { currency: true },
      });
      return {
        items: rows.map((row) => this.view(row, latest, today, editable)),
        currency: organisation.currency,
        can: { add: editable },
      };
    });
  }

  async add(
    caller: AuthContext,
    initiativeId: string,
    input: CreateAssumptionInput,
  ): Promise<AssumptionView> {
    return this.db.transaction(async (tx) => {
      const { initiative } = await loadForWrite(tx, caller, initiativeId);
      this.assertOpen(initiative.status);
      const indicator = await tx.indicator.findUnique({
        where: { id: input.indicatorId },
        select: { id: true, name: true, unit: true, archivedAt: true },
      });
      if (!indicator || indicator.archivedAt)
        throw invalidField('indicatorId', 'Choose an indicator being watched');
      const threshold = roundValue(input.threshold);
      const latest = (await this.latest(tx, [indicator.id])).get(indicator.id);
      const state = stateFor(input.direction, threshold, latest ?? null);
      if (state === 'BROKEN' && latest) {
        throw invalidField(
          'threshold',
          `The latest value, ${valueWords(latest.value, indicator.unit)} on ${dayWords(latest.date)}, already breaks this. State what the initiative depends on from here`,
        );
      }
      const id = uuidv7();
      await tx.initiativeAssumption.create({
        data: {
          id,
          organisationId: TenantContext.require().organisationId,
          initiativeId,
          indicatorId: indicator.id,
          direction: input.direction,
          threshold,
          severity: input.severity,
          benefitAtRisk: input.benefitAtRisk,
          impact: input.impact,
          state,
          stateSince: this.clock.now(),
          createdById: caller.membershipId,
        },
      });
      await recordAudit(tx, {
        action: 'ASSUMPTION_ADDED',
        entityType: 'Initiative',
        entityId: initiativeId,
        after: {
          assumptionId: id,
          indicator: indicator.name,
          ...input,
          threshold,
        },
      });
      return this.one(tx, id, true);
    });
  }

  async update(
    caller: AuthContext,
    id: string,
    input: UpdateAssumptionInput,
  ): Promise<AssumptionView> {
    return this.db.transaction(async (tx) => {
      const before = await this.find(tx, id);
      const { initiative } = await loadForWrite(tx, caller, before.initiativeId);
      this.assertOpen(initiative.status);
      const threshold =
        input.threshold === undefined ? undefined : roundValue(input.threshold);
      await tx.initiativeAssumption.update({
        where: { id },
        data: { ...input, threshold },
      });
      await recordAudit(tx, {
        action: 'ASSUMPTION_UPDATED',
        entityType: 'Initiative',
        entityId: before.initiativeId,
        before: {
          assumptionId: id,
          direction: before.direction,
          threshold: toNumber(before.threshold),
          severity: before.severity,
          benefitAtRisk:
            before.benefitAtRisk === null ? null : toNumber(before.benefitAtRisk),
          impact: before.impact,
        },
        after: { assumptionId: id, ...input, threshold },
      });
      const latest =
        (await this.latest(tx, [before.indicatorId])).get(before.indicatorId) ??
        null;
      await this.evaluate(tx, id, latest, 'changed an assumption');
      return this.one(tx, id, true);
    });
  }

  async remove(caller: AuthContext, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const before = await this.find(tx, id);
      await loadForWrite(tx, caller, before.initiativeId);
      await tx.initiativeAssumption.delete({ where: { id } });
      await recordAudit(tx, {
        action: 'ASSUMPTION_REMOVED',
        entityType: 'Initiative',
        entityId: before.initiativeId,
        before: {
          assumptionId: id,
          indicator: before.indicator.name,
          direction: before.direction,
          threshold: toNumber(before.threshold),
          state: before.state,
        },
      });
    });
  }

  /**
   * An indicator's values changed (recorded, corrected, removed or
   * uploaded): check every assumption on it of initiatives still running.
   * Runs in the caller's transaction, so an undone change raises nothing.
   */
  async checkIndicator(
    tx: TenantTransactionClient,
    indicatorId: string,
    verb: string,
  ): Promise<void> {
    const rows = await tx.initiativeAssumption.findMany({
      where: { indicatorId, initiative: { status: { notIn: FINISHED } } },
      select: { id: true },
    });
    if (rows.length === 0) return;
    const latest = (await this.latest(tx, [indicatorId])).get(indicatorId) ?? null;
    for (const row of rows) await this.evaluate(tx, row.id, latest, verb);
  }

  /** On an indicator's page: the initiatives (the viewer may see) resting on it. */
  async dependents(
    tx: TenantTransactionClient,
    caller: AuthContext,
    indicatorId: string,
  ): Promise<IndicatorDependent[]> {
    const rows = await tx.initiativeAssumption.findMany({
      where: { indicatorId, initiative: { status: { notIn: FINISHED } } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        direction: true,
        threshold: true,
        state: true,
        initiative: {
          select: {
            id: true,
            code: true,
            title: true,
            isSensitive: true,
            ownerId: true,
            sponsorId: true,
            benefitsOwnerId: true,
          },
        },
      },
    });
    return rows
      .filter((row) => canSeeInitiative(caller, row.initiative))
      .map((row) => ({
        assumptionId: row.id,
        initiative: {
          id: row.initiative.id,
          code: row.initiative.code,
          title: row.initiative.title,
        },
        direction: row.direction as AssumptionDirection,
        threshold: toNumber(row.threshold),
        state: row.state as AssumptionState,
      }));
  }

  // ---------------------------------------------------------------------------

  /** Moves one assumption to the state its latest value puts it in, telling of a break or recovery. */
  private async evaluate(
    tx: TenantTransactionClient,
    id: string,
    latest: Latest,
    verb: string,
  ) {
    const row = await this.find(tx, id);
    const direction = row.direction as AssumptionDirection;
    const threshold = toNumber(row.threshold);
    const before = row.state as AssumptionState;
    const after = stateFor(direction, threshold, latest);
    if (before === after) return;
    const now = this.clock.now();
    const event = transition(before, after);
    const unit = row.indicator.unit;
    const bound = boundWords(direction, threshold, unit);
    const reading = latest
      ? `${valueWords(latest.value, unit)} on ${dayWords(latest.date)}`
      : null;

    if (event === 'BROKE' && latest) {
      let escalation = row.escalation;
      if (!escalation || escalation.status !== 'OPEN') {
        const raised = await this.escalations.raiseAutomatic(tx, {
          initiativeId: row.initiativeId,
          source: 'BROKEN_ASSUMPTION',
          title: `Assumption broken: ${assumptionWords({ indicator: row.indicator, direction, threshold })}`,
          description: await this.escalationText(tx, row, reading!),
          severity: row.severity,
        });
        escalation = { ...raised, status: 'OPEN' };
      }
      await tx.initiativeAssumption.update({
        where: { id },
        data: {
          state: after,
          stateSince: now,
          brokenValue: latest.value,
          brokenOn: new Date(`${latest.date}T00:00:00Z`),
          escalationId: escalation.id,
        },
      });
      await alertAssumption(
        tx,
        row.initiativeId,
        `${verb} for ${row.indicator.name}: at ${reading} it breaks the assumption that it stays ${bound}. ${escalation.reference} is open for a decision`,
      );
      await recordAudit(tx, {
        action: 'ASSUMPTION_BROKEN',
        entityType: 'Initiative',
        entityId: row.initiativeId,
        after: {
          assumptionId: id,
          value: latest.value,
          date: latest.date,
          escalation: escalation.reference,
        },
      });
      return;
    }

    await tx.initiativeAssumption.update({
      where: { id },
      data: {
        state: after,
        stateSince: now,
        ...(after === 'BROKEN' ? {} : { brokenValue: null, brokenOn: null }),
      },
    });
    if (event === 'HOLDS_AGAIN') {
      await alertAssumption(
        tx,
        row.initiativeId,
        `${verb} for ${row.indicator.name}: at ${reading} the assumption that it stays ${bound} holds again`,
      );
      await recordAudit(tx, {
        action: 'ASSUMPTION_HOLDS_AGAIN',
        entityType: 'Initiative',
        entityId: row.initiativeId,
        after: { assumptionId: id, value: latest?.value, date: latest?.date },
      });
    }
  }

  private async escalationText(
    tx: TenantTransactionClient,
    row: Awaited<ReturnType<AssumptionsService['find']>>,
    reading: string,
  ): Promise<string> {
    const [initiative, organisation] = await Promise.all([
      tx.initiative.findUniqueOrThrow({
        where: { id: row.initiativeId },
        select: { code: true, title: true },
      }),
      tx.organisation.findUniqueOrThrow({
        where: { id: TenantContext.require().organisationId },
        select: { currency: true },
      }),
    ]);
    const parts = [
      `${row.indicator.name} was ${reading}.`,
      `${initiative.code} · ${initiative.title} depends on it staying ${boundWords(row.direction as AssumptionDirection, toNumber(row.threshold), row.indicator.unit)}${row.impact ? `: ${row.impact}` : '.'}`,
    ];
    if (row.benefitAtRisk !== null) {
      const amount = new Intl.NumberFormat('en-GB', {
        style: 'currency',
        currency: organisation.currency,
        maximumFractionDigits: 0,
      }).format(toNumber(row.benefitAtRisk));
      parts.push(`Benefit at risk: ${amount}.`);
    }
    parts.push(
      'Decide whether to go on as planned, change course or pause, and change the assumption if the plan changes.',
    );
    return parts.join(' ');
  }

  private assertOpen(status: InitiativeStatus) {
    if (FINISHED.includes(status))
      throw invalidField(
        'initiativeId',
        'The initiative is closed, so it no longer depends on anything',
      );
  }

  private async find(tx: TenantTransactionClient, id: string) {
    const row = await tx.initiativeAssumption.findUnique({
      where: { id },
      include,
    });
    if (!row) throw notFound();
    return row;
  }

  private async one(
    tx: TenantTransactionClient,
    id: string,
    editable: boolean,
  ): Promise<AssumptionView> {
    const row = await this.find(tx, id);
    const latest = await this.latest(tx, [row.indicatorId]);
    return this.view(row, latest, await this.today(tx), editable);
  }

  private view(
    row: Awaited<ReturnType<AssumptionsService['find']>>,
    latest: Map<string, { date: string; value: number }>,
    today: string,
    editable: boolean,
  ): AssumptionView {
    const point = latest.get(row.indicatorId) ?? null;
    return {
      id: row.id,
      indicator: {
        id: row.indicator.id,
        name: row.indicator.name,
        unit: row.indicator.unit,
        latest: point,
        stale:
          row.indicator.archivedAt === null &&
          isStale(
            row.indicator.frequency as IndicatorFrequency,
            point?.date ?? null,
            today,
          ),
      },
      direction: row.direction as AssumptionDirection,
      threshold: toNumber(row.threshold),
      severity: row.severity,
      benefitAtRisk:
        row.benefitAtRisk === null ? null : toNumber(row.benefitAtRisk),
      impact: row.impact,
      state: row.state as AssumptionState,
      stateSince: row.stateSince.toISOString(),
      broken:
        row.brokenValue !== null && row.brokenOn
          ? { date: toIsoDate(row.brokenOn), value: toNumber(row.brokenValue) }
          : null,
      escalation: row.escalation,
      can: { edit: editable },
    };
  }

  /** The newest value of each indicator. */
  private async latest(tx: TenantTransactionClient, ids: string[]) {
    const out = new Map<string, { date: string; value: number }>();
    const unique = [...new Set(ids)];
    if (unique.length === 0) return out;
    const rows = await tx.indicatorValue.findMany({
      where: { indicatorId: { in: unique } },
      orderBy: [{ indicatorId: 'asc' }, { date: 'desc' }],
      distinct: ['indicatorId'],
      select: { indicatorId: true, date: true, value: true },
    });
    for (const r of rows)
      out.set(r.indicatorId, { date: toIsoDate(r.date), value: toNumber(r.value) });
    return out;
  }

  private async today(tx: TenantTransactionClient): Promise<string> {
    const organisation = await tx.organisation.findUniqueOrThrow({
      where: { id: TenantContext.require().organisationId },
      select: { timezone: true },
    });
    return localClock(this.clock.now(), organisation.timezone).date;
  }
}
