import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import {
  type PlanImportPreview,
  type PlanImportResult,
  STRATEGY_EDITOR_ROLES,
  XLSX_MEDIA_TYPE,
} from '@sims/contracts';
import type { Response } from 'express';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { attachment } from '../documents/documents.controller.js';
import type { IncomingFile } from '../documents/documents.service.js';
import { SingleFileUploadInterceptor } from '../documents/single-file-upload.interceptor.js';
import { PlanImportService } from './plan-import.service.js';

/** Bulk set-up from a spreadsheet (ADR-041): template, preview, import. */
@Controller('plans/current/import')
export class PlanImportController {
  constructor(private readonly imports: PlanImportService) {}

  @Get('template')
  @Roles(...STRATEGY_EDITOR_ROLES)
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

  /** Multipart, the filled-in template in the field "file". Changes nothing. */
  @Post('preview')
  @Roles(...STRATEGY_EDITOR_ROLES)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(SingleFileUploadInterceptor)
  preview(
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<PlanImportPreview> {
    return this.imports.preview(file);
  }

  /** The same file again: adds everything, or nothing while rows are wrong. */
  @Post()
  @Roles(...STRATEGY_EDITOR_ROLES)
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(SingleFileUploadInterceptor)
  apply(
    @CurrentAuth() caller: AuthContext,
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<PlanImportResult> {
    return this.imports.apply(caller, file);
  }
}
