import type { PackSection } from '@sims/contracts';
import { HEALTH_LABEL, longDate, percent } from './formatting.js';

type GroupSection = Extract<PackSection, { key: 'group_companies' }>;
type Company = GroupSection['companies'][number];

/** Under the companies table, in every format. */
export const GROUP_NOTE =
  'Each company’s figures come from its own latest locked cycle, as approved by its management. Figures are never added up across companies.';
export const CONTRIBUTIONS_TITLE = 'Group objectives across the companies';
export const NO_CONTRIBUTIONS =
  'No company has linked its objectives to the group’s yet.';

export const COMPANY_HEADINGS = [
  'Company',
  'Figures from',
  'Initiatives',
  'On track',
  'At risk',
  'Delayed',
  'Unknown',
  'Verified',
  'Planned',
];

/** "September 2026, locked 8 Oct 2026", or "Not yet reported". */
export const reportedText = (company: Company) =>
  company.reported
    ? `${company.reported.period}, locked ${longDate(company.reported.lockedAt)}`
    : 'Not yet reported';

export const companyName = (company: Company) =>
  company.holding ? `${company.name} (holding company)` : company.name;

export function companyRows(companies: readonly Company[]): string[][] {
  return companies.map((c) => [
    companyName(c),
    reportedText(c),
    String(c.initiatives),
    String(c.onTrack),
    String(c.atRisk),
    String(c.delayed),
    String(c.unknown),
    percent(c.verifiedProgress),
    percent(c.plannedProgress),
  ]);
}

export const CONTRIBUTION_HEADINGS = [
  'Group objective',
  'Company',
  'Their objective',
  'Health',
  'Execution',
  'Impact',
];

export function contributionRows(
  rows: readonly GroupSection['contributions'][number][],
): string[][] {
  return rows.map((r) => [
    `${r.groupCode} ${r.groupTitle}`,
    r.company,
    `${r.code} ${r.title}`,
    HEALTH_LABEL[r.health],
    percent(r.executionScore),
    percent(r.impactScore),
  ]);
}
