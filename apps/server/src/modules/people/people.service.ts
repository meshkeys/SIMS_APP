import { Injectable } from '@nestjs/common';
import type {
  Department,
  Invitee,
  InviteeQuery,
  MemberPage,
  MemberQuery,
  MyWork,
} from '@sims/contracts';
import type { AuthContext } from '../auth/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { TenantPrismaService } from '../../infrastructure/database/index.js';

/**
 * The people directory and departments, for pickers and filters. Row-level
 * security keeps every query inside the caller's organisation.
 */
@Injectable()
export class PeopleService {
  constructor(private readonly db: TenantPrismaService) {}

  /** Active members, by name; search matches name, email or job title. */
  async members(query: MemberQuery): Promise<MemberPage> {
    const where: Prisma.MembershipWhereInput = {
      status: 'ACTIVE',
      ...(query.role ? { roles: { has: query.role } } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...(query.q
        ? {
            OR: [
              { user: { name: { contains: query.q, mode: 'insensitive' } } },
              { user: { email: { contains: query.q, mode: 'insensitive' } } },
              { jobTitle: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.client.membership.count({ where }),
      this.db.client.membership.findMany({
        where,
        select: {
          id: true,
          jobTitle: true,
          roles: true,
          user: { select: { name: true, email: true } },
          department: { select: { id: true, name: true } },
        },
        orderBy: [{ user: { name: 'asc' } }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return {
      items: rows.map((row) => ({
        membershipId: row.id,
        name: row.user.name,
        email: row.user.email,
        jobTitle: row.jobTitle,
        department: row.department,
        roles: row.roles,
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** Every department, by name, with how many active members it has. */
  /**
   * People invited who have not joined yet, for owner and assignee pickers
   * (ADR-040). Pending, unexpired invitations only; at most 20.
   */
  async invitees(query: InviteeQuery): Promise<Invitee[]> {
    const rows = await this.db.client.invitation.findMany({
      where: {
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        ...(query.q
          ? {
              OR: [
                { name: { contains: query.q, mode: 'insensitive' } },
                { email: { contains: query.q, mode: 'insensitive' } },
                { jobTitle: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        jobTitle: true,
        roles: true,
      },
      orderBy: [{ name: 'asc' }, { email: 'asc' }],
      take: 20,
    });
    return rows.map((row) => ({
      invitationId: row.id,
      name: row.name,
      email: row.email,
      jobTitle: row.jobTitle,
      roles: row.roles,
    }));
  }

  /** Open tasks assigned to the caller and the initiatives and projects they own. */
  async myWork(caller: AuthContext): Promise<MyWork> {
    const [tasks, initiatives, projectTasks, projects, me] = await Promise.all([
      this.db.client.task.findMany({
        where: {
          assigneeId: caller.membershipId,
          status: { not: 'DONE' },
          milestone: {
            initiative: { status: { notIn: ['CLOSED', 'CANCELLED'] } },
          },
        },
        select: {
          id: true,
          title: true,
          status: true,
          dueDate: true,
          milestone: {
            select: {
              title: true,
              initiative: { select: { id: true, code: true, title: true } },
            },
          },
        },
        orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
        take: 200,
      }),
      this.db.client.initiative.findMany({
        where: {
          ownerId: caller.membershipId,
          status: { notIn: ['CLOSED', 'CANCELLED'] },
        },
        select: {
          id: true,
          code: true,
          title: true,
          status: true,
          baselineEnd: true,
          forecastEnd: true,
        },
        orderBy: { code: 'asc' },
        take: 200,
      }),
      // Projects (ADR-046): open tasks in projects still running.
      this.db.client.projectTask.findMany({
        where: {
          assigneeId: caller.membershipId,
          status: { not: 'DONE' },
          project: { status: { notIn: ['COMPLETED', 'CANCELLED'] } },
        },
        select: {
          id: true,
          title: true,
          status: true,
          dueDate: true,
          isMilestone: true,
          workstream: { select: { name: true } },
          project: { select: { id: true, code: true, name: true } },
        },
        orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
        take: 200,
      }),
      this.db.client.project.findMany({
        where: {
          ownerId: caller.membershipId,
          status: { notIn: ['COMPLETED', 'CANCELLED'] },
        },
        select: {
          id: true,
          code: true,
          name: true,
          status: true,
          endDate: true,
        },
        orderBy: { code: 'asc' },
        take: 200,
      }),
      this.db.client.membership.findUniqueOrThrow({
        where: { id: caller.membershipId },
        select: { emailReminders: true },
      }),
    ]);
    const day = (date: Date | null) =>
      date ? date.toISOString().slice(0, 10) : null;
    return {
      tasks: tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        dueDate: day(task.dueDate),
        milestone: task.milestone.title,
        initiative: task.milestone.initiative,
      })),
      initiatives: initiatives.map((initiative) => ({
        id: initiative.id,
        code: initiative.code,
        title: initiative.title,
        status: initiative.status,
        dueDate: day(initiative.forecastEnd ?? initiative.baselineEnd),
      })),
      projectTasks: projectTasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        dueDate: day(task.dueDate),
        isMilestone: task.isMilestone,
        workstream: task.workstream.name,
        project: task.project,
      })),
      projects: projects.map((project) => ({
        id: project.id,
        code: project.code,
        name: project.name,
        status: project.status,
        dueDate: day(project.endDate),
      })),
      emailReminders: me.emailReminders,
    };
  }

  async departments(): Promise<Department[]> {
    const rows = await this.db.client.department.findMany({
      select: {
        id: true,
        name: true,
        code: true,
        parentId: true,
        _count: { select: { members: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return rows.map(({ _count, ...department }) => ({
      ...department,
      memberCount: _count.members,
    }));
  }
}
