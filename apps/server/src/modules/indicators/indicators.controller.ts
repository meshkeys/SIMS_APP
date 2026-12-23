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
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import {
  type AssumptionView,
  type CreateAssumptionInput,
  createAssumptionSchema,
  type InitiativeAssumptions,
  type UpdateAssumptionInput,
  updateAssumptionSchema,
  type CreateIndicatorInput,
  createIndicatorSchema,
  idSchema,
  type IndicatorDetail,
  type IndicatorFetchAllResult,
  type IndicatorFetchResult,
  type IndicatorImportPreview,
  type IndicatorImportResult,
  type IndicatorList,
  type IndicatorQuery,
  indicatorQuerySchema,
  type IndicatorStarterResult,
  type RecordIndicatorValueInput,
  recordIndicatorValueSchema,
  STRATEGY_EDITOR_ROLES,
  type UpdateIndicatorInput,
  updateIndicatorSchema,
  XLSX_MEDIA_TYPE,
} from '@sims/contracts';
import type { Response } from 'express';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { attachment } from '../documents/documents.controller.js';
import type { IncomingFile } from '../documents/documents.service.js';
import { SingleFileUploadInterceptor } from '../documents/single-file-upload.interceptor.js';
import { AssumptionsService } from './assumptions.service.js';
import { IndicatorFeedsService } from './indicator-feeds.service.js';
import { IndicatorImportService } from './indicator-import.service.js';
import { IndicatorsService } from './indicators.service.js';

const id = new ZodValidationPipe(idSchema);

/** Market indicators and their values (slice 51a, ADR-056). */
@Controller()
export class IndicatorsController {
  constructor(
    private readonly indicators: IndicatorsService,
    private readonly imports: IndicatorImportService,
    private readonly assumptions: AssumptionsService,
    private readonly feeds: IndicatorFeedsService,
  ) {}

  @Get('indicators')
  list(
    @CurrentAuth() caller: AuthContext,
    @Query(new ZodValidationPipe(indicatorQuerySchema)) query: IndicatorQuery,
  ): Promise<IndicatorList> {
    return this.indicators.list(caller, query);
  }

  @Roles(...STRATEGY_EDITOR_ROLES)
  @Post('indicators')
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(createIndicatorSchema))
    input: CreateIndicatorInput,
  ): Promise<IndicatorDetail> {
    return this.indicators.create(caller, input);
  }

  @Roles(...STRATEGY_EDITOR_ROLES)
  @Post('indicators/starter-set')
  @HttpCode(HttpStatus.OK)
  starter(): Promise<IndicatorStarterResult> {
    return this.indicators.addStarterSet();
  }

  @Roles(...STRATEGY_EDITOR_ROLES)
  @Post('indicators/fetch')
  @HttpCode(HttpStatus.OK)
  fetchAll(): Promise<IndicatorFetchAllResult> {
    return this.feeds.fetchAll();
  }

  @Roles(...STRATEGY_EDITOR_ROLES)
  @Post('indicators/:id/fetch')
  @HttpCode(HttpStatus.OK)
  fetchOne(@Param('id', id) indicatorId: string): Promise<IndicatorFetchResult> {
    return this.feeds.fetchOne(indicatorId);
  }

  // The upload routes come before :id, which would otherwise match "import".
  @Roles(...STRATEGY_EDITOR_ROLES)
  @Get('indicators/import/template')
  async template(
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const file = await this.imports.template();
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

  @Roles(...STRATEGY_EDITOR_ROLES)
  @Post('indicators/import/preview')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(SingleFileUploadInterceptor)
  preview(
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<IndicatorImportPreview> {
    return this.imports.preview(file);
  }

  @Roles(...STRATEGY_EDITOR_ROLES)
  @Post('indicators/import')
  @UseInterceptors(SingleFileUploadInterceptor)
  apply(
    @CurrentAuth() caller: AuthContext,
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<IndicatorImportResult> {
    return this.imports.apply(caller, file);
  }

  @Get('indicators/:id')
  get(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) indicatorId: string,
  ): Promise<IndicatorDetail> {
    return this.indicators.get(caller, indicatorId);
  }

  @Roles(...STRATEGY_EDITOR_ROLES)
  @Patch('indicators/:id')
  update(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) indicatorId: string,
    @Body(new ZodValidationPipe(updateIndicatorSchema))
    input: UpdateIndicatorInput,
  ): Promise<IndicatorDetail> {
    return this.indicators.update(caller, indicatorId, input);
  }

  @Roles(...STRATEGY_EDITOR_ROLES)
  @Delete('indicators/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', id) indicatorId: string): Promise<void> {
    return this.indicators.remove(indicatorId);
  }

  @Roles(...STRATEGY_EDITOR_ROLES)
  @Put('indicators/:id/values')
  record(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) indicatorId: string,
    @Body(new ZodValidationPipe(recordIndicatorValueSchema))
    input: RecordIndicatorValueInput,
  ): Promise<IndicatorDetail> {
    return this.indicators.recordValue(caller, indicatorId, input);
  }

  @Roles(...STRATEGY_EDITOR_ROLES)
  @Delete('indicator-values/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeValue(@Param('id', id) valueId: string): Promise<void> {
    return this.indicators.removeValue(valueId);
  }

  // Assumptions (slice 51b): who may change them is decided per initiative.

  @Get('initiatives/:id/assumptions')
  listAssumptions(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) initiativeId: string,
  ): Promise<InitiativeAssumptions> {
    return this.assumptions.list(caller, initiativeId);
  }

  @Post('initiatives/:id/assumptions')
  @HttpCode(HttpStatus.CREATED)
  addAssumption(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) initiativeId: string,
    @Body(new ZodValidationPipe(createAssumptionSchema))
    input: CreateAssumptionInput,
  ): Promise<AssumptionView> {
    return this.assumptions.add(caller, initiativeId, input);
  }

  @Patch('assumptions/:id')
  updateAssumption(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) assumptionId: string,
    @Body(new ZodValidationPipe(updateAssumptionSchema))
    input: UpdateAssumptionInput,
  ): Promise<AssumptionView> {
    return this.assumptions.update(caller, assumptionId, input);
  }

  @Delete('assumptions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeAssumption(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) assumptionId: string,
  ): Promise<void> {
    return this.assumptions.remove(caller, assumptionId);
  }
}
