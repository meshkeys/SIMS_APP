import { Module } from '@nestjs/common';
import { DashboardModule } from '../dashboard/dashboard.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import { RemindersController } from './reminders.controller.js';
import { RemindersService } from './reminders.service.js';

/** Reminder emails on a timer: daily, weekly, nudges (ADR-043). */
@Module({
  imports: [DashboardModule, GovernanceModule],
  controllers: [RemindersController],
  providers: [RemindersService, WorkRequestsService],
  exports: [RemindersService],
})
export class RemindersModule {}
