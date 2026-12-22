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
import { loadInflation, realTerms } from '../indicators/market-figures.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { isBaselineLocked } from '../../domain/delivery/lifecycle.js';
import {
  changesExpected,
  isQuarterEnd,
  type ProfileRow,
  profileTotals,
  quarterEndOf,
  quarterEndsBetween,
  quarterLabel,
} from '../../domain/performance/benefit-profile.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  TenantContext,
  TenantPrismaService,
  type TenantTransactionClient,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import {
  type InitiativeForWrite,
  loadForWrite,
} from '../delivery/write-access.js';
import { personSelect, toPersonRef } from '../people/person.js';
import { periodNotFound } from '../reporting/periods.service.js';
import type {
  BenefitView,
  CreateBenefitInput,
  InitiativeBenefits,
  PersonRef,
  RecordBenefitActualInput,
  UpdateBenefitInput,
  VerifyBenefitActualInput,
} from '@sims/contracts';

interface Access {
  initiative: InitiativeForWrite;
  office: boolean;
  /** Office, owner, sponsor or benefits owner, and not cancelled. */
  accountable: boolean;
  expectedLocked: boolean;
}

const benefitNotFound = () =>
  new NotFoundException({
    code: 'BENEFIT_NOT_FOUND',
    message: 'Benefit not found.',
  });

const notAccountable = () =>
  new ForbiddenException({
    code: 'NOT_ACCOUNTABLE',
    message:
      'Only the Strategy Office and this initiative’s owner, sponsor or benefits owner can change its benefits.',
  });

const expectedLocked = () =>
  new ConflictException({
    code: 'BENEFIT_EXPECTED_LOCKED',
    message:
      'Expected benefits are locked once delivery has started. Re-forecast instead, or ask the Strategy Office to change them.',
  });

const toRows = (
  profile: readonly {
    periodEnd: string;
    expected: number;
    forecast: number | null;
  }[],
): ProfileRow[] =>
  [...profile].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));

/**
 * Benefits per initiative (ADR-044): the expected profile by quarter,
 * re-forecasts, and realised value per reporting period. Owners, sponsors
 * and benefits owners record realised value; the Strategy Office verifies
 * it. Only verified value counts, here and on Performance and benefits.
 */
