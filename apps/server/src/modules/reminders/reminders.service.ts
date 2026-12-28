import { LicenceService } from '../licensing/licence.service.js';
import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  type EmailPreferences,
  type OversightCheckKey,
  type OversightItem,
  type ReminderRunResult,
  type ReminderSettings,
  type Role,
  type RunRemindersInput,
  type UpdateReminderSettingsInput,
  WEEKDAY_NAMES,
} from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { toIsoDate } from '../../common/data/numbers.js';
import { uuidv7 } from '../../common/ids/uuidv7.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import {
  canSeeInitiative,
  type InitiativeAccessFacts,
} from '../../domain/access/initiative-visibility.js';
import {
  findOversight,
  type OversightFinding,
  overdueWords,
  type OversightSnapshot,
  summarise,
} from '../../domain/oversight/oversight.js';
import {
  addDays,
  dueRuns,
  localClock,
} from '../../domain/reminders/schedule.js';
import { recordAudit } from '../../infrastructure/audit/record-audit.js';
import {
  PrismaService,
  TenantContext,
  TenantPrismaService,
} from '../../infrastructure/database/index.js';
import { JOB_QUEUE, type JobQueue } from '../../infrastructure/jobs/index.js';
import { MAILER, type Mailer } from '../../infrastructure/mail/index.js';
import { AlertsService } from '../alerts/alerts.service.js';
import type { AuthContext } from '../auth/index.js';
import { OversightService } from '../dashboard/oversight.service.js';
import { EscalationsService } from '../governance/escalations.service.js';
import { IndicatorFeedsService } from '../indicators/indicator-feeds.service.js';
import type { RequestedWork } from '../invitations/work-request-email.js';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import { QuestionsService } from '../questions/questions.service.js';
import {
  dueSoonEmail,
  followUpEmail,
  type ReminderLine,
  type ReminderSection,
  weeklyEmail,
} from './reminder-emails.js';

const utcDay = (iso: string) => new Date(`${iso}T00:00:00Z`);
const daysBetween = (from: string, to: string) =>
  Math.round((utcDay(to).getTime() - utcDay(from).getTime()) / 86_400_000);

/** How often the timer looks for organisations that are due. */
const TICK_MS = 15 * 60_000;
/** Lines per section of an email; the rest are counted. */
const LINES = 8;
/** People invited are nudged once, this long after they were invited. */
const NUDGE_AFTER_DAYS = 3;
/** Who gets the plan at a glance in their weekly email. */
const LEADER_ROLES: readonly Role[] = ['STRATEGY_OFFICE', 'CEO'];
const OPEN_STATUSES = ['DRAFT', 'PROPOSED', 'APPROVED', 'ACTIVE', 'ON_HOLD'];
/** Projects whose tasks are still reminded. */
const RUNNING_PROJECTS = ['PLANNING', 'ACTIVE', 'ON_HOLD'] as const;

/** A project task or meeting action item held by someone who has joined. */
interface HeldWork {
  key: string;
  holderId: string;
  dueDate: string;
  line: ReminderLine;
}

/** What a "to fill in" line says, for checks whose items carry no detail. */
const MISSING_WORDS: Partial<Record<OversightCheckKey, string>> = {
  OBJECTIVE_NO_INITIATIVES: 'No initiatives',
  INITIATIVE_NO_OWNER: 'No owner',
  INITIATIVE_NO_END_DATE: 'No end date',
  INITIATIVE_NOTHING_PLANNED: 'Nothing planned',
  TASK_NO_OWNER: 'No owner',
  TASK_NO_DUE_DATE: 'No due date',
};
const KIND_WORDS: Record<OversightItem['kind'], string> = {
  PILLAR: 'Pillar',
  OBJECTIVE: 'Objective',
  INITIATIVE: 'Initiative',
  MILESTONE: 'Milestone',
  TASK: 'Task',
};

interface Recipient {
  membershipId: string;
  email: string;
  name: string;
  roles: readonly Role[];
}

interface OrganisationRow {
  organisation_id: string;
  timezone: string;
  reminder_day: number;
  reminder_hour: number;
  reminders_daily_on: Date | null;
  reminders_weekly_on: Date | null;
}

/**
 * Reminder emails on a timer (ADR-043). A system job every 15 minutes finds
 * the organisations whose hour has come, claims each run once, and queues it
 * for that organisation: daily (escalation sweep, due soon, nudging people
 * invited with work waiting) and weekly (each person's email). A
 * notification row per person and key makes every reminder go out once.
 */
@Injectable()
export class RemindersService implements OnModuleInit {
  private readonly logger = new Logger(RemindersService.name);
  private readonly appUrl: string;

