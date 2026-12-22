import { Module } from '@nestjs/common';
import { GovernanceModule } from '../governance/governance.module.js';
import { AssumptionsService } from './assumptions.service.js';
import { IndicatorImportService } from './indicator-import.service.js';
import { IndicatorsController } from './indicators.controller.js';
import { IndicatorsService } from './indicators.service.js';

/**
 * Market indicators: the economy, the sector and competitors (slice 51a),
 * and the assumptions initiatives rest on them (slice 51b).
 */
@Module({
  imports: [GovernanceModule],
  controllers: [IndicatorsController],
  providers: [IndicatorsService, IndicatorImportService, AssumptionsService],
  exports: [IndicatorsService],
})
export class IndicatorsModule {}
