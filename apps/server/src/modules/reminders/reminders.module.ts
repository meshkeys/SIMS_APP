import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module.js';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { IndicatorsModule } from '../indicators/indicators.module.js';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import { QuestionsModule } from '../questions/questions.module.js';
import { RemindersController } from './reminders.controller.js';
import { RemindersService } from './reminders.service.js';

/** Reminder emails on a timer: daily, weekly, nudges (ADR-043). */
@Module({
  imports: [
    AlertsModule,
    DashboardModule,
    GovernanceModule,
    IndicatorsModule,
    QuestionsModule,
  ],
  controllers: [RemindersController],
  providers: [RemindersService, WorkRequestsService],
  exports: [RemindersService],
})
export class RemindersModule {}
