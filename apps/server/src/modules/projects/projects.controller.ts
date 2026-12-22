import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { setResponseSchema, type SetResponseInput } from '@sims/contracts';
import {
  type CreateProjectInput,
  createProjectSchema,
  type CreateProjectTaskInput,
  createProjectTaskSchema,
  type CreateWorkstreamInput,
  createWorkstreamSchema,
  idSchema,
  type ProjectDetail,
  type ProjectImportPreview,
  type ProjectImportResult,
  type ProjectList,
  type ProjectSettings,
  STRATEGY_EDITOR_ROLES,
  type UpdateProjectInput,
  updateProjectSchema,
  type UpdateProjectSettingsInput,
  updateProjectSettingsSchema,
  type UpdateProjectTaskInput,
  updateProjectTaskSchema,
  type UpdateWorkstreamInput,
  updateWorkstreamSchema,
  XLSX_MEDIA_TYPE,
} from '@sims/contracts';
import type { Response } from 'express';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { attachment } from '../documents/documents.controller.js';
import type { IncomingFile } from '../documents/documents.service.js';
import { SingleFileUploadInterceptor } from '../documents/single-file-upload.interceptor.js';
import { ProjectImportService } from './project-import.service.js';
import { ProjectsService } from './projects.service.js';

const id = new ZodValidationPipe(idSchema);

/** Projects outside the strategic plan (ADR-046). */
@Controller()
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly imports: ProjectImportService,
  ) {}

  @Get('projects')
  list(@CurrentAuth() caller: AuthContext): Promise<ProjectList> {
    return this.projects.list(caller);
  }

  /** The Strategy Office and the roles it allows (ADR-047). */
  @Post('projects')
  create(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(createProjectSchema)) input: CreateProjectInput,
  ): Promise<ProjectDetail> {
    return this.projects.create(caller, input);
  }

  @Get('project-settings')
  @Roles(...STRATEGY_EDITOR_ROLES)
  settings(): Promise<ProjectSettings> {
    return this.projects.settings();
  }

  @Put('project-settings')
  @Roles(...STRATEGY_EDITOR_ROLES)
  updateSettings(
    @Body(new ZodValidationPipe(updateProjectSettingsSchema))
    input: UpdateProjectSettingsInput,
  ): Promise<ProjectSettings> {
    return this.projects.updateSettings(input);
  }

  @Get('projects/:id')
  detail(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
  ): Promise<ProjectDetail> {
    return this.projects.detail(caller, projectId);
  }

  @Patch('projects/:id')
  update(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
    @Body(new ZodValidationPipe(updateProjectSchema)) input: UpdateProjectInput,
  ): Promise<ProjectDetail> {
    return this.projects.update(caller, projectId, input);
  }

  @Delete('projects/:id')
  @Roles(...STRATEGY_EDITOR_ROLES)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
  ): Promise<void> {
    return this.projects.remove(caller, projectId);
  }

  @Post('projects/:id/workstreams')
  addWorkstream(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
    @Body(new ZodValidationPipe(createWorkstreamSchema))
    input: CreateWorkstreamInput,
  ): Promise<ProjectDetail> {
    return this.projects.addWorkstream(caller, projectId, input);
  }

  @Patch('workstreams/:id')
  updateWorkstream(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) workstreamId: string,
    @Body(new ZodValidationPipe(updateWorkstreamSchema))
    input: UpdateWorkstreamInput,
  ): Promise<ProjectDetail> {
    return this.projects.updateWorkstream(caller, workstreamId, input);
  }

  @Delete('workstreams/:id')
  removeWorkstream(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) workstreamId: string,
  ): Promise<ProjectDetail> {
    return this.projects.removeWorkstream(caller, workstreamId);
  }

  @Post('projects/:id/tasks')
  addTask(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
    @Body(new ZodValidationPipe(createProjectTaskSchema))
    input: CreateProjectTaskInput,
  ): Promise<ProjectDetail> {
    return this.projects.addTask(caller, projectId, input);
  }

  @Patch('project-tasks/:id')
  updateTask(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) taskId: string,
    @Body(new ZodValidationPipe(updateProjectTaskSchema))
    input: UpdateProjectTaskInput,
  ): Promise<ProjectDetail> {
    return this.projects.updateTask(caller, taskId, input);
  }

  @Put('project-tasks/:id/response')
  setTaskResponse(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) taskId: string,
    @Body(new ZodValidationPipe(setResponseSchema)) input: SetResponseInput,
  ): Promise<ProjectDetail> {
    return this.projects.setTaskResponse(caller, taskId, input);
  }

  @Delete('project-tasks/:id')
  removeTask(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) taskId: string,
  ): Promise<ProjectDetail> {
    return this.projects.removeTask(caller, taskId);
  }

  // ------------------------------------------------------- bulk upload

  @Get('projects/:id/import/template')
  async template(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const file = await this.imports.template(caller, projectId);
    response.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(file.content, {
      type: XLSX_MEDIA_TYPE,
      disposition: attachment(file.fileName),
      length: file.content.length,
    });
  }

  /** Multipart, the filled-in template in the field "file". Changes nothing. */
  @Post('projects/:id/import/preview')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(SingleFileUploadInterceptor)
  preview(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<ProjectImportPreview> {
    return this.imports.preview(caller, projectId, file);
  }

  /** The same file again: adds everything, or nothing while rows are wrong. */
  @Post('projects/:id/import')
  @UseInterceptors(SingleFileUploadInterceptor)
  apply(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<ProjectImportResult> {
    return this.imports.apply(caller, projectId, file);
  }
}
