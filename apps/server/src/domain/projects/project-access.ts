/**
 * Who sees and changes a project (ADR-046). Pure: the service loads the
 * facts, these rules decide.
 */
import type { ProjectStatus, Role } from '@sims/contracts';

/** Create projects, give them to owners, change anything. */
const OFFICE_ROLES: readonly Role[] = ['STRATEGY_OFFICE', 'SYSTEM_ADMIN'];
/** See every project without being on it. */
const SEE_ALL_ROLES: readonly Role[] = [...OFFICE_ROLES, 'CEO'];

export interface ProjectViewer {
  membershipId: string;
  roles: readonly Role[];
}

export interface ProjectFacts {
  status: ProjectStatus;
  /** Whoever created it keeps sight of it. */
  createdById: string;
  ownerId: string | null;
  sponsorId: string | null;
  /** Approves its budget and resources (ADR-079); optional for older callers. */
  approverId?: string | null;
  /** Workstream leads. */
  leadIds: readonly string[];
  /** People with a task in the project. */
  assigneeIds: readonly string[];
}

export const isProjectOffice = (viewer: ProjectViewer) =>
  viewer.roles.some((role) => OFFICE_ROLES.includes(role));

export const seesAllProjects = (viewer: ProjectViewer) =>
  viewer.roles.some((role) => SEE_ALL_ROLES.includes(role));

export function canSeeProject(
  viewer: ProjectViewer,
  project: ProjectFacts,
): boolean {
  if (seesAllProjects(viewer)) return true;
  const me = viewer.membershipId;
  return (
    project.ownerId === me ||
    project.sponsorId === me ||
    project.approverId === me ||
    project.createdById === me ||
    project.leadIds.includes(me) ||
    project.assigneeIds.includes(me)
  );
}

/**
 * Who may create projects (ADR-047): the Strategy Office and administrators
 * always, and anyone holding a role they ticked.
 */
export function canCreateProject(
  viewer: ProjectViewer,
  creatorRoles: readonly Role[],
): boolean {
  return (
    isProjectOffice(viewer) ||
    viewer.roles.some((role) => creatorRoles.includes(role))
  );
}

/** Completed and cancelled projects take no more planning until reopened. */
export const isClosed = (status: ProjectStatus) =>
  status === 'COMPLETED' || status === 'CANCELLED';

export interface ProjectPermissions {
  /** Name, description, dates and status. */
  edit: boolean;
  /** Owner and sponsor. */
  assign: boolean;
  /** Workstreams, every task, bulk upload. */
  plan: boolean;
  remove: boolean;
}

export function projectPermissions(
  viewer: ProjectViewer,
  project: Pick<ProjectFacts, 'status' | 'ownerId'>,
): ProjectPermissions {
  const office = isProjectOffice(viewer);
  const owner = project.ownerId === viewer.membershipId;
  return {
    edit: office || owner,
    assign: office,
    plan: (office || owner) && !isClosed(project.status),
    remove: office,
  };
}

/** A workstream's lead manages its tasks; the project's planners manage all. */
export function canManageWorkstreamTasks(
  viewer: ProjectViewer,
  project: Pick<ProjectFacts, 'status' | 'ownerId'>,
  workstream: { leadId: string | null },
): boolean {
  if (isClosed(project.status)) return false;
  return (
    projectPermissions(viewer, project).plan ||
    workstream.leadId === viewer.membershipId
  );
}

/** The person a task is given to may move its status. */
export function canChangeTaskStatus(
  viewer: ProjectViewer,
  project: Pick<ProjectFacts, 'status' | 'ownerId'>,
  workstream: { leadId: string | null },
  task: { assigneeId: string | null },
): boolean {
  if (isClosed(project.status)) return false;
  return (
    canManageWorkstreamTasks(viewer, project, workstream) ||
    task.assigneeId === viewer.membershipId
  );
}
