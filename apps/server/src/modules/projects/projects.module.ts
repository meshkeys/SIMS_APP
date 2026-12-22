import { Module } from '@nestjs/common';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import { ProjectImportService } from './project-import.service.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

/** Projects outside the strategic plan: workstreams, tasks, bulk upload (ADR-046). */
@Module({
  controllers: [ProjectsController],
  providers: [ProjectsService, ProjectImportService, WorkRequestsService],
})
export class ProjectsModule {}