@Injectable()
export class BenefitsService {
  constructor(
    private readonly db: TenantPrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  sheet(
    viewer: AuthContext,
    initiativeId: string,
  ): Promise<InitiativeBenefits> {
    return this.db.transaction((tx) => this.build(tx, viewer, initiativeId));
  }

  async create(
    caller: AuthContext,
    initiativeId: string,
    input: CreateBenefitInput,
  ): Promise<InitiativeBenefits> {
    return this.db.transaction(async (tx) => {
      const access = await this.access(tx, caller, initiativeId);
      if (!access.accountable) throw notAccountable();
      if (access.expectedLocked && !access.office) throw expectedLocked();
      assertQuarterEnds(input.profile);

      const { organisationId } = TenantContext.require();
      const rows = toRows(input.profile);
      const totals = profileTotals(rows);
      const id = uuidv7();
      await tx.benefit.create({
        data: {
          id,
          organisationId,
          initiativeId,
          name: input.name,
          type: input.type,
          unit:
            input.type === 'FINANCIAL'
              ? await this.currency(tx, organisationId)
              : input.unit,
          description: input.description,
          expectedValue: totals.expected,
          expectedBy: totals.expectedBy
            ? new Date(`${totals.expectedBy}T00:00:00Z`)
            : null,
        },
      });
      await this.writeProfile(tx, id, rows);
      await recordAudit(tx, {
        action: 'BENEFIT_ADDED',
        entityType: 'Benefit',
        entityId: id,
        after: {
          initiative: access.initiative.code,
          name: input.name,
          type: input.type,
          expected: totals.expected,
        },
      });
      return this.build(tx, caller, initiativeId);
    });
  }

  async update(
    caller: AuthContext,
    benefitId: string,
    input: UpdateBenefitInput,
  ): Promise<InitiativeBenefits> {
    return this.db.transaction(async (tx) => {
      const benefit = await this.findBenefit(tx, benefitId);
      const access = await this.access(tx, caller, benefit.initiativeId);
      if (!access.accountable) throw notAccountable();

      const current = benefit.profile.map((p) => ({
        periodEnd: toIsoDate(p.periodEnd),
        expected: toNumber(p.expectedValue),
        forecast: toNumber(p.forecastValue),
      }));
      const data: {
        name?: string;
        unit?: string;
        description?: string | null;
        expectedValue?: number;
        expectedBy?: Date | null;
      } = {};
      if (input.name !== undefined) data.name = input.name;
      if (input.description !== undefined) data.description = input.description;
      if (input.unit !== undefined && benefit.type === 'NON_FINANCIAL')
        data.unit = input.unit;

      let reforecast = false;
      if (input.profile) {
        assertQuarterEnds(input.profile);
        const rows = toRows(input.profile);
        if (changesExpected(current, rows)) {
          if (access.expectedLocked && !access.office) throw expectedLocked();
        }
        reforecast = rows.some((r) => r.forecast !== null);
        const totals = profileTotals(rows);
        data.expectedValue = totals.expected;
        data.expectedBy = totals.expectedBy
          ? new Date(`${totals.expectedBy}T00:00:00Z`)
          : null;
        await tx.benefitProfile.deleteMany({ where: { benefitId } });
        await this.writeProfile(tx, benefitId, rows);
      }
      await tx.benefit.update({ where: { id: benefitId }, data });
      await recordAudit(tx, {
        action: 'BENEFIT_CHANGED',
        entityType: 'Benefit',
        entityId: benefitId,
        before: {
          name: benefit.name,
          expected: toNumber(benefit.expectedValue),
          ...(input.profile ? { profile: current } : {}),
        },
        after: {
          ...input,
          ...(input.profile ? { reforecast } : {}),
        },
      });
      return this.build(tx, caller, benefit.initiativeId);
    });
  }

  async remove(
    caller: AuthContext,
    benefitId: string,
  ): Promise<InitiativeBenefits> {
    return this.db.transaction(async (tx) => {
      const benefit = await this.findBenefit(tx, benefitId);
      const access = await this.access(tx, caller, benefit.initiativeId);
      if (!access.accountable) throw notAccountable();
      if (!access.office && (access.expectedLocked || benefit.actuals.length))
        throw new ConflictException({
          code: 'BENEFIT_IN_USE',
          message:
            'This benefit has started counting. Ask the Strategy Office to remove it.',
        });
      await tx.benefit.delete({ where: { id: benefitId } });
      await recordAudit(tx, {
        action: 'BENEFIT_REMOVED',
        entityType: 'Benefit',
        entityId: benefitId,
        before: {
          initiative: access.initiative.code,
          name: benefit.name,
          expected: toNumber(benefit.expectedValue),
        },
      });
      return this.build(tx, caller, benefit.initiativeId);
    });
  }

  async record(
    caller: AuthContext,
    benefitId: string,
    input: RecordBenefitActualInput,
  ): Promise<InitiativeBenefits> {
    return this.db.transaction(async (tx) => {
      const benefit = await this.findBenefit(tx, benefitId);
      const access = await this.access(tx, caller, benefit.initiativeId);
      if (!access.accountable) throw notAccountable();
      const period = await this.openPeriod(
        tx,
        access.initiative.planId,
        input.periodId,
      );
      const existing = benefit.actuals.find((a) => a.periodId === period.id);
      if (!access.office && existing?.verifiedAt)
        throw new ConflictException({
          code: 'BENEFIT_ACTUAL_VERIFIED',
          message: `The ${period.name} figure is already verified. Ask the Strategy Office to correct it.`,
        });

      const verification = access.office
        ? { verifiedById: caller.membershipId, verifiedAt: this.clock.now() }
        : { verifiedById: null, verifiedAt: null };
      const values = {
        realisedValue: input.realised,
        evidence: input.evidence,
        recordedById: caller.membershipId,
        ...verification,
      };
      await tx.benefitActual.upsert({
        where: { benefitId_periodId: { benefitId, periodId: period.id } },
        create: {
          id: uuidv7(),
          organisationId: TenantContext.require().organisationId,
          benefitId,
          periodId: period.id,
          ...values,
        },
        update: values,
      });
      await this.rollUp(tx, benefitId);
      await recordAudit(tx, {
        action: 'BENEFIT_REALISED_RECORDED',
        entityType: 'Benefit',
        entityId: benefitId,
        before: existing
          ? { realised: toNumber(existing.realisedValue) }
          : undefined,
        after: {
          period: period.name,
          realised: input.realised,
          verified: access.office,
        },
      });
      return this.build(tx, caller, benefit.initiativeId);
    });
  }

  async verify(
    caller: AuthContext,
    benefitId: string,
    input: VerifyBenefitActualInput,
  ): Promise<InitiativeBenefits> {
    return this.db.transaction(async (tx) => {
      const benefit = await this.findBenefit(tx, benefitId);
      const access = await this.access(tx, caller, benefit.initiativeId);
      const period = await this.openPeriod(
        tx,
        access.initiative.planId,
        input.periodId,
      );
      const actual = benefit.actuals.find((a) => a.periodId === period.id);
      if (!actual)
        throw new ConflictException({
          code: 'BENEFIT_ACTUAL_MISSING',
          message: `Nothing is recorded for ${period.name} yet.`,
        });
      if (!actual.verifiedAt) {
        await tx.benefitActual.update({
          where: { id: actual.id },
          data: {
            verifiedById: caller.membershipId,
            verifiedAt: this.clock.now(),
          },
        });
        await this.rollUp(tx, benefitId);
        await recordAudit(tx, {
          action: 'BENEFIT_REALISED_VERIFIED',
          entityType: 'Benefit',
          entityId: benefitId,
          after: {
            period: period.name,
            realised: toNumber(actual.realisedValue),
          },
        });
      }
      return this.build(tx, caller, benefit.initiativeId);
    });
  }

  // ----------------------------------------------------------------- helpers

  private async access(
    tx: TenantTransactionClient,
    caller: AuthContext,
    initiativeId: string,
  ): Promise<Access> {
    const { initiative, relation } = await loadForWrite(
      tx,
      caller,
      initiativeId,
      { requireRelation: false },
    );
    const office = relation === 'OFFICE';
    const related =
      relation !== 'NONE' || initiative.benefitsOwnerId === caller.membershipId;
    return {
      initiative,
      office,
      accountable: related && (office || initiative.status !== 'CANCELLED'),
      expectedLocked: isBaselineLocked(initiative.status),
    };
  }

  private async findBenefit(tx: TenantTransactionClient, benefitId: string) {
    // Row-level security keeps other organisations' benefits invisible;
    // sensitive initiatives are checked by access().
    const benefit = await tx.benefit.findUnique({
      where: { id: benefitId },
      include: {
        profile: { orderBy: { periodEnd: 'asc' } },
        actuals: true,
      },
    });
    if (!benefit) throw benefitNotFound();
    return benefit;
  }

  private async openPeriod(
    tx: TenantTransactionClient,
    planId: string,
    periodId: string,
  ) {
    const period = await tx.reportingPeriod.findUnique({
      where: { id: periodId },
      select: { id: true, name: true, planId: true, status: true },
    });
    if (!period || period.planId !== planId) throw periodNotFound();
    if (period.status === 'LOCKED')
      throw new ConflictException({
        code: 'PERIOD_LOCKED',
        message: `${period.name} is locked; its figures are part of the record.`,
      });
    return period;
  }

  private async currency(tx: TenantTransactionClient, organisationId: string) {
    const organisation = await tx.organisation.findUniqueOrThrow({
      where: { id: organisationId },
      select: { currency: true },
    });
    return organisation.currency;
  }

  private async writeProfile(
    tx: TenantTransactionClient,
    benefitId: string,
    rows: readonly ProfileRow[],
  ) {
    const { organisationId } = TenantContext.require();
    const kept = rows.filter((r) => r.expected !== 0 || r.forecast !== null);
    if (!kept.length) return;
    await tx.benefitProfile.createMany({
      data: kept.map((r) => ({
        id: uuidv7(),
        organisationId,
        benefitId,
        periodEnd: new Date(`${r.periodEnd}T00:00:00Z`),
        expectedValue: r.expected,
        forecastValue: r.forecast,
      })),
    });
  }

  /** Keeps the benefit's realised-to-date equal to its verified figures. */
  private async rollUp(tx: TenantTransactionClient, benefitId: string) {
    const sum = await tx.benefitActual.aggregate({
      where: { benefitId, verifiedAt: { not: null } },
      _sum: { realisedValue: true },
    });
    await tx.benefit.update({
      where: { id: benefitId },
      data: { realisedToDate: sum._sum.realisedValue ?? 0 },
    });
  }

  private async build(
    tx: TenantTransactionClient,
    viewer: AuthContext,
    initiativeId: string,
  ): Promise<InitiativeBenefits> {
    const access = await this.access(tx, viewer, initiativeId);
    const { initiative } = access;
    const { organisationId } = TenantContext.require();
    const today = toIsoDate(this.clock.now());

    const [details, plan, currency, benefits, periods] = await Promise.all([
      tx.initiative.findUniqueOrThrow({
        where: { id: initiativeId },
        select: { title: true },
      }),
      tx.strategicPlan.findUniqueOrThrow({
        where: { id: initiative.planId },
        select: { startDate: true, endDate: true },
      }),
      this.currency(tx, organisationId),
      tx.benefit.findMany({
        where: { initiativeId },
        orderBy: { createdAt: 'asc' },
        include: {
          profile: { orderBy: { periodEnd: 'asc' } },
          actuals: {
            include: {
              period: {
                select: { id: true, name: true, endDate: true, status: true },
              },
            },
          },
        },
      }),
      tx.reportingPeriod.findMany({
        where: {
          planId: initiative.planId,
          status: { not: 'LOCKED' },
          startDate: { lte: new Date(`${today}T00:00:00Z`) },
        },
        orderBy: { endDate: 'desc' },
        select: { id: true, name: true, endDate: true },
      }),
    ]);

    const peopleIds = new Set<string>();
    for (const benefit of benefits)
      for (const actual of benefit.actuals) {
        if (actual.recordedById) peopleIds.add(actual.recordedById);
        if (actual.verifiedById) peopleIds.add(actual.verifiedById);
      }
    const people = new Map<string, PersonRef>(
      (
        await tx.membership.findMany({
          where: { id: { in: [...peopleIds] } },
          ...personSelect,
        })
      ).map((m) => [m.id, toPersonRef(m)!]),
    );
    const person = (id: string | null) =>
      (id ? people.get(id) : undefined) ?? null;

    const editable = access.accountable;
    const editExpected = editable && (access.office || !access.expectedLocked);
    const canRecord = editable && periods.length > 0;

    const views = benefits.map((benefit): BenefitView => {
      const profile = benefit.profile.map((p) => ({
        periodEnd: toIsoDate(p.periodEnd),
        expected: toNumber(p.expectedValue),
        forecast: toNumber(p.forecastValue),
      }));
      const totals = profileTotals(profile);
      const realisedByQuarter = new Map<string, number>();
      let realisedToDate = 0;
      let awaiting = 0;
      for (const actual of benefit.actuals) {
        const value = toNumber(actual.realisedValue);
        if (actual.verifiedAt) {
          realisedToDate += value;
          const quarter = quarterEndOf(toIsoDate(actual.period.endDate));
          realisedByQuarter.set(
            quarter,
            (realisedByQuarter.get(quarter) ?? 0) + value,
          );
        } else awaiting += value;
      }
      const quarterEnds = [
        ...new Set([
          ...profile.map((p) => p.periodEnd),
          ...realisedByQuarter.keys(),
        ]),
      ].sort();
      const byEnd = new Map(profile.map((p) => [p.periodEnd, p]));
      const pendingInOpen = benefit.actuals.some(
        (a) => !a.verifiedAt && a.period.status !== 'LOCKED',
      );
      return {
        id: benefit.id,
        name: benefit.name,
        type: benefit.type,
        unit: benefit.unit,
        description: benefit.description,
        expected: totals.expected,
        expectedBy: totals.expectedBy,
        forecast: totals.forecast,
        realisedToDate,
        awaitingVerification: awaiting,
        quarters: quarterEnds.map((periodEnd) => ({
          periodEnd,
          label: quarterLabel(periodEnd),
          expected: byEnd.get(periodEnd)?.expected ?? 0,
          forecast: byEnd.get(periodEnd)?.forecast ?? null,
          realised: realisedByQuarter.get(periodEnd) ?? 0,
        })),
        actuals: benefit.actuals
          .slice()
          .sort(
            (a, b) => b.period.endDate.getTime() - a.period.endDate.getTime(),
          )
          .map((actual) => ({
            period: {
              id: actual.period.id,
              name: actual.period.name,
              endDate: toIsoDate(actual.period.endDate),
              status: actual.period.status,
            },
            realised: toNumber(actual.realisedValue),
            evidence: actual.evidence,
            verified: !!actual.verifiedAt,
            recordedBy: person(actual.recordedById),
            verifiedBy: person(actual.verifiedById),
          })),
        can: {
          edit: editable,
          editExpected,
          remove:
            editable &&
            (access.office ||
              (!access.expectedLocked && benefit.actuals.length === 0)),
          record: canRecord,
          verify: access.office && pendingInOpen,
        },
      };
    });

    const financial = views.filter((b) => b.type === 'FINANCIAL');
    const inflation = await loadInflation(tx);
    const real = inflation
      ? realTerms(
          inflation,
          toIsoDate(plan.startDate),
          today,
          benefits
            .filter((b) => b.type === 'FINANCIAL')
            .flatMap((b) =>
              b.actuals
                .filter((a) => a.verifiedAt)
                .map((a) => ({
                  on: toIsoDate(a.period.endDate),
                  amount: toNumber(a.realisedValue),
                })),
            ),
        )
      : null;
    const add = (pick: (b: BenefitView) => number) =>
      financial.reduce((sum, b) => sum + pick(b), 0);

    return {
      initiative: {
        id: initiative.id,
        code: initiative.code,
        title: details.title,
        status: initiative.status,
      },
      currency,
      benefits: views,
      totals: {
        expected: add((b) => b.expected),
        forecast: add((b) => b.forecast),
        realisedToDate: add((b) => b.realisedToDate),
        awaitingVerification: add((b) => b.awaitingVerification),
      },
      real,
      planQuarters: quarterEndsBetween(
        toIsoDate(plan.startDate),
        toIsoDate(plan.endDate),
      ).map((periodEnd) => ({ periodEnd, label: quarterLabel(periodEnd) })),
      openPeriods: periods.map((p) => ({
        id: p.id,
        name: p.name,
        endDate: toIsoDate(p.endDate),
      })),
      can: {
        add: editExpected,
        expectedLocked: access.expectedLocked && !access.office,
      },
    };
  }
}

function assertQuarterEnds(profile: readonly { periodEnd: string }[]) {
  const errors = profile.flatMap((row, index) =>
    isQuarterEnd(row.periodEnd)
      ? []
      : [
          {
            path: `profile.${index}.periodEnd`,
            message: 'Use the last day of a quarter, e.g. 2026-09-30',
            code: 'custom',
          },
        ],
  );
  if (errors.length)
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: 'Some fields are missing or invalid.',
      errors,
    });
}
