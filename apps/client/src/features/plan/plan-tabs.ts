/** The Plan page's tabs, top-down; the open one is in the address. */
export const PLAN_TABS = [
  'objectives',
  'initiatives',
  'tasks',
  'questions',
] as const;
export type PlanTab = (typeof PLAN_TABS)[number];
