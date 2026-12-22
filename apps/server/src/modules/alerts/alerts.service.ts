import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type {
  AlertCount,
  AlertEmailChoice,
  AlertEmails,
  AlertList,
  AlertSubject,
  MarkAlertsReadInput,
} from '@sims/contracts';
import { CLOCK, type Clock } from '../../common/clock/clock.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import {
  PrismaService,
  TenantContext,
  TenantPrismaService,
} from '../../infrastructure/database/index.js';
import { JOB_QUEUE, type JobQueue } from '../../infrastructure/jobs/index.js';
import { MAILER, type Mailer } from '../../infrastructure/mail/index.js';
import type { AuthContext } from '../auth/index.js';
import { personSelect, toPersonRef } from '../people/person.js';
import { alertEmail } from './alert-email.js';

/** Emails as changes happen go out within this long, a burst as one. */
const TICK_MS = 2 * 60_000;
/** Alerts older than this are never emailed (say, after turning emails back on). */
const EMAIL_WINDOW_MS = 2 * 24 * 60 * 60_000;
const LIST_SIZE = 50;

/**
 * Alerts (slice 49b, ADR-054): the bell, the inbox, each person's email
 * choice, and the emails. Alerts are written by the services that make the
 * changes (`raise-alerts.ts`); this sends them on.
 */
@Injectable()
export class AlertsService implements OnModuleInit {
  private readonly logger = new Logger(AlertsService.name);
  private readonly appUrl: string;

  constructor(
    private readonly db: TenantPrismaService,
    private readonly prisma: PrismaService,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(JOB_QUEUE) private readonly jobs: JobQueue,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENV) env: Env,
  ) {
    this.appUrl = env.APP_URL.replace(/\/+$/, '');
  }

  onModuleInit() {
    this.jobs.handle('alerts.tick', () => this.tick().then(() => undefined));
    this.jobs.every('alerts.tick', TICK_MS, {});
  }

  // ------------------------------------------------------------ the inbox

  async list(caller: AuthContext): Promise<AlertList> {
    const [rows, unread, me] = await Promise.all([
      this.db.client.alert.findMany({
        where: { membershipId: caller.membershipId },
        orderBy: { createdAt: 'desc' },
        take: LIST_SIZE,
        include: { actor: personSelect },
      }),
      this.unread(caller),
      this.db.client.membership.findUniqueOrThrow({
        where: { id: caller.membershipId },
        select: { alertEmails: true },
      }),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        subject: row.subject as AlertSubject,
        title: row.title,
        context: row.context,
        change: row.change,
        link: row.link,
        actor: toPersonRef(row.actor),
        at: row.createdAt.toISOString(),
        read: row.readAt !== null,
      })),
      unread,
      alertEmails: me.alertEmails as AlertEmailChoice,
    };
  }

  async count(caller: AuthContext): Promise<AlertCount> {
    return { unread: await this.unread(caller) };
  }

  async markRead(
    caller: AuthContext,
    input: MarkAlertsReadInput,
  ): Promise<AlertCount> {
    await this.db.client.alert.updateMany({
      where: {
        membershipId: caller.membershipId,
        readAt: null,
        ...(input.ids ? { id: { in: input.ids } } : {}),
      },
      data: { readAt: this.clock.now() },
    });
    return this.count(caller);
  }

  async setEmails(
    caller: AuthContext,
    input: AlertEmails,
  ): Promise<AlertEmails> {
    const updated = await this.db.client.membership.update({
      where: { id: caller.membershipId },
      data: { alertEmails: input.alertEmails },
      select: { alertEmails: true },
    });
    return { alertEmails: updated.alertEmails as AlertEmailChoice };
  }

  private unread(caller: AuthContext) {
    return this.db.client.alert.count({
      where: { membershipId: caller.membershipId, readAt: null },
    });
  }

  // ------------------------------------------------------------ emails

  /** The timer: each organisation with alerts to email at once. */
  async tick(): Promise<number> {
    const since = new Date(this.clock.now().getTime() - EMAIL_WINDOW_MS);
    const rows = await this.prisma.$queryRaw<{ organisation_id: string }[]>`
      SELECT organisation_id FROM sims_alert_organisations(${since}::timestamp)`;
    let sent = 0;
    for (const row of rows)
      sent += await TenantContext.run(
        { organisationId: row.organisation_id },
        () => this.send('IMMEDIATE'),
      );
    return sent;
  }

  /**
   * Emails each person who chose `choice` the alerts not yet emailed, one
   * email each. Rows are claimed before sending, so an alert is emailed at
   * most once even if two runs overlap. Returns how many emails went out.
   */
  async send(choice: 'IMMEDIATE' | 'DAILY'): Promise<number> {
    const since = new Date(this.clock.now().getTime() - EMAIL_WINDOW_MS);
    const pending = await this.db.client.alert.findMany({
      where: {
        emailedAt: null,
        createdAt: { gte: since },
        membership: { alertEmails: choice, status: 'ACTIVE' },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (pending.length === 0) return 0;
    const now = this.clock.now();
    await this.db.client.alert.updateMany({
      where: { id: { in: pending.map((p) => p.id) }, emailedAt: null },
      data: { emailedAt: now },
    });
    // Only those this run claimed.
    const claimed = await this.db.client.alert.findMany({
      where: { id: { in: pending.map((p) => p.id) }, emailedAt: now },
      orderBy: { createdAt: 'asc' },
      include: {
        actor: { select: { user: { select: { name: true } } } },
        membership: {
          select: { user: { select: { name: true, email: true } } },
        },
      },
    });
    const { organisationId } = TenantContext.require();
    const organisation = await this.db.client.organisation.findUniqueOrThrow({
      where: { id: organisationId },
      select: { name: true },
    });
    const byPerson = new Map<string, typeof claimed>();
    for (const alert of claimed)
      byPerson.set(alert.membershipId, [
        ...(byPerson.get(alert.membershipId) ?? []),
        alert,
      ]);
    let sent = 0;
    for (const alerts of byPerson.values()) {
      const person = alerts[0]!.membership.user;
      const mail = alertEmail({
        organisationName: organisation.name,
        name: person.name,
        daily: choice === 'DAILY',
        alertsUrl: `${this.appUrl}/alerts`,
        lines: alerts.map((alert) => ({
          title: alert.title,
          context: alert.context,
          what: `${alert.actor?.user.name ?? 'Someone'} ${alert.change}`,
          url: `${this.appUrl}${alert.link}`,
        })),
      });
      try {
        await this.mailer.send({ to: person.email, ...mail });
        sent++;
      } catch (error) {
        this.logger.warn(
          `Alert email to membership ${alerts[0]!.membershipId} failed: ${(error as Error).message}`,
        );
      }
    }
    return sent;
  }
}
