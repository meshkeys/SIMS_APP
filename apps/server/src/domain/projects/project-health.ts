/**
 * A project's health and progress, from its tasks and dates (ADR-046).
 * Pure: dates are calendar days as "YYYY-MM-DD", compared as text.
 */
import type {
  Health,
  ProjectStatus,
  ProjectTaskCounts,
  TaskStatus,
} from '@sims/contracts';

export interface HealthTask {
  title: string;
  status: TaskStatus;
  dueDate: string | null;
  isMilestone: boolean;
}

/** Share of overdue tasks that turns a project red. */
const RED_OVERDUE_SHARE = 0.25;

export const isOverdue = (task: HealthTask, today: string) =>
  task.status !== 'DONE' && task.dueDate !== null && task.dueDate < today;

export function taskCounts(
  tasks: HealthTask[],
  today: string,
): ProjectTaskCounts {
  return {
    total: tasks.length,
    done: tasks.filter((t) => t.status === 'DONE').length,
    overdue: tasks.filter((t) => isOverdue(t, today)).length,
    blocked: tasks.filter((t) => t.status === 'BLOCKED').length,
  };
}

/** Share of tasks done, 0–100, one decimal; null with no tasks. */
export function progressOf(counts: ProjectTaskCounts): number | null {
  if (counts.total === 0) return null;
  return Math.round((counts.done / counts.total) * 1000) / 10;
}

/**
 * Green, amber or red:
 * - red: a key milestone is overdue, the end date has passed with work
 *   left, or a quarter or more of the tasks are overdue;
 * - amber: any task overdue or blocked;
 * - green otherwise. Unknown before there are tasks, and once cancelled.
 */
export function projectHealth(input: {
  status: ProjectStatus;
  endDate: string | null;
  tasks: HealthTask[];
  today: string;
}): Health {
  const { status, endDate, tasks, today } = input;
  if (status === 'CANCELLED') return 'UNKNOWN';
  if (status === 'COMPLETED') return 'GREEN';
  if (tasks.length === 0) return 'UNKNOWN';
  const counts = taskCounts(tasks, today);
  const workLeft = counts.done < counts.total;
  if (
    tasks.some((t) => t.isMilestone && isOverdue(t, today)) ||
    (endDate !== null && endDate < today && workLeft) ||
    counts.overdue / counts.total >= RED_OVERDUE_SHARE
  )
    return 'RED';
  if (counts.overdue > 0 || counts.blocked > 0) return 'AMBER';
  return 'GREEN';
}

/** The next key milestone not done: soonest due first, undated last. */
export function nextMilestone(
  tasks: HealthTask[],
): { title: string; dueDate: string | null } | null {
  const open = tasks
    .filter((t) => t.isMilestone && t.status !== 'DONE')
    .sort((a, b) =>
      a.dueDate === b.dueDate
        ? 0
        : a.dueDate === null
          ? 1
          : b.dueDate === null
            ? -1
            : a.dueDate < b.dueDate
              ? -1
              : 1,
    );
  const first = open[0];
  return first ? { title: first.title, dueDate: first.dueDate } : null;
}
