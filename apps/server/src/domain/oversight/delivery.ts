/**
 * Oversight of projects and meetings (slice 48b). Pure: the service loads
 * what the viewer may see, this decides what needs following up. Dates are
 * calendar days as "YYYY-MM-DD", compared as text.
 */
import {
  DELIVERY_OVERDUE_LIMIT,
  type DeliveryHolder,
  type DeliveryOversight,
  type DepartmentWatch,
  type Health,
  type OverdueWork,
  type ProjectStatus,
  type TaskStatus,
  type WatchedProject,
} from '@sims/contracts';
import {
  isOverdue,
  progressOf,
  projectHealth,
  taskCounts,
} from '../projects/project-health.js';
import { overdueWords } from './oversight.js';

export interface DeliveryDepartment {
  id: string;
  name: string;
}

/** A holder with a key to count them by (membership or invitation id). */
export interface DeliveryPerson extends DeliveryHolder {
  key: string;
  department: DeliveryDepartment | null;
}

export interface DeliveryProject {
  id: string;
  code: string;
  name: string;
  status: ProjectStatus;
  endDate: string | null;
  owner: DeliveryPerson | null;
  parts: {
    id: string;
    department: DeliveryDepartment | null;
    hasLead: boolean;
  }[];
  tasks: {
    id: string;
    partId: string;
    title: string;
    status: TaskStatus;
    dueDate: string | null;
    isMilestone: boolean;
    holder: DeliveryPerson | null;
    dueDateMoves: number;
    /** 0 none, 1 those running it, 2 the Strategy Office (slice 48c). */
    escalationLevel: number;
  }[];
}

export interface DeliveryAction {
  id: string;
  title: string;
  status: TaskStatus;
  dueDate: string | null;
  meeting: { id: string; title: string; date: string; confidential: boolean };
  holder: DeliveryPerson | null;
  dueDateMoves: number;
  escalationLevel: number;
}

export interface DeliverySnapshot {
  today: string;
  /** Projects the viewer may see, any status. */
  projects: DeliveryProject[];
  /** Open and done action items of meetings not cancelled. */
  actions: DeliveryAction[];
  /**
   * Null when the viewer does not keep the meeting register; their actions
   * are then only those of meetings they are part of.
   */
  meetings: { upcoming: number; withoutMinutes: number } | null;
}

const RUNNING: readonly ProjectStatus[] = ['PLANNING', 'ACTIVE', 'ON_HOLD'];
const HEALTH_RANK: Record<Health, number> = {
  RED: 0,
  AMBER: 1,
  UNKNOWN: 2,
  GREEN: 3,
};
const NO_DEPARTMENT = 'No department';

const daysLate = (due: string, today: string) =>
  Math.round(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) /
      86_400_000,
  );

const ESCALATED = ['NONE', 'LEAD', 'OFFICE'] as const;
const escalatedTo = (level: number) =>
  ESCALATED[Math.min(Math.max(level, 0), 2)]!;

const holderOf = (p: DeliveryPerson | null): DeliveryHolder | null =>
  p ? { name: p.name, jobTitle: p.jobTitle, invited: p.invited } : null;

