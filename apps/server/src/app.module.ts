import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ClockModule } from './common/clock/clock.js';
import { rateLimitOptions } from './common/http/rate-limit.js';
import { ConfigModule, ENV } from './config/config.module.js';
import type { Env } from './config/env.js';
import { ApiDocsModule } from './api-docs/api-docs.module.js';
import { HealthModule } from './health/health.module.js';
import { DatabaseModule } from './infrastructure/database/index.js';
import { MailModule } from './infrastructure/mail/index.js';
import { JobsModule } from './infrastructure/jobs/index.js';
import { StorageModule } from './infrastructure/storage/index.js';
import {
  AccessTokenGuard,
  AuthModule,
  RolesGuard,
  TenantContextInterceptor,
} from './modules/auth/index.js';
import { LicensingModule, ReadOnlyGuard } from './modules/licensing/index.js';
import { InvitationsModule } from './modules/invitations/invitations.module.js';
import { GroupsModule } from './modules/groups/groups.module.js';
import { QuestionsModule } from './modules/questions/questions.module.js';
import { DeliveryModule } from './modules/delivery/delivery.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { OnboardingModule } from './modules/onboarding/onboarding.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { DocumentsModule } from './modules/documents/documents.module.js';
import { PeopleModule } from './modules/people/people.module.js';
import { GovernanceModule } from './modules/governance/governance.module.js';
import { KpisModule } from './modules/kpis/kpis.module.js';
import { PerformanceModule } from './modules/performance/performance.module.js';
import { ReportingModule } from './modules/reporting/reporting.module.js';
import { RemindersModule } from './modules/reminders/reminders.module.js';
import { AlertsModule } from './modules/alerts/alerts.module.js';
import { IndicatorsModule } from './modules/indicators/indicators.module.js';
import { RealignmentModule } from './modules/realignment/realignment.module.js';
import { ProjectsModule } from './modules/projects/projects.module.js';
import { MeetingsModule } from './modules/meetings/meetings.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { StrategyModule } from './modules/strategy/strategy.module.js';

@Module({
  imports: [
    ConfigModule,
    ClockModule,
    DatabaseModule,
    MailModule,
    StorageModule,
    JobsModule,
    ThrottlerModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => rateLimitOptions(env),
    }),
    HealthModule,
    ApiDocsModule,
    AuthModule,
    LicensingModule,
    InvitationsModule,
    GroupsModule,
    QuestionsModule,
    StrategyModule,
    KpisModule,
    DeliveryModule,
    ReportingModule,
    GovernanceModule,
    DashboardModule,
    PerformanceModule,
    ProjectsModule,
    MeetingsModule,
    DocumentsModule,
    ReportsModule,
    RemindersModule,
    AlertsModule,
    IndicatorsModule,
    RealignmentModule,
    AdminModule,
    OnboardingModule,
    PeopleModule,
  ],
  providers: [
    // Global guards run in this order: rate limit → authentication → roles →
    // licence (no changes once the install is read-only, ADR-068).
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: AccessTokenGuard },
    { provide: APP_GUARD, useExisting: RolesGuard },
    { provide: APP_GUARD, useExisting: ReadOnlyGuard },
    // Authenticated requests run inside their organisation's tenant context.
    { provide: APP_INTERCEPTOR, useExisting: TenantContextInterceptor },
  ],
})
export class AppModule {}
