import type {
  BudgetImportCounts,
  ProjectImportCounts,
  ProjectStatus,
  ResourceStatus,
  ResourceType,
  TaskStatus,
} from '@sims/contracts';
import { plural } from '@/lib/format';
import type { Tone } from '@/lib/health';

export const PROJECT_STATUS: Record<
  ProjectStatus,
  { label: string; tone: Tone }
> = {
  PLANNING: { label: 'Planning', tone: 'info' },
  ACTIVE: { label: 'Active', tone: 'success' },
  ON_HOLD: { label: 'On hold', tone: 'warning' },
  COMPLETED: { label: 'Completed', tone: 'neutral' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

export const TASK_STATUS: Record<TaskStatus, { label: string; tone: Tone }> = {
  TODO: { label: 'To do', tone: 'neutral' },
  IN_PROGRESS: { label: 'In progress', tone: 'info' },
  DONE: { label: 'Done', tone: 'success' },
  BLOCKED: { label: 'Blocked', tone: 'danger' },
};

/** Who holds it: a member, someone invited, or nobody yet. */
export function holderName(
  person: { name: string } | null,
  invitee: { name: string | null; email: string } | null,
): string | null {
  if (person) return person.name;
  if (invitee) return `${invitee.name ?? invitee.email} (invited)`;
  return null;
}

/** "Kemi Ade, Head of HR": who holds a task or action item, with their designation. */
export function holderLabel(
  person: { name: string; jobTitle: string | null } | null,
  invitee: { name: string | null; email: string } | null,
): string | null {
  if (person)
    return person.jobTitle ? `${person.name}, ${person.jobTitle}` : person.name;
  return holderName(null, invitee);
}

/** "1 workstream and 3 tasks"; empty when both are 0. */
export function importWords(counts: ProjectImportCounts): string {
  return [
    counts.workstreams ? plural(counts.workstreams, 'workstream') : null,
    counts.tasks ? plural(counts.tasks, 'task') : null,
  ]
    .filter(Boolean)
    .join(' and ');
}

export const RESOURCE_TYPE: Record<ResourceType, string> = {
  PEOPLE: 'People',
  EQUIPMENT: 'Equipment',
  SOFTWARE: 'Software',
  FUNDING: 'Funding',
  SPACE: 'Space',
  SERVICES: 'Services',
  OTHER: 'Other',
};

export const RESOURCE_STATUS: Record<
  ResourceStatus,
  { label: string; tone: Tone }
> = {
  REQUESTED: { label: 'Waiting for approval', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'info' },
  DECLINED: { label: 'Declined', tone: 'danger' },
  SECURED: { label: 'Secured', tone: 'success' },
};

/** "1 budget line and 3 resources"; empty when both are 0. */
export function budgetWords(counts: BudgetImportCounts): string {
  return [
    counts.lines ? plural(counts.lines, 'budget line') : null,
    counts.resources ? plural(counts.resources, 'resource') : null,
  ]
    .filter(Boolean)
    .join(' and ');
}