export function overseeDelivery(
  snapshot: DeliverySnapshot,
): Omit<DeliveryOversight, 'asAt'> {
  const { today } = snapshot;
  const running = snapshot.projects.filter((p) => RUNNING.includes(p.status));

  // Departments, by id; work with no known department under one row.
  const departments = new Map<string, DepartmentWatch>();
  const row = (d: DeliveryDepartment | null) => {
    const key = d?.id ?? '';
    let entry = departments.get(key);
    if (!entry) {
      entry = {
        id: d?.id ?? null,
        name: d?.name ?? NO_DEPARTMENT,
        parts: 0,
        partsWithoutLead: 0,
        openTasks: 0,
        overdueTasks: 0,
        overdueMilestones: 0,
        openActions: 0,
        overdueActions: 0,
      };
      departments.set(key, entry);
    }
    return entry;
  };

  // People, by key.
  const people = new Map<
    string,
    DeliveryHolder & { overdue: number; open: number }
  >();
  const count = (p: DeliveryPerson | null, overdue: boolean) => {
    if (!p) return;
    const entry = people.get(p.key) ?? { ...holderOf(p)!, overdue: 0, open: 0 };
    entry.open++;
    if (overdue) entry.overdue++;
    people.set(p.key, entry);
  };

  const overdue: (OverdueWork & { late: number })[] = [];
  const projects: WatchedProject[] = running.map((project) => {
    const parts = new Map(project.parts.map((p) => [p.id, p]));
    for (const part of project.parts) {
      const d = row(part.department);
      d.parts++;
      if (!part.hasLead) d.partsWithoutLead++;
    }
    let overdueMilestones = 0;
    for (const task of project.tasks) {
      if (task.status === 'DONE') continue;
      const late = isOverdue(task, today);
      const d = row(parts.get(task.partId)?.department ?? null);
      d.openTasks++;
      if (late) {
        if (task.isMilestone) {
          d.overdueMilestones++;
          overdueMilestones++;
        } else d.overdueTasks++;
      }
      count(task.holder, late);
      if (late)
        overdue.push({
          kind: task.isMilestone ? 'PROJECT_MILESTONE' : 'PROJECT_TASK',
          id: task.id,
          title: task.title,
          from: {
            kind: 'PROJECT',
            id: project.id,
            label: `${project.code} · ${project.name}`,
          },
          holder: holderOf(task.holder),
          department: parts.get(task.partId)?.department?.name ?? null,
          dueDate: task.dueDate!,
          detail: overdueWords(daysLate(task.dueDate!, today)),
          dueDateMoves: task.dueDateMoves,
          escalated: escalatedTo(task.escalationLevel),
          late: daysLate(task.dueDate!, today),
        });
    }
    const counts = taskCounts(project.tasks, today);
    return {
      id: project.id,
      code: project.code,
      name: project.name,
      status: project.status,
      health: projectHealth({
        status: project.status,
        endDate: project.endDate,
        tasks: project.tasks,
        today,
      }),
      progress: progressOf(counts),
      owner: holderOf(project.owner),
      endDate: project.endDate,
      pastEnd:
        project.endDate !== null &&
        project.endDate < today &&
        counts.done < counts.total,
      openTasks: counts.total - counts.done,
      overdueTasks: counts.overdue - overdueMilestones,
      overdueMilestones,
      blockedTasks: counts.blocked,
      partsWithoutLead: project.parts.filter((p) => !p.hasLead).length,
    };
  });

  let confidentialOverdue = 0;
  for (const action of snapshot.actions) {
    if (action.status === 'DONE') continue;
    const late = action.dueDate !== null && action.dueDate < today;
    const d = row(action.holder?.department ?? null);
    d.openActions++;
    if (late) d.overdueActions++;
    if (action.meeting.confidential) {
      if (late) confidentialOverdue++;
      continue;
    }
    count(action.holder, late);
    if (late)
      overdue.push({
        kind: 'MEETING_ACTION',
        id: action.id,
        title: action.title,
        from: {
          kind: 'MEETING',
          id: action.meeting.id,
          label: action.meeting.title,
        },
        holder: holderOf(action.holder),
        department: action.holder?.department?.name ?? null,
        dueDate: action.dueDate!,
        detail: overdueWords(daysLate(action.dueDate!, today)),
        dueDateMoves: action.dueDateMoves,
        escalated: escalatedTo(action.escalationLevel),
        late: daysLate(action.dueDate!, today),
      });
  }

  projects.sort(
    (a, b) =>
      HEALTH_RANK[a.health] - HEALTH_RANK[b.health] ||
      b.overdueMilestones +
        b.overdueTasks -
        (a.overdueMilestones + a.overdueTasks) ||
      a.code.localeCompare(b.code),
  );
  overdue.sort((a, b) => b.late - a.late || a.title.localeCompare(b.title));
  const overdueActions = overdue.filter(
    (o) => o.kind === 'MEETING_ACTION',
  ).length;

  return {
    counts: {
      running: projects.length,
      offTrack: projects.filter(
        (p) => p.health === 'RED' || p.health === 'AMBER',
      ).length,
      overdueProjectWork: overdue.length - overdueActions,
      overdueActions,
    },
    projects,
    departments: [...departments.values()].sort(
      (a, b) =>
        b.overdueTasks +
          b.overdueMilestones +
          b.overdueActions -
          (a.overdueTasks + a.overdueMilestones + a.overdueActions) ||
        (a.id === null ? 1 : 0) - (b.id === null ? 1 : 0) ||
        a.name.localeCompare(b.name),
    ),
    overdue: {
      total: overdue.length,
      items: overdue
        .slice(0, DELIVERY_OVERDUE_LIMIT)
        .map(({ late: _late, ...item }) => item),
    },
    people: [...people.values()]
      .filter((p) => p.overdue > 0)
      .sort(
        (a, b) =>
          b.overdue - a.overdue ||
          b.open - a.open ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 10),
    meetings: snapshot.meetings && {
      ...snapshot.meetings,
      confidentialOverdue,
    },
  };
}
