import { Module } from '@nestjs/common';
import { DeliveryModule } from '../delivery/delivery.module.js';
import { StrategyModule } from '../strategy/strategy.module.js';
import { RealignmentController } from './realignment.controller.js';
import { RealignmentService } from './realignment.service.js';

/** Quarterly realignment reviews: priorities and continue, speed up, pause or stop (slice 51f). */
@Module({
  imports: [StrategyModule, DeliveryModule],
  controllers: [RealignmentController],
  providers: [RealignmentService],
})
export class RealignmentModule {}
