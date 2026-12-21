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
import type { AuthContext } from '../auth/index.js';
import { OversightService } from '../dashboard/oversight.service.js';
import { EscalationsService } from '../governance/escalations.service.js';
import type { RequestedWork } from '../invitations/work-request-email.js';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import {
  dueSoonEmail,
  type ReminderLine,
  type ReminderSection,
  weeklyEmail,
} from './reminder-emails.js';

/** How often the timer looks for organisations that are due. */
const TICK_MS = 15 * 60_000;
/** Lines per section of an email; the rest are counted. */
const LINES = 8;
/** People invited are nudged once, this long after they were invited. */
const NUDGE_AFTER_DAYS = 3;
/** Who gets the plan at a glance in their weekly email. */
const LEADER_ROLES: readonly Role[] = ['STRATEGY_OFFICE', 'CEO'];
const OPEN_STATUSES = ['DRAFT', 'PROPOSED', 'APPROVED', 'ACTIVE', 'ON_HOLD'];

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
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(JOB_QUEUE) private readonly jobs: JobQueue,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENV) env: Env,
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
    try {
      await this.escalations.sweep();
    } catch (error) {
      this.logger.error(`Escalation sweep failed: ${(error as Error).message}`);
    }
    const organisation = await this.organisation();
    if (organisation.dueSoonDays > 0) {
      const plan = await this.planOrNull();
      if (plan)
        result = await this.dueSoon(
          plan,
          localDate,
          organisation.dueSoonDays,
          organisation.name,
        );
    }
    const nudged = await this.nudgeInvitees();
    return { sent: result.sent + nudged, skipped: result.skipped };
  }

  private async dueSoon(
    plan: Awaited<ReturnType<OversightService['snapshot']>>,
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
    for (const i of plan.snapshot.initiatives) {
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
    for (const [personId, entries] of due) {
      const person = recipients.get(personId);
      if (!person) continue;
      const visible = entries.filter(({ line }) =>
        this.canSee(person, plan.access, line.url),
      );
      const fresh = await this.unsent(
        personId,
        visible.map((v) => v.key),
      );
      const lines = visible.filter((v) => fresh.has(v.key));
      if (lines.length === 0) {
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
        ],
        overview: null,
        button: { label: 'Open My work', url: `${this.appUrl}/my-work` },
        settingsUrl: `${this.appUrl}/my-work`,
      });
      await this.deliver(
        person,
        'DUE_SOON',
        mail,
        `${this.appUrl}/my-work`,
        lines.map((l) => l.key),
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
    if (!plan) return { sent: 0, skipped: 0 };
    const organisation = await this.organisation();
    const today = localClock(this.clock.now(), organisation.timezone).date;
    const weekday = WEEKDAY_NAMES[organisation.reminderDay - 1]!;
    const findings = findOversight(plan.snapshot);
    const recipients = await this.recipients();
    const key = `weekly:${weekStart}`;
    let sent = 0;
    let skipped = 0;

    for (const person of recipients.values()) {
      const seen = findings.filter((f) =>
        this.canSeeItem(person, plan.access, f.item),
      );
      const mine = seen.filter(
        (f) =>
          f.responsibleId === person.membershipId && f.key !== 'TO_BE_REVIEWED',
      );
      const sections = [
        this.section(
          'Overdue',
          mine.filter((f) => f.group === 'OVERDUE'),
        ),
        this.dueThisWeek(plan.snapshot, person, plan.access, today),
        this.section(
          'Off track',
          mine.filter((f) => f.group === 'OFF_TRACK'),
        ),
        this.section(
          'To fill in',
          mine.filter((f) => f.group === 'MISSING'),
        ),
      ].filter((s): s is ReminderSection => s !== null && s.total > 0);
      const leader = person.roles.some((r) => LEADER_ROLES.includes(r));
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
        },
      });
      await tx.organisation.update({
        where: { id: organisationId },
        data: {
          remindersEnabled: input.enabled,
          reminderDay: input.day,
          reminderHour: input.hour,
          dueSoonDays: input.dueSoonDays,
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
