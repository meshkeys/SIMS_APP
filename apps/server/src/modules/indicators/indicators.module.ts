import { Module } from '@nestjs/common';
import { IndicatorImportService } from './indicator-import.service.js';
import { IndicatorsController } from './indicators.controller.js';
import { IndicatorsService } from './indicators.service.js';

/** Market indicators: the economy, the sector and competitors (slice 51a). */
@Module({
  controllers: [IndicatorsController],
  providers: [IndicatorsService, IndicatorImportService],
  exports: [IndicatorsService],
})
export class IndicatorsModule {}
