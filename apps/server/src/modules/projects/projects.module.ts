import { Module } from '@nestjs/common';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import { BudgetImportService } from './budget-import.service.js';
import { ProjectBudgetController } from './project-budget.controller.js';
import { ProjectBudgetService } from './project-budget.service.js';
import { ProjectImportService } from './project-import.service.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

/** Projects outside the strategic plan: workstreams, tasks, budget, bulk upload (ADR-046, 048). */
@Module({
  controllers: [ProjectsController, ProjectBudgetController],
  providers: [
    ProjectsService,
    ProjectImportService,
    ProjectBudgetService,
    BudgetImportService,
    WorkRequestsService,
  ],
})
export class ProjectsModule {}
