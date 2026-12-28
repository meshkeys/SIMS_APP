/**
 * The SIMS API contract: every request and response shape as a zod schema,
 * with its TypeScript type. The server validates requests with these schemas
 * and its responses must match them; the web app uses the same schemas for
 * forms and the same types for data.
 */
// First: plain-English validation messages for every schema below.
export * from './zod-messages.js';
export * from './enums.js';
export * from './common.js';
export * from './roles.js';
export * from './messages.js';
export * from './auth.js';
export * from './invitations.js';
export * from './people.js';
export * from './strategy.js';
export * from './kpis.js';
export * from './responses.js';
export * from './alerts.js';
export * from './indicators.js';
export * from './early-warning.js';
export * from './realignment.js';
export * from './licence.js';
export * from './groups.js';
export * from './questions.js';
export * from './delivery.js';
export * from './reporting.js';
export * from './governance.js';
export * from './escalations.js';
export * from './documents.js';
export * from './reports.js';
export * from './rulesets.js';
export * from './decision-rights.js';
export * from './ruleset-changes.js';
export * from './rulesets-api.js';
export * from './admin.js';
export * from './onboarding.js';
export * from './dashboard.js';
export * from './performance.js';
export * from './update-checklist.js';
export * from './plan-import.js';
export * from './oversight.js';
export * from './delivery-oversight.js';
export * from './reminders.js';
export * from './benefits.js';
export * from './projects.js';
export * from './project-budget.js';
export * from './meetings.js';
export * from './routes.js';
export * from './openapi.js';
