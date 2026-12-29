import { Module } from '@nestjs/common';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import {
  ElementsController,
  GroupObjectivesController,
} from './elements.controller.js';
import { ElementsService } from './elements.service.js';
import { GroupObjectivesService } from './group-objectives.service.js';
import { FrameworkTemplatesController } from './framework-templates.controller.js';
import { PlanImportController } from './plan-import.controller.js';
import { PlanImportService } from './plan-import.service.js';
import { PlansController } from './plans.controller.js';
import { PlansService } from './plans.service.js';
import { StrategyMapService } from './strategy-map.service.js';

/** Strategic plans, their configurable framework levels, and the strategy tree. */
@Module({
  controllers: [
    PlanImportController,
    PlansController,
    ElementsController,
    GroupObjectivesController,
    FrameworkTemplatesController,
  ],
  providers: [
    PlansService,
    ElementsService,
    StrategyMapService,
    PlanImportService,
    GroupObjectivesService,
    WorkRequestsService,
  ],
  exports: [PlansService],
})
export class StrategyModule {}
