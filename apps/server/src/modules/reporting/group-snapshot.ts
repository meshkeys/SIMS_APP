import { toNumber } from '../../common/data/numbers.js';
import type { SnapshotGroupCompany } from '../../domain/reports/snapshot-data.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Health } from '../../generated/prisma/enums.js';

interface GroupSnapshotRow {
  organisation_id: string;
  name: string;
  period_name: string | null;
  locked_at: Date | null;
  initiatives: number;
  green: number;
  amber: number;
  red: number;
  unknown: number;
  verified_progress: Prisma.Decimal | null;
  planned_progress: Prisma.Decimal | null;
  contributions: SnapshotGroupCompany['contributions'];
}

/**
 * What each subsidiary's own latest locked cycle reported, for a holding
 * company's snapshot (slice 56d2, ADR-077). Read through one narrow
 * SECURITY DEFINER function with the caller's own organisation, so a
 * subsidiary or a company alone gets an empty list.
 */
export async function captureGroup(
  tx: Prisma.TransactionClient,
  organisationId: string,
  at: Date,
): Promise<SnapshotGroupCompany[]> {
  const rows = await tx.$queryRaw<GroupSnapshotRow[]>`
    SELECT * FROM sims_group_snapshots(${organisationId}::uuid, ${at}::timestamp)`;
  return rows.map((row) => ({
    organisationId: row.organisation_id,
    name: row.name,
    reported:
      row.period_name && row.locked_at
        ? { period: row.period_name, lockedAt: row.locked_at.toISOString() }
        : null,
    initiatives: row.initiatives,
    byHealth: {
      GREEN: row.green,
      AMBER: row.amber,
      RED: row.red,
      UNKNOWN: row.unknown,
    } satisfies Record<Health, number>,
    verifiedProgress: toNumber(row.verified_progress),
    plannedProgress: toNumber(row.planned_progress),
    contributions: row.contributions,
  }));
}
