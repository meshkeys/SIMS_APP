import type {
  Health,
  InitiativeStatus,
  Role,
  Trajectory,
} from '../../generated/prisma/enums.js';
import type { RealignmentDecisionKind } from '@sims/contracts';
import type { BenefitYear } from '../performance/benefits.js';

/**
 * What a locked cycle freezes for reporting (`ReportSnapshot.data`, kind
 * PERIOD_LOCK, version 2). Board packs are assembled from this alone, so a
 * pack always matches what management approved, however the live data has
 * moved since. Version 1 snapshots (initiatives only) cannot build packs.
 */
export interface SnapshotDataV2 {
  version: 2;
  period: { id: string; name: string; startDate: string; endDate: string };
  lockedAt: string;
  plan: { name: string };
  thresholds: { lowValueThresholdPct: number };
  totals: {
    initiatives: number;
    byHealth: Record<Health, number>;
  };
  initiatives: SnapshotInitiative[];
  /** The whole strategy tree with its rolled-up scores. */
  elements: SnapshotElement[];
  kpis: SnapshotKpi[];
  /** Decisions still open when the cycle locked. */
  decisions: SnapshotDecision[];
  /**
   * Board questions and interventions open, answered or closed during the
   * period (slice 56b2). Missing on snapshots taken before it: none.
   */
  matters?: SnapshotMatter[];
  /**
   * In a holding company, what each subsidiary's own latest locked cycle
   * reported when this one locked (slice 56d2). Empty for a company with no
   * subsidiaries; missing on snapshots taken before it.
   */
  group?: SnapshotGroupCompany[];
  /**
   * Quarterly reviews closed since the board period before this one was
   * locked (slice 51h). Missing on snapshots taken before it: none.
   */
  reviews?: SnapshotReview[];
  escalations: { byLevel: { level: number; name: string; open: number }[] };
  benefits: { currency: string; year: number } & Pick<
    BenefitYear,
    'expected' | 'expectedToDate' | 'realisedToDate' | 'realisedPctOfExpected'
  > & {
      quarters: {
        label: string;
        expected: number;
        realised: number | null;
        forecast: number | null;
      }[];
    };
}

export interface SnapshotInitiative {
  initiativeId: string;
  code: string;
  title: string;
  status: InitiativeStatus;
  isSensitive: boolean;
  /** Primary objective, and the top-level element (pillar) above it. */
  homeElementId: string | null;
  pillarId: string | null;
  owner: string | null;
  health: Health;
  calculatedHealth: Health;
  overridden: boolean;
  verifiedProgress: number;
  plannedProgress: number;
  impactScore: number | null;
  impactSummary: string | null;
  /**
   * The period was locked while this initiative's update was still submitted
   * or challenged (slice 56g). Missing in older snapshots: read as false.
   */
  updateUnfinished?: boolean;
}

export interface SnapshotElement {
  id: string;
  parentId: string | null;
  code: string;
  title: string;
  health: Health;
  executionScore: number | null;
  impactScore: number | null;
}

export interface SnapshotKpi {
  code: string;
  name: string;
  unit: string;
  elementId: string;
  baseline: number | null;
  target: number | null;
  latestValue: number | null;
  trajectory: Trajectory;
}

export interface SnapshotDecision {
  reference: string;
  title: string;
  requiredFrom: Role;
  initiativeId: string | null;
  dueDate: string | null;
}

export interface SnapshotMatter {
  kind: 'QUESTION' | 'INTERVENTION';
  status: 'OPEN' | 'ANSWERED' | 'CLOSED';
  /** "DIG-004 · Launch Digital Investment Platform", "KPI K1 · Deposits". */
  subject: string;
  /** The initiative it sits under, if any: the Board does not see sensitive ones. */
  initiativeId: string | null;
  askedBy: string;
  askedOn: string;
  question: string;
  /** The latest reply from someone other than the asker. */
  answer: string | null;
  answeredBy: string | null;
  closedOn: string | null;
}

export interface SnapshotReview {
  title: string;
  closedOn: string;
  closedBy: string | null;
  summary: string | null;
  /** How many initiatives got each decision. */
  counts: Record<RealignmentDecisionKind, number>;
  /** Decisions other than a plain continue at the same priority. */
  changes: {
    initiativeId: string;
    code: string;
    title: string;
    isSensitive: boolean;
    decision: RealignmentDecisionKind;
    priorityBefore: number | null;
    priority: number;
    reason: string | null;
  }[];
}

export interface SnapshotGroupCompany {
  organisationId: string;
  name: string;
  /** Its latest locked cycle, or null when it has not locked one yet. */
  reported: { period: string; lockedAt: string } | null;
  initiatives: number;
  byHealth: Record<Health, number>;
  /** Averages over its active initiatives; null when it has none. */
  verifiedProgress: number | null;
  plannedProgress: number | null;
  /** Its elements linked to this company's, as scored at its lock. */
  contributions: {
    groupElementId: string;
    groupCode: string;
    groupTitle: string;
    code: string;
    title: string;
    health: Health;
    executionScore: number | null;
    impactScore: number | null;
  }[];
}

/** True for snapshots that hold everything a pack needs. */
export function isPackReady(data: unknown): data is SnapshotDataV2 {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { version?: unknown }).version === 2
  );
}
