import { Module } from '@nestjs/common';
import { GovernanceModule } from '../governance/governance.module.js';
import { AssumptionsService } from './assumptions.service.js';
import {
  FEED_DOWNLOAD,
  httpDownload,
  IndicatorFeedsService,
} from './indicator-feeds.service.js';
import { IndicatorImportService } from './indicator-import.service.js';
import { IndicatorsController } from './indicators.controller.js';
import { IndicatorsService } from './indicators.service.js';

/**
 * Market indicators: the economy, the sector and competitors (slice 51a),
 * the assumptions initiatives rest on them (slice 51b), and values fetched
 * from official feeds (slice 51d).
 */
@Module({
  imports: [GovernanceModule],
  controllers: [IndicatorsController],
  providers: [
    IndicatorsService,
    IndicatorImportService,
    AssumptionsService,
    IndicatorFeedsService,
    { provide: FEED_DOWNLOAD, useValue: httpDownload },
  ],
  exports: [IndicatorsService, IndicatorFeedsService],
})
export class IndicatorsModule {}