  constructor(
    private readonly db: TenantPrismaService,
    private readonly prisma: PrismaService,
    private readonly oversight: OversightService,
    private readonly escalations: EscalationsService,
    private readonly workRequests: WorkRequestsService,
    private readonly alerts: AlertsService,
    private readonly feeds: IndicatorFeedsService,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(JOB_QUEUE) private readonly jobs: JobQueue,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENV) env: Env,
    private readonly licence: LicenceService,
    private readonly questions: QuestionsService,
  ) {
    this.appUrl = env.APP_URL.replace(/\/+$/, '');
  }

  onModuleInit() {
    this.jobs.handle('reminders.tick', () => this.tick().then(() => undefined));
    this.jobs.handle('reminders.daily', ({ localDate }) =>
      this.daily(localDate).then(() => undefined),
    );
    this.jobs.handle('reminders.weekly', ({ weekStart }) =>
      this.weekly(weekStart).then(() => undefined),
    );
    this.jobs.every('reminders.tick', TICK_MS, {});
  }

  // ------------------------------------------------------------ the timer

  /** Queues every run that is due; returns how many were queued. */
  async tick(): Promise<number> {
    // Nobody can update anything while read-only (ADR-068): no reminders to.
    if ((await this.licence.status()).readOnly) return 0;
    const now = this.clock.now();
    const rows = await this.prisma.$queryRaw<OrganisationRow[]>`
      SELECT organisation_id, timezone, reminder_day, reminder_hour,
             reminders_daily_on, reminders_weekly_on
      FROM sims_reminder_organisations()`;
    let queued = 0;
    for (const row of rows) {
      const runs = dueRuns({
        clock: localClock(now, row.timezone),
        day: row.reminder_day,
        hour: row.reminder_hour,
        dailyOn: toIsoDate(row.reminders_daily_on),
        weeklyOn: toIsoDate(row.reminders_weekly_on),
      });
      if (!runs.daily && !runs.weekly) continue;
      await TenantContext.run(
        { organisationId: row.organisation_id },
        async () => {
          if (
            runs.daily &&
            (await this.claim('remindersDailyOn', runs.daily))
          ) {
            await this.jobs.enqueue('reminders.daily', {
              localDate: runs.daily,
            });
            queued++;
          }
          if (
            runs.weekly &&
            (await this.claim('remindersWeeklyOn', runs.weekly))
          ) {
            await this.jobs.enqueue('reminders.weekly', {
              weekStart: runs.weekly,
            });
            queued++;
          }
        },
      );
    }
    return queued;
  }

  /** Marks a run as taken for `date`; false if another tick took it first. */
  private async claim(
    field: 'remindersDailyOn' | 'remindersWeeklyOn',
    date: string,
  ): Promise<boolean> {
    const { organisationId } = TenantContext.require();
    const day = new Date(`${date}T00:00:00Z`);
    const { count } = await this.db.client.organisation.updateMany({
      where: {
        id: organisationId,
        OR: [{ [field]: null }, { [field]: { lt: day } }],
      },
      data: { [field]: day },
    });
    return count === 1;
  }

  // ------------------------------------------------------------ daily

  /** The escalation sweep, due-soon emails and nudges to people invited. */
  async daily(localDate: string): Promise<ReminderRunResult> {
    let result = { sent: 0, skipped: 0 };
    // Market indicators from their feeds first (slice 51d), so a broken
    // assumption is raised today and its escalation swept with the rest.
    try {
      const fetched = await this.feeds.fetchAll();
      const failed = fetched.items.filter((i) => i.problem).length;
      if (failed > 0)
        this.logger.warn(`${failed} indicator feeds could not be read today`);
    } catch (error) {
      this.logger.error(
        `Fetching indicator values failed: ${(error as Error).message}`,
      );
    }
    // Early warnings of slipping work (slice 51e): new ones to owners and sponsors.
    try {
      await this.oversight.alertEarlyWarnings();
    } catch (error) {
      this.logger.error(
        `Early warning alerts failed: ${(error as Error).message}`,
      );
    }
    try {
      await this.escalations.sweep();
    } catch (error) {
      this.logger.error(`Escalation sweep failed: ${(error as Error).message}`);
    }
    // Board questions left unanswered past their answer time (slice 56e).
    try {
      await this.questions.escalateOverdue();
    } catch (error) {
      this.logger.error(
        `Overdue board questions failed: ${(error as Error).message}`,
      );
    }
    const organisation = await this.organisation();
    result = await this.dueSoon(
      organisation.dueSoonDays > 0 ? await this.planOrNull() : null,
      localDate,
      organisation.dueSoonDays,
      organisation.name,
    );
    const nudged = await this.nudgeInvitees();
    const followed = await this.followUpOverdue(localDate, organisation);
    // Alerts for those who chose one email a day (slice 49b).
    let summaries = 0;
    try {
      summaries = await this.alerts.send('DAILY');
    } catch (error) {
      this.logger.error(
        `Daily alert emails failed: ${(error as Error).message}`,
      );
    }
    return {
      sent: result.sent + nudged + followed + summaries,
      skipped: result.skipped,
    };
  }

  /**
   * Overdue project tasks and action items (slice 48c): once late by
   * `overdueLeadDays`, those running the work are told (the part's lead and
   * the project's owner; the meeting's chair and whoever scheduled it); once
   * late by `overdueOfficeDays`, the Strategy Office. Each step happens once
   * per item and due date: moving the date starts it again. Confidential
   * meetings stop at the first step. Sent whatever people's reminder choice,
   * as escalations are.
   */
  private async followUpOverdue(
    today: string,
    organisation: {
      name: string;
      overdueLeadDays: number;
      overdueOfficeDays: number;
    },
  ): Promise<number> {
    const { overdueLeadDays: leadDays, overdueOfficeDays: officeDays } =
      organisation;
    if (leadDays === 0 && officeDays === 0) return 0;
    const before = utcDay(today);
    const holder = {
      assignee: { select: { user: { select: { name: true } } } },
      assigneeInvitation: { select: { name: true, email: true } },
    } as const;
    const [tasks, actions] = await Promise.all([
      this.db.client.projectTask.findMany({
        where: {
          status: { not: 'DONE' },
          dueDate: { lt: before },
          escalationLevel: { lt: 2 },
          project: { status: { in: [...RUNNING_PROJECTS] } },
        },
        select: {
          id: true,
          title: true,
          dueDate: true,
          isMilestone: true,
          escalationLevel: true,
          assigneeId: true,
          ...holder,
          workstream: { select: { leadId: true, name: true } },
          project: {
            select: { id: true, code: true, name: true, ownerId: true },
          },
        },
      }),
      this.db.client.meetingAction.findMany({
        where: {
          status: { not: 'DONE' },
          dueDate: { lt: before },
          escalationLevel: { lt: 2 },
          meeting: { status: { not: 'CANCELLED' } },
        },
        select: {
          id: true,
          title: true,
          dueDate: true,
          escalationLevel: true,
          assigneeId: true,
          ...holder,
          meeting: {
            select: {
              id: true,
              title: true,
              chairId: true,
              createdById: true,
              confidential: true,
            },
          },
        },
      }),
    ]);
    const stepFor = (late: number, cap: number) =>
      Math.min(
        cap,
        officeDays > 0 && late >= officeDays
          ? 2
          : leadDays > 0 && late >= leadDays
            ? 1
            : 0,
      );
    const holderName = (row: {
      assignee: { user: { name: string } } | null;
      assigneeInvitation: { name: string | null; email: string } | null;
    }) =>
      row.assignee?.user.name ??
      (row.assigneeInvitation
        ? `${row.assigneeInvitation.name ?? row.assigneeInvitation.email} (invited)`
        : 'nobody yet');

    interface Step {
      kind: 'project-task' | 'meeting-action';
      id: string;
      from: number;
      to: number;
      due: string;
      leads: string[];
      line: ReminderLine;
    }
    const steps: Step[] = [];
    for (const t of tasks) {
      const due = toIsoDate(t.dueDate)!;
      const late = daysBetween(due, today);
      const to = stepFor(late, 2);
      if (to <= t.escalationLevel) continue;
      steps.push({
        kind: 'project-task',
        id: t.id,
        from: t.escalationLevel,
        to,
        due,
        leads: [t.workstream.leadId, t.project.ownerId].filter(
          (m): m is string => m !== null && m !== t.assigneeId,
        ),
        line: {
          label: `${t.isMilestone ? 'Key milestone' : 'Project task'}: ${t.title}`,
          context: `${t.project.code} · ${t.project.name} · ${t.workstream.name} · held by ${holderName(t)}`,
          detail: overdueWords(late),
          url: `${this.appUrl}/projects/${t.project.id}`,
        },
      });
    }
    for (const a of actions) {
      const due = toIsoDate(a.dueDate)!;
      const late = daysBetween(due, today);
      const to = stepFor(late, a.meeting.confidential ? 1 : 2);
      if (to <= a.escalationLevel) continue;
      steps.push({
        kind: 'meeting-action',
        id: a.id,
        from: a.escalationLevel,
        to,
        due,
        leads: [a.meeting.chairId, a.meeting.createdById].filter(
          (m) => m !== a.assigneeId,
        ),
        line: {
          label: `Action item: ${a.title}`,
          context: `From ${a.meeting.title} · held by ${holderName(a)}`,
          detail: overdueWords(late),
          url: `${this.appUrl}/meetings/${a.meeting.id}`,
        },
      });
    }
    if (steps.length === 0) return 0;

    const office =
      steps.some((s) => s.to === 2) &&
      (
        await this.db.client.membership.findMany({
          where: { status: 'ACTIVE', roles: { has: 'STRATEGY_OFFICE' } },
          select: { id: true },
        })
      ).map((m) => m.id);
    // Per person: the lines and keys of what they are told.
    const told = new Map<string, { lead: Step[]; office: Step[] }>();
    const tell = (personId: string, step: Step, as: 'lead' | 'office') => {
      const entry = told.get(personId) ?? { lead: [], office: [] };
      if (![...entry.lead, ...entry.office].includes(step))
        entry[as].push(step);
      told.set(personId, entry);
    };
    const now = this.clock.now();
    for (const step of steps) {
      // Moves only from the level read, so concurrent runs step once.
      const where = { id: step.id, escalationLevel: step.from };
      const data = { escalationLevel: step.to, escalatedAt: now };
      const { count } =
        step.kind === 'project-task'
          ? await this.db.client.projectTask.updateMany({ where, data })
          : await this.db.client.meetingAction.updateMany({ where, data });
      if (count === 0) continue;
      if (step.from < 1)
        for (const id of new Set(step.leads)) tell(id, step, 'lead');
      if (step.to === 2 && office)
        for (const id of office) tell(id, step, 'office');
    }

    const people = await this.db.client.membership.findMany({
      where: { id: { in: [...told.keys()] }, status: 'ACTIVE' },
      select: {
        id: true,
        roles: true,
        user: { select: { name: true, email: true } },
      },
    });
    let sent = 0;
    for (const m of people) {
      const entry = told.get(m.id)!;
      const keyOf = (s: Step, level: number) =>
        `follow-up:${s.kind}:${s.id}:${s.due}:${level}`;
      const sections: ReminderSection[] = [
        {
          title: 'In work you run',
          lines: entry.lead.slice(0, LINES * 2).map((s) => s.line),
          total: entry.lead.length,
        },
        {
          title: `Overdue ${officeDays} days or more`,
          lines: entry.office.slice(0, LINES * 2).map((s) => s.line),
          total: entry.office.length,
        },
      ].filter((s) => s.total > 0);
      const mail = followUpEmail({
        organisationName: organisation.name,
        name: m.user.name,
        sections,
        overview: null,
        button: entry.office.length
          ? {
              label: 'Open Oversight',
              url: `${this.appUrl}/oversight?view=delivery`,
            }
          : { label: 'Open My work', url: `${this.appUrl}/my-work` },
        settingsUrl: `${this.appUrl}/my-work`,
      });
      await this.deliver(
        {
          membershipId: m.id,
          email: m.user.email,
          name: m.user.name,
          roles: m.roles,
        },
        'FOLLOW_UP',
        mail,
        `${this.appUrl}/oversight?view=delivery`,
        [
          ...entry.lead.map((s) => keyOf(s, 1)),
          ...entry.office.map((s) => keyOf(s, 2)),
        ],
      );
      sent++;
    }
    return sent;
  }

  /**
   * The due-soon email: plan tasks and milestones, project tasks and meeting
   * action items due within the window (when it is not 0), and meetings
   * tomorrow for their chair and attendees.
   */
  private async dueSoon(
    plan: Awaited<ReturnType<OversightService['snapshot']>> | null,
    today: string,
    days: number,
    organisationName: string,
  ) {
    const last = addDays(today, days);
    const recipients = await this.recipients();
    // Per person: the lines and their dedupe keys.
    const due = new Map<string, { key: string; line: ReminderLine }[]>();
    const add = (personId: string, key: string, line: ReminderLine) =>
      due.set(personId, [...(due.get(personId) ?? []), { key, line }]);
    if (days > 0)
      for (const w of await this.heldWork({
        after: today,
        through: last,
      }))
        add(w.holderId, `due:${w.key}:${w.dueDate}`, w.line);
    const meetings = new Map<string, { key: string; line: ReminderLine }[]>();
    for (const m of await this.meetingsOn(addDays(today, 1)))
      for (const personId of m.people)
        meetings.set(personId, [
          ...(meetings.get(personId) ?? []),
          { key: m.key, line: m.line },
        ]);
    for (const i of plan?.snapshot.initiatives ?? []) {
      if (!OPEN_STATUSES.includes(i.status)) continue;
      const context = `${i.code} · ${i.title}`;
      const url = `${this.appUrl}/initiatives/${i.id}`;
      for (const t of i.tasks) {
        if (t.done || !t.dueDate || t.dueDate <= today || t.dueDate > last)
          continue;
        if (!t.assignee || t.assignee.invited) continue;
        add(t.assignee.id, `due:task:${t.id}:${t.dueDate}`, {
          label: `Task: ${t.title}`,
          context,
          detail: `Due ${this.day(t.dueDate)}`,
          url,
        });
      }
      const owner = i.owner && !i.owner.invited ? i.owner : null;
      for (const m of i.milestones) {
        if (!owner || !m.open || m.due <= today || m.due > last) continue;
        add(owner.id, `due:milestone:${m.id}:${m.due}`, {
          label: `Milestone: ${m.title}`,
          context,
          detail: `Due ${this.day(m.due)}`,
          url,
        });
      }
    }
    let sent = 0;
    let skipped = 0;
    for (const personId of new Set([...due.keys(), ...meetings.keys()])) {
      const person = recipients.get(personId);
      if (!person) continue;
      const visible = (due.get(personId) ?? []).filter(
        ({ line }) => !plan || this.canSee(person, plan.access, line.url),
      );
      const coming = meetings.get(personId) ?? [];
      const fresh = await this.unsent(personId, [
        ...visible.map((v) => v.key),
        ...coming.map((m) => m.key),
      ]);
      const lines = visible.filter((v) => fresh.has(v.key));
      const tomorrow = coming.filter((m) => fresh.has(m.key));
      if (lines.length === 0 && tomorrow.length === 0) {
        skipped++;
        continue;
      }
      const mail = dueSoonEmail({
        organisationName,
        name: person.name,
        days,
        sections: [
          {
            title: 'Due soon',
            lines: lines.slice(0, LINES * 2).map((l) => l.line),
            total: lines.length,
          },
          {
            title: 'Meetings tomorrow',
            lines: tomorrow.slice(0, LINES).map((m) => m.line),
            total: tomorrow.length,
          },
        ].filter((section) => section.total > 0),
        overview: null,
        button: { label: 'Open My work', url: `${this.appUrl}/my-work` },
        settingsUrl: `${this.appUrl}/my-work`,
      });
      await this.deliver(
        person,
        'DUE_SOON',
        mail,
        `${this.appUrl}/my-work`,
        [...lines, ...tomorrow].map((l) => l.key),
      );
      sent++;
    }
    return { sent, skipped };
  }

  /** Reminds people invited, once, of work still waiting for them. */
  private async nudgeInvitees(): Promise<number> {
    const now = this.clock.now();
    const invitations = await this.db.client.invitation.findMany({
      where: {
        acceptedAt: null,
        revokedAt: null,
        remindedAt: null,
        expiresAt: { gt: now },
        createdAt: {
          lte: new Date(now.getTime() - NUDGE_AFTER_DAYS * 86_400_000),
        },
        OR: [
          { pendingTasks: { some: { status: { not: 'DONE' } } } },
          {
            pendingInitiatives: {
              some: { status: { notIn: ['CLOSED', 'CANCELLED'] } },
            },
          },
          { pendingProjectTasks: { some: { status: { not: 'DONE' } } } },
          { pendingMeetingActions: { some: { status: { not: 'DONE' } } } },
        ],
      },
      select: {
        id: true,
        invitedById: true,
        pendingTasks: {
          where: { status: { not: 'DONE' } },
          select: {
            title: true,
            dueDate: true,
            milestone: {
              select: { initiative: { select: { code: true, title: true } } },
            },
          },
        },
        pendingInitiatives: {
          where: { status: { notIn: ['CLOSED', 'CANCELLED'] } },
          select: { code: true, title: true, baselineEnd: true },
        },
        pendingProjectTasks: {
          where: { status: { not: 'DONE' } },
          select: {
            title: true,
            dueDate: true,
            project: { select: { code: true, name: true } },
          },
        },
        pendingMeetingActions: {
          where: { status: { not: 'DONE' } },
          select: {
            title: true,
            dueDate: true,
            meeting: { select: { title: true } },
          },
        },
      },
    });
    let sent = 0;
    for (const invitation of invitations) {
      const work: RequestedWork = {
        kind: 'SEVERAL',
        items: [
          ...invitation.pendingInitiatives.map((i) => ({
            kind: 'INITIATIVE' as const,
            label: `${i.code} · ${i.title}`,
            dueDate: i.baselineEnd,
          })),
          ...invitation.pendingTasks.map((t) => ({
            kind: 'TASK' as const,
            label: `${t.title} (${t.milestone.initiative.code} · ${t.milestone.initiative.title})`,
            dueDate: t.dueDate,
          })),
          ...invitation.pendingProjectTasks.map((t) => ({
            kind: 'TASK' as const,
            label: `${t.title} (${t.project.code} · ${t.project.name})`,
            dueDate: t.dueDate,
          })),
          ...invitation.pendingMeetingActions.map((a) => ({
            kind: 'ACTION' as const,
            label: `${a.title} (${a.meeting.title})`,
            dueDate: a.dueDate,
          })),
        ],
      };
      // Sent in the name of whoever invited them.
      const inviter = this.systemCaller(invitation.invitedById);
      await this.db.client.invitation.update({
        where: { id: invitation.id },
        data: { remindedAt: now },
      });
      if (
        await this.workRequests.send(inviter, invitation.id, work, {
          reminder: true,
        })
      )
        sent++;
    }
    return sent;
  }

  // ------------------------------------------------------------ weekly

  /** Everyone's weekly email: their own findings, and the plan for leaders. */
  async weekly(weekStart: string): Promise<ReminderRunResult> {
    const plan = await this.planOrNull();
    const organisation = await this.organisation();
    const today = localClock(this.clock.now(), organisation.timezone).date;
    const weekday = WEEKDAY_NAMES[organisation.reminderDay - 1]!;
    const findings = plan ? findOversight(plan.snapshot) : [];
    const recipients = await this.recipients();
    // Project tasks and meeting action items, overdue or due this week.
    const held = await this.heldWork({ through: addDays(today, 6) });
    const key = `weekly:${weekStart}`;
    let sent = 0;
    let skipped = 0;

    for (const person of recipients.values()) {
      const seen = plan
        ? findings.filter((f) => this.canSeeItem(person, plan.access, f.item))
        : [];
      const theirs = held.filter((w) => w.holderId === person.membershipId);
      const late = theirs
        .filter((w) => w.dueDate < today)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .map((w) => ({
          ...w.line,
          detail: overdueWords(daysBetween(w.dueDate, today)),
        }));
      const soon = theirs
        .filter((w) => w.dueDate >= today)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .map((w) => w.line);
      const mine = seen.filter(
        (f) =>
          f.responsibleId === person.membershipId && f.key !== 'TO_BE_REVIEWED',
      );
      const sections = [
        this.withLines(
          this.section(
            'Overdue',
            mine.filter((f) => f.group === 'OVERDUE'),
          ),
          late,
        ),
        this.withLines(
          plan
            ? this.dueThisWeek(plan.snapshot, person, plan.access, today)
            : { title: 'Due in the next 7 days', lines: [], total: 0 },
          soon,
        ),
        this.section(
          'Off track',
          mine.filter((f) => f.group === 'OFF_TRACK'),
        ),
        this.section(
          'To fill in',
          mine.filter((f) => f.group === 'MISSING'),
        ),
      ].filter((s): s is ReminderSection => s !== null && s.total > 0);
      const leader =
        plan !== null && person.roles.some((r) => LEADER_ROLES.includes(r));
      if (sections.length === 0 && !leader) {
        skipped++;
        continue;
      }
      if ((await this.unsent(person.membershipId, [key])).size === 0) {
        skipped++;
        continue;
      }
      const summary = leader ? summarise(seen) : null;
      const mail = weeklyEmail({
        organisationName: organisation.name,
        name: person.name,
        weekday,
        sections,
        overview: summary
          ? {
              missing: summary.counts.MISSING,
              overdue: summary.counts.OVERDUE,
              offTrack: summary.counts.OFF_TRACK,
              followUp: summary.people.slice(0, 5).map((p) => ({
                name: p.invited ? `${p.name} (invited)` : p.name,
                overdue: p.overdue,
                total: p.missing + p.overdue + p.offTrack,
              })),
              url: `${this.appUrl}/oversight`,
            }
          : null,
        button: { label: 'Open My work', url: `${this.appUrl}/my-work` },
        settingsUrl: `${this.appUrl}/my-work`,
      });
      await this.deliver(person, 'WEEKLY', mail, `${this.appUrl}/my-work`, [
        key,
      ]);
      sent++;
    }
    return { sent, skipped };
  }

  /** Open tasks assigned to them and milestones of initiatives they own, due within 7 days. */
  private dueThisWeek(
    snapshot: OversightSnapshot,
    person: Recipient,
    access: Map<string, InitiativeAccessFacts>,
    today: string,
  ): ReminderSection {
    const last = addDays(today, 6);
    const lines: ReminderLine[] = [];
    for (const i of snapshot.initiatives) {
      if (!OPEN_STATUSES.includes(i.status)) continue;
      const facts = access.get(i.id);
      if (facts && !canSeeInitiative(person, facts)) continue;
      const context = `${i.code} · ${i.title}`;
      const url = `${this.appUrl}/initiatives/${i.id}`;
      for (const t of i.tasks)
        if (
          !t.done &&
          t.assignee?.id === person.membershipId &&
          t.dueDate &&
          t.dueDate >= today &&
          t.dueDate <= last
        )
          lines.push({
            label: `Task: ${t.title}`,
            context,
            detail: `Due ${this.day(t.dueDate)}`,
            url,
          });
      if (i.owner?.id === person.membershipId)
        for (const m of i.milestones)
          if (m.open && m.due >= today && m.due <= last)
            lines.push({
              label: `Milestone: ${m.title}`,
              context,
              detail: `Due ${this.day(m.due)}`,
              url,
            });
    }
    lines.sort((a, b) => (a.detail ?? '').localeCompare(b.detail ?? ''));
    return {
      title: 'Due in the next 7 days',
      lines: lines.slice(0, LINES),
      total: lines.length,
    };
  }

  /** A section with more lines added after its own, within the line limit. */
  private withLines(
    section: ReminderSection,
    extra: ReminderLine[],
  ): ReminderSection {
    const lines = [...section.lines, ...extra];
    return {
      title: section.title,
      lines: lines.slice(0, LINES),
      total: section.total + extra.length,
    };
  }

  /**
   * Open project tasks (of running projects) and meeting action items (of
   * meetings not cancelled) held by members, due after `after` (when given)
   * and on or before `through`.
   */
  private async heldWork(window: {
    after?: string;
    through: string;
  }): Promise<HeldWork[]> {
    const dueDate = {
      ...(window.after ? { gt: utcDay(window.after) } : {}),
      lte: utcDay(window.through),
    };
    const [tasks, actions] = await Promise.all([
      this.db.client.projectTask.findMany({
        where: {
          assigneeId: { not: null },
          status: { not: 'DONE' },
          dueDate,
          project: { status: { in: [...RUNNING_PROJECTS] } },
        },
        select: {
          id: true,
          title: true,
          dueDate: true,
          isMilestone: true,
          assigneeId: true,
          workstream: { select: { name: true } },
          project: { select: { id: true, code: true, name: true } },
        },
      }),
      this.db.client.meetingAction.findMany({
        where: {
          assigneeId: { not: null },
          status: { not: 'DONE' },
          dueDate,
          meeting: { status: { not: 'CANCELLED' } },
        },
        select: {
          id: true,
          title: true,
          dueDate: true,
          assigneeId: true,
          meeting: { select: { id: true, title: true, meetingDate: true } },
        },
      }),
    ]);
    return [
      ...tasks.map((t) => {
        const due = toIsoDate(t.dueDate)!;
        return {
          key: `project-task:${t.id}`,
          holderId: t.assigneeId!,
          dueDate: due,
          line: {
            label: `${t.isMilestone ? 'Project milestone' : 'Project task'}: ${t.title}`,
            context: `${t.project.code} · ${t.project.name} · ${t.workstream.name}`,
            detail: `Due ${this.day(due)}`,
            url: `${this.appUrl}/projects/${t.project.id}`,
          },
        };
      }),
      ...actions.map((a) => {
        const due = toIsoDate(a.dueDate)!;
        return {
          key: `meeting-action:${a.id}`,
          holderId: a.assigneeId!,
          dueDate: due,
          line: {
            label: `Action item: ${a.title}`,
            context: `From ${a.meeting.title}, ${this.day(toIsoDate(a.meeting.meetingDate)!)}`,
            detail: `Due ${this.day(due)}`,
            url: `${this.appUrl}/meetings/${a.meeting.id}`,
          },
        };
      }),
    ];
  }

  /** Scheduled meetings on `date`, with their chair and attendees. */
  private async meetingsOn(date: string) {
    const meetings = await this.db.client.meeting.findMany({
      where: { meetingDate: utcDay(date), status: 'SCHEDULED' },
      select: {
        id: true,
        title: true,
        startTime: true,
        endTime: true,
        location: true,
        chairId: true,
        attendees: { select: { membershipId: true } },
      },
    });
    return meetings.map((m) => ({
      key: `meeting:${m.id}:${date}`,
      people: new Set([m.chairId, ...m.attendees.map((a) => a.membershipId)]),
      line: {
        label: `Meeting: ${m.title}`,
        context: m.location,
        detail: m.startTime
          ? `Tomorrow, ${m.startTime}${m.endTime ? `–${m.endTime}` : ''}`
          : 'Tomorrow',
        url: `${this.appUrl}/meetings/${m.id}`,
      } satisfies ReminderLine,
    }));
  }

  /** One section from findings, the same item in several checks shown once. */
  private section(
    title: string,
    findings: OversightFinding[],
  ): ReminderSection {
    const byItem = new Map<
      string,
      { item: OversightItem; details: string[] }
    >();
    for (const f of findings) {
      const id = `${f.item.kind}:${f.item.id}`;
      const entry = byItem.get(id) ?? { item: f.item, details: [] };
      const detail = f.item.detail ?? MISSING_WORDS[f.key];
      if (detail && !entry.details.includes(detail)) entry.details.push(detail);
      byItem.set(id, entry);
    }
    const lines = [...byItem.values()].map(({ item, details }) =>
      this.line(item, details),
    );
    return { title, lines: lines.slice(0, LINES), total: lines.length };
  }

  private line(item: OversightItem, details: string[]): ReminderLine {
    const where = [
      item.context
        ? `${item.code} · ${item.context}`
        : item.kind === 'INITIATIVE'
          ? item.code
          : null,
      item.pillar ? `${item.pillar.code} ${item.pillar.title}` : null,
    ].filter(Boolean);
    return {
      label: `${KIND_WORDS[item.kind]}: ${item.kind === 'OBJECTIVE' ? `${item.code} ${item.title}` : item.title}`,
      context: where.join(' · ') || null,
      detail: details.join(', ') || null,
      url: item.initiativeId
        ? `${this.appUrl}/initiatives/${item.initiativeId}`
        : `${this.appUrl}/strategy?element=${item.elementId}`,
    };
  }

  // ------------------------------------------------------------ settings

  async settings(): Promise<ReminderSettings> {
    const o = await this.organisation();
    return {
      enabled: o.remindersEnabled,
      day: o.reminderDay,
      hour: o.reminderHour,
      dueSoonDays: o.dueSoonDays,
      overdueLeadDays: o.overdueLeadDays,
      overdueOfficeDays: o.overdueOfficeDays,
      timezone: o.timezone,
      lastDailyOn: toIsoDate(o.remindersDailyOn),
      lastWeeklyOn: toIsoDate(o.remindersWeeklyOn),
    };
  }

  async updateSettings(
    input: UpdateReminderSettingsInput,
  ): Promise<ReminderSettings> {
    const { organisationId } = TenantContext.require();
    await this.db.transaction(async (tx) => {
      const before = await tx.organisation.findUniqueOrThrow({
        where: { id: organisationId },
        select: {
          remindersEnabled: true,
          reminderDay: true,
          reminderHour: true,
          dueSoonDays: true,
          overdueLeadDays: true,
          overdueOfficeDays: true,
        },
      });
      await tx.organisation.update({
        where: { id: organisationId },
        data: {
          remindersEnabled: input.enabled,
          reminderDay: input.day,
          reminderHour: input.hour,
          dueSoonDays: input.dueSoonDays,
          overdueLeadDays: input.overdueLeadDays,
          overdueOfficeDays: input.overdueOfficeDays,
        },
      });
      await recordAudit(tx, {
        action: 'REMINDERS_CHANGED',
        entityType: 'Organisation',
        entityId: organisationId,
        before,
        after: input,
      });
    });
    return this.settings();
  }

  /** Sends this period's reminders now; the timer then finds them sent. */
  async runNow(input: RunRemindersInput): Promise<ReminderRunResult> {
    const o = await this.organisation();
    const clock = localClock(this.clock.now(), o.timezone);
    if (input.run === 'DAILY') {
      await this.claim('remindersDailyOn', clock.date);
      return this.daily(clock.date);
    }
    const weekStart = addDays(
      clock.date,
      -((clock.weekday - o.reminderDay + 7) % 7),
    );
    await this.claim('remindersWeeklyOn', weekStart);
    return this.weekly(weekStart);
  }

  async setPreferences(
    caller: AuthContext,
    input: EmailPreferences,
  ): Promise<EmailPreferences> {
    const updated = await this.db.client.membership.update({
      where: { id: caller.membershipId },
      data: { emailReminders: input.emailReminders },
      select: { emailReminders: true },
    });
    return updated;
  }

  // ------------------------------------------------------------ helpers

  private async organisation() {
    const { organisationId } = TenantContext.require();
    const o = await this.db.client.organisation.findUnique({
      where: { id: organisationId },
      select: {
        name: true,
        timezone: true,
        remindersEnabled: true,
        reminderDay: true,
        reminderHour: true,
        dueSoonDays: true,
        overdueLeadDays: true,
        overdueOfficeDays: true,
        remindersDailyOn: true,
        remindersWeeklyOn: true,
      },
    });
    if (!o)
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'No such organisation.',
      });
    return o;
  }

  /** The plan snapshot, or null when there is no plan yet. */
  private async planOrNull() {
    try {
      return await this.oversight.snapshot(this.clock.now(), null);
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }

  /** Active members who have not turned reminder emails off. */
  private async recipients(): Promise<Map<string, Recipient>> {
    const rows = await this.db.client.membership.findMany({
      where: { status: 'ACTIVE', emailReminders: true },
      select: {
        id: true,
        roles: true,
        user: { select: { name: true, email: true } },
      },
    });
    return new Map(
      rows.map((m) => [
        m.id,
        {
          membershipId: m.id,
          roles: m.roles,
          name: m.user.name,
          email: m.user.email,
        },
      ]),
    );
  }

  private canSee(
    person: Recipient,
    access: Map<string, InitiativeAccessFacts>,
    url: string,
  ): boolean {
    const id = /\/initiatives\/([^/?#]+)/.exec(url)?.[1];
    const facts = id ? access.get(id) : undefined;
    return !facts || canSeeInitiative(person, facts);
  }

  private canSeeItem(
    person: Recipient,
    access: Map<string, InitiativeAccessFacts>,
    item: OversightItem,
  ): boolean {
    const facts = item.initiativeId ? access.get(item.initiativeId) : undefined;
    return !facts || canSeeInitiative(person, facts);
  }

  /** Of these keys, the ones this person has not been sent yet. */
  private async unsent(
    membershipId: string,
    keys: string[],
  ): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    const sent = await this.db.client.notification.findMany({
      where: { membershipId, dedupeKey: { in: keys } },
      select: { dedupeKey: true },
    });
    const done = new Set(sent.map((n) => n.dedupeKey));
    return new Set(keys.filter((k) => !done.has(k)));
  }

  /** Records the notifications (one per key), then emails; a failed email is logged. */
  private async deliver(
    person: Recipient,
    type: string,
    mail: { subject: string; text: string; html: string },
    link: string,
    keys: string[],
  ) {
    const { organisationId } = TenantContext.require();
    await this.db.client.notification.createMany({
      data: keys.map((dedupeKey) => ({
        id: uuidv7(),
        organisationId,
        membershipId: person.membershipId,
        type,
        title: mail.subject,
        link,
        dedupeKey,
      })),
      skipDuplicates: true,
    });
    try {
      await this.mailer.send({ to: person.email, ...mail });
    } catch (error) {
      this.logger.warn(
        `${type} reminder to membership ${person.membershipId} failed: ${(error as Error).message}`,
      );
    }
  }

  private systemCaller(membershipId: string): AuthContext {
    const { organisationId } = TenantContext.require();
    return {
      userId: '',
      organisationId,
      membershipId,
      roles: [],
      sessionId: '',
    };
  }

  private day(iso: string): string {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${iso}T00:00:00Z`));
  }
}
