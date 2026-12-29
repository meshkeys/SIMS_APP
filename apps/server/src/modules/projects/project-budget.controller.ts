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
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import {
  type BudgetImportPreview,
  type BudgetImportResult,
  type CreateBudgetLineInput,
  createBudgetLineSchema,
  type CreateResourceInput,
  createResourceSchema,
  type DecideResourceInput,
  decideResourceSchema,
  idSchema,
  type ProjectBudget,
  type UpdateBudgetLineInput,
  updateBudgetLineSchema,
  type UpdateResourceInput,
  updateResourceSchema,
  XLSX_MEDIA_TYPE,
} from '@sims/contracts';
import type { Response } from 'express';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth } from '../auth/index.js';
import { attachment } from '../documents/documents.controller.js';
import type { IncomingFile } from '../documents/documents.service.js';
import { SingleFileUploadInterceptor } from '../documents/single-file-upload.interceptor.js';
import { BudgetImportService } from './budget-import.service.js';
import { ProjectBudgetService } from './project-budget.service.js';

const id = new ZodValidationPipe(idSchema);

/** A project's budget and the resources it needs (ADR-048). */
@Controller()
export class ProjectBudgetController {
  constructor(
    private readonly budgets: ProjectBudgetService,
    private readonly imports: BudgetImportService,
  ) {}

  @Get('projects/:id/budget')
  budget(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
  ): Promise<ProjectBudget> {
    return this.budgets.budget(caller, projectId);
  }

  @Post('projects/:id/budget-lines')
  addLine(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
    @Body(new ZodValidationPipe(createBudgetLineSchema))
    input: CreateBudgetLineInput,
  ): Promise<ProjectBudget> {
    return this.budgets.addLine(caller, projectId, input);
  }

  @Patch('budget-lines/:id')
  updateLine(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) lineId: string,
    @Body(new ZodValidationPipe(updateBudgetLineSchema))
    input: UpdateBudgetLineInput,
  ): Promise<ProjectBudget> {
    return this.budgets.updateLine(caller, lineId, input);
  }

  @Delete('budget-lines/:id')
  removeLine(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) lineId: string,
  ): Promise<ProjectBudget> {
    return this.budgets.removeLine(caller, lineId);
  }

  @Post('projects/:id/resources')
  request(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
    @Body(new ZodValidationPipe(createResourceSchema))
    input: CreateResourceInput,
  ): Promise<ProjectBudget> {
    return this.budgets.request(caller, projectId, input);
  }

  @Patch('project-resources/:id')
  update(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) resourceId: string,
    @Body(new ZodValidationPipe(updateResourceSchema))
    input: UpdateResourceInput,
  ): Promise<ProjectBudget> {
    return this.budgets.update(caller, resourceId, input);
  }

  @Delete('project-resources/:id')
  remove(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) resourceId: string,
  ): Promise<ProjectBudget> {
    return this.budgets.remove(caller, resourceId);
  }

  /** Whoever the request went to decides (ADR-079): checked in the service. */
  @Post('project-resources/:id/decision')
  @HttpCode(HttpStatus.OK)
  decide(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) resourceId: string,
    @Body(new ZodValidationPipe(decideResourceSchema))
    input: DecideResourceInput,
  ): Promise<ProjectBudget> {
    return this.budgets.decide(caller, resourceId, input);
  }

  @Post('project-resources/:id/secure')
  @HttpCode(HttpStatus.OK)
  secure(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) resourceId: string,
  ): Promise<ProjectBudget> {
    return this.budgets.secure(caller, resourceId);
  }

  @Get('projects/:id/budget/import/template')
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

  @Post('projects/:id/budget/import/preview')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(SingleFileUploadInterceptor)
  preview(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<BudgetImportPreview> {
    return this.imports.preview(caller, projectId, file);
  }

  @Post('projects/:id/budget/import')
  @UseInterceptors(SingleFileUploadInterceptor)
  apply(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) projectId: string,
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<BudgetImportResult> {
    return this.imports.apply(caller, projectId, file);
  }
}
