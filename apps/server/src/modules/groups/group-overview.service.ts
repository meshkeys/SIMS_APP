import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toNumber } from '../../common/data/numbers.js';
import { overseesGroup } from '../../domain/groups/oversight.js';
import type { OrganisationStatus } from '../../generated/prisma/enums.js';
import {
  PrismaService,
  TenantPrismaService,
} from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import type { GroupOverview } from '@sims/contracts';

/** What Postgres returns for a numeric column. */
type Decimal = { toNumber(): number } | number | string;

/** A row of sims_group_overview(). */
interface OverviewRow {
  organisation_id: string;
  name: string;
  relation: 'PARENT' | 'SUBSIDIARY';
  status: OrganisationStatus;
  currency: string;
  active_initiatives: number;
  on_hold_initiatives: number;
  green: number;
  amber: number;
  red: number;
  unknown: number;
  verified_progress: Decimal | null;
  planned_progress: Decimal | null;
  open_risks: number;
  high_risks: number;
  open_issues: number;
  baseline_budget: Decimal | null;
  spent: Decimal | null;
  last_period_name: string | null;
  last_period_locked_at: Date | null;
}

/**
 * Group oversight (slice 56d, ADR-076): every company of a group side by
 * side, from its holding company. Totals only, from one narrow SECURITY
 * DEFINER function called with the caller's own organisation.
 */
@Injectable()
export class GroupOverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly db: TenantPrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async overview(viewer: AuthContext): Promise<GroupOverview> {
    const membership = await this.db.client.membership.findUnique({
      where: { id: viewer.membershipId },
      select: { groupRole: true },
    });
    if (!overseesGroup({ ...viewer, groupRole: membership?.groupRole }))
      throw new ForbiddenException({
        code: 'NOT_GROUP_OVERSEER',
        message:
          'The group view is for people with a group role, the Strategy Office and the MD/CEO of the holding company.',
      });
    const rows = await this.prisma.$queryRaw<OverviewRow[]>`
      SELECT * FROM sims_group_overview(
        ${viewer.organisationId}::uuid, ${this.clock.now()}::timestamp)`;
    return {
      companies: rows.map((row) => ({
        id: row.organisation_id,
        name: row.name,
        relation: row.relation,
        status: row.status,
        currency: row.currency,
        initiatives: {
          active: row.active_initiatives,
          onHold: row.on_hold_initiatives,
          health: {
            GREEN: row.green,
            AMBER: row.amber,
            RED: row.red,
            UNKNOWN: row.unknown,
          },
        },
        progress: {
          verified: toNumber(row.verified_progress),
          planned: toNumber(row.planned_progress),
        },
        risks: {
          open: row.open_risks,
          high: row.high_risks,
          issues: row.open_issues,
        },
        budget: {
          baseline: toNumber(row.baseline_budget),
          spent: toNumber(row.spent),
        },
        lastLockedPeriod:
          row.last_period_name && row.last_period_locked_at
            ? {
                name: row.last_period_name,
                lockedAt: row.last_period_locked_at.toISOString(),
              }
            : null,
      })),
    };
  }
}
