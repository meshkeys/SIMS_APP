import { Module } from '@nestjs/common';
import { StrategyModule } from '../strategy/strategy.module.js';
import { BenefitsController } from './benefits.controller.js';
import { BenefitsService } from './benefits.service.js';
import { PerformanceController } from './performance.controller.js';
import { PerformanceService } from './performance.service.js';

/** The KPIs & benefits realisation page, and benefits per initiative. */
@Module({
  imports: [StrategyModule],
  controllers: [PerformanceController, BenefitsController],
  providers: [PerformanceService, BenefitsService],
})
export class PerformanceModule {}
