import type { Role } from './enums.js';

/** Human-readable role names, for emails and the web app. */
export const ROLE_LABELS: Record<Role, string> = {
  BOARD: 'Board member',
  CEO: 'MD/CEO',
  STRATEGY_OFFICE: 'Strategy Office',
  EXECUTIVE_SPONSOR: 'Head of unit (executive sponsor)',
  INITIATIVE_OWNER: 'Initiative owner',
  TASK_OWNER: 'Task owner',
  SYSTEM_ADMIN: 'System administrator',
  INTERNAL_AUDIT: 'Internal audit',
};

/** Roles that may invite people into an organisation. */
export const INVITER_ROLES = [
  'SYSTEM_ADMIN',
  'STRATEGY_OFFICE',
] as const satisfies readonly Role[];

/** Roles that may change the strategic plan, its framework, elements and KPIs. */
export const STRATEGY_EDITOR_ROLES = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
] as const satisfies readonly Role[];

/**
 * Roles that may add objectives (and lower levels) under any pillar: the
 * strategy editors and every manager running a unit. Pillars and the plan
 * itself stay with the strategy editors; a head of unit edits or removes only
 * the objectives they own.
 */
export const OBJECTIVE_AUTHOR_ROLES = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
  'CEO',
  'EXECUTIVE_SPONSOR',
] as const satisfies readonly Role[];

/**
 * Roles that review initiatives. There is no approval step: initiatives go
 * ahead and show "to be reviewed" until one of these marks them reviewed.
 */
export const REVIEWER_ROLES = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
  'CEO',
] as const satisfies readonly Role[];

/**
 * Roles that may read issued report packs. Board members see packs written
 * for the Board only.
 */
export const REPORT_READER_ROLES = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
  'CEO',
  'EXECUTIVE_SPONSOR',
  'BOARD',
  'INTERNAL_AUDIT',
] as const satisfies readonly Role[];

/**
 * Roles that oversee the plan: what is missing, overdue or off track
 * (ADR-042). They watch and follow up; heads of unit do the planning.
 */
export const OVERSIGHT_ROLES = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
  'CEO',
  'BOARD',
] as const satisfies readonly Role[];

/**
 * Roles that keep the register of every meeting (ADR-049): they see each
 * meeting's title, date, chair and follow-up, and read those not marked
 * confidential. They change none they do not run.
 */
export const MEETING_REGISTER_ROLES = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
] as const satisfies readonly Role[];

/** Roles that may propose new initiatives. */
export const PROPOSER_ROLES = [
  'STRATEGY_OFFICE',
  'SYSTEM_ADMIN',
  'EXECUTIVE_SPONSOR',
  'INITIATIVE_OWNER',
] as const satisfies readonly Role[];

/**
 * Roles only a System Administrator can hand out. Stops anyone with invite
 * rights from creating a new administrator (privilege escalation).
 */
export const ADMIN_ONLY_ROLES: readonly Role[] = ['SYSTEM_ADMIN'];
