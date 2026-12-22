import { Module } from '@nestjs/common';
import { DeliveryModule } from '../delivery/delivery.module.js';
import { GovernanceModule } from '../governance/governance.module.js';
import { ReportingModule } from '../reporting/reporting.module.js';
import { StrategyModule } from '../strategy/strategy.module.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';
import { DeliveryOversightService } from './delivery-oversight.service.js';
import { OversightController } from './oversight.controller.js';
import { OversightService } from './oversight.service.js';

/** Read models for the Command Centre and the oversight view. */
@Module({
  imports: [StrategyModule, DeliveryModule, ReportingModule, GovernanceModule],
  controllers: [DashboardController, OversightController],
  providers: [DashboardService, OversightService, DeliveryOversightService],
  exports: [OversightService],
})
export class DashboardModule {}
