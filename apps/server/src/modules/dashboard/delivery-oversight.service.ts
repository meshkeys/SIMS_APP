import { Inject, Injectable } from '@nestjs/common';
import type { DeliveryOversight } from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate } from '../../common/data/numbers.js';
import { keepsMeetingRegister } from '../../domain/meetings/meeting-access.js';
import {
  type DeliveryPerson,
  overseeDelivery,
} from '../../domain/oversight/delivery.js';
import { TenantPrismaService } from '../../infrastructure/database/index.js';
import type { AuthContext } from '../auth/index.js';
import {
  MEETING_ENTITY,
  meetingsOf,
  projectsVisibleTo,
} from '../meetings/meetings.service.js';

const DAY = 86_400_000;
/** Meetings coming up within this many days. */
const UPCOMING_DAYS = 14;
/** Past meetings without minutes are counted this far back. */
const MINUTES_WINDOW_DAYS = 90;

const memberSelect = {
  id: true,
  jobTitle: true,
  user: { select: { name: true } },
  department: { select: { id: true, name: true } },
} as const;
const inviteeSelect = {
  id: true,
  name: true,
  email: true,
  jobTitle: true,
  acceptedAt: true,
  revokedAt: true,
} as const;

type MemberRow = {
  id: string;
  jobTitle: string | null;
  user: { name: string };
  department: { id: string; name: string } | null;
};
type InviteeRow = {
  id: string;
  name: string | null;
  email: string;
  jobTitle: string | null;
  acceptedAt: Date | null;
  revokedAt: Date | null;
};

function person(
  member: MemberRow | null,
  invitee: InviteeRow | null,
): DeliveryPerson | null {
  if (member)
    return {
      key: member.id,
      name: member.user.name,
      jobTitle: member.jobTitle,
      invited: false,
      department: member.department,
    };
  if (invitee && !invitee.acceptedAt && !invitee.revokedAt)
    return {
      key: invitee.id,
      name: invitee.name ?? invitee.email,
      jobTitle: invitee.jobTitle,
      invited: true,
      department: null,
    };
  return null;
}

/**
 * Oversight of projects and meetings (slice 48b): loads the projects the
 * viewer may see and the meeting action items they may know of, and lets
 * the domain decide what needs following up.
 */
@Injectable()
export class DeliveryOversightService {
  constructor(
    private readonly db: TenantPrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(viewer: AuthContext): Promise<DeliveryOversight> {
    const now = this.clock.now();
    const today = toIsoDate(now)!;
    const midnight = new Date(`${today}T00:00:00Z`);
    const register = keepsMeetingRegister(viewer);
    const { projects, actions, upcoming, withoutMinutes } =
      await this.db.transaction(async (tx) => ({
        projects: await tx.project.findMany({
          where: projectsVisibleTo(viewer),
          select: {
            id: true,
            code: true,
            name: true,
            status: true,
            endDate: true,
            owner: { select: memberSelect },
            ownerInvitation: { select: inviteeSelect },
            workstreams: {
              select: {
                id: true,
                leadId: true,
                department: { select: { id: true, name: true } },
              },
            },
            tasks: {
              select: {
                id: true,
                workstreamId: true,
                title: true,
                status: true,
                dueDate: true,
                isMilestone: true,
                dueDateMoves: true,
                escalationLevel: true,
                assignee: { select: memberSelect },
                assigneeInvitation: { select: inviteeSelect },
              },
            },
          },
          orderBy: { code: 'asc' },
        }),
        actions: await tx.meetingAction.findMany({
          where: {
            status: { not: 'DONE' },
            meeting: {
              status: { not: 'CANCELLED' },
              ...(register ? {} : meetingsOf(viewer.membershipId)),
            },
          },
          select: {
            id: true,
            title: true,
            status: true,
            dueDate: true,
            dueDateMoves: true,
            escalationLevel: true,
            assignee: { select: memberSelect },
            assigneeInvitation: { select: inviteeSelect },
            meeting: {
              select: {
                id: true,
                title: true,
                meetingDate: true,
                confidential: true,
              },
            },
          },
        }),
        upcoming: register
          ? await tx.meeting.count({
              where: {
                status: 'SCHEDULED',
                meetingDate: {
                  gte: midnight,
                  lte: new Date(midnight.getTime() + UPCOMING_DAYS * DAY),
                },
              },
            })
          : 0,
        withoutMinutes: register
          ? await tx.meeting.findMany({
              where: {
                status: { not: 'CANCELLED' },
                OR: [{ minutes: null }, { minutes: '' }],
                meetingDate: {
                  lt: midnight,
                  gte: new Date(midnight.getTime() - MINUTES_WINDOW_DAYS * DAY),
                },
              },
              select: { id: true },
            })
          : [],
      }));
    // Minutes may be an uploaded file instead.
    const withFiles = withoutMinutes.length
      ? await this.db.client.document.findMany({
          where: {
            entityType: MEETING_ENTITY,
            entityId: { in: withoutMinutes.map((m) => m.id) },
            deletedAt: null,
          },
          select: { entityId: true },
          distinct: ['entityId'],
        })
      : [];

    return {
      asAt: now.toISOString(),
      ...overseeDelivery({
        today,
        projects: projects.map((p) => ({
          id: p.id,
          code: p.code,
          name: p.name,
          status: p.status,
          endDate: toIsoDate(p.endDate),
          owner: person(p.owner, p.ownerInvitation),
          parts: p.workstreams.map((w) => ({
            id: w.id,
            department: w.department,
            hasLead: w.leadId !== null,
          })),
          tasks: p.tasks.map((t) => ({
            id: t.id,
            partId: t.workstreamId,
            title: t.title,
            status: t.status,
            dueDate: toIsoDate(t.dueDate),
            isMilestone: t.isMilestone,
            holder: person(t.assignee, t.assigneeInvitation),
            dueDateMoves: t.dueDateMoves,
            escalationLevel: t.escalationLevel,
          })),
        })),
        actions: actions.map((a) => ({
          id: a.id,
          title: a.title,
          status: a.status,
          dueDate: toIsoDate(a.dueDate),
          meeting: {
            id: a.meeting.id,
            title: a.meeting.title,
            date: toIsoDate(a.meeting.meetingDate)!,
            // People in a meeting see its work, confidential or not.
            confidential: register && a.meeting.confidential,
          },
          holder: person(a.assignee, a.assigneeInvitation),
          dueDateMoves: a.dueDateMoves,
          escalationLevel: a.escalationLevel,
        })),
        meetings: register
          ? {
              upcoming,
              withoutMinutes: withoutMinutes.length - withFiles.length,
            }
          : null,
      }),
    };
  }
}
