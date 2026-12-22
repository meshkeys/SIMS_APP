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
import { setResponseSchema, type SetResponseInput } from '@sims/contracts';
import {
  type AddMeetingActionInput,
  addMeetingActionSchema,
  type CreateMeetingInput,
  createMeetingSchema,
  idSchema,
  type MeetingDetail,
  type MeetingImportPreview,
  type MeetingImportResult,
  MEETING_REGISTER_ROLES,
  type MeetingList,
  type MeetingQuery,
  meetingQuerySchema,
  type MeetingRegister,
  type SetAttendeesInput,
  setAttendeesSchema,
  type UpdateMeetingActionInput,
  updateMeetingActionSchema,
  type UpdateMeetingInput,
  updateMeetingSchema,
  XLSX_MEDIA_TYPE,
} from '@sims/contracts';
import type { Response } from 'express';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { attachment } from '../documents/documents.controller.js';
import type { IncomingFile } from '../documents/documents.service.js';
import { SingleFileUploadInterceptor } from '../documents/single-file-upload.interceptor.js';
import { MeetingImportService } from './meeting-import.service.js';
import { MeetingsService } from './meetings.service.js';

const id = new ZodValidationPipe(idSchema);

/** Meetings, their minutes and action items (ADR-049). */
@Controller()
export class MeetingsController {
  constructor(
    private readonly meetings: MeetingsService,
    private readonly imports: MeetingImportService,
  ) {}

  // The upload routes come before `meetings/:id`, which would match them.

  @Get('meetings/import/template')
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

  @Post('meetings/import/preview')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(SingleFileUploadInterceptor)
  preview(
    @CurrentAuth() caller: AuthContext,
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<MeetingImportPreview> {
    return this.imports.preview(caller, file);
  }

  @Post('meetings/import')
  @UseInterceptors(SingleFileUploadInterceptor)
  apply(
    @CurrentAuth() caller: AuthContext,
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<MeetingImportResult> {
    return this.imports.apply(caller, file);
  }

  @Get('meetings/register')
  @Roles(...MEETING_REGISTER_ROLES)
  register(@CurrentAuth() caller: AuthContext): Promise<MeetingRegister> {
    return this.meetings.register(caller);
  }

  @Get('meetings')
  list(
    @CurrentAuth() caller: AuthContext,
    @Query(new ZodValidationPipe(meetingQuerySchema)) query: MeetingQuery,
  ): Promise<MeetingList> {
    return this.meetings.list(caller, query);
  }

  @Post('meetings')
  create(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(createMeetingSchema)) input: CreateMeetingInput,
  ): Promise<MeetingDetail> {
    return this.meetings.create(caller, input);
  }

  @Get('meetings/:id')
  detail(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) meetingId: string,
  ): Promise<MeetingDetail> {
    return this.meetings.detail(caller, meetingId);
  }

  @Patch('meetings/:id')
  update(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) meetingId: string,
    @Body(new ZodValidationPipe(updateMeetingSchema)) input: UpdateMeetingInput,
  ): Promise<MeetingDetail> {
    return this.meetings.update(caller, meetingId, input);
  }

  @Delete('meetings/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) meetingId: string,
  ): Promise<void> {
    return this.meetings.remove(caller, meetingId);
  }

  @Put('meetings/:id/attendees')
  setAttendees(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) meetingId: string,
    @Body(new ZodValidationPipe(setAttendeesSchema)) input: SetAttendeesInput,
  ): Promise<MeetingDetail> {
    return this.meetings.setAttendees(caller, meetingId, input);
  }

  @Post('meetings/:id/actions')
  addAction(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) meetingId: string,
    @Body(new ZodValidationPipe(addMeetingActionSchema))
    input: AddMeetingActionInput,
  ): Promise<MeetingDetail> {
    return this.meetings.addAction(caller, meetingId, input);
  }

  @Patch('meeting-actions/:id')
  updateAction(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) actionId: string,
    @Body(new ZodValidationPipe(updateMeetingActionSchema))
    input: UpdateMeetingActionInput,
  ): Promise<MeetingDetail> {
    return this.meetings.updateAction(caller, actionId, input);
  }

  @Put('meeting-actions/:id/response')
  setActionResponse(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) actionId: string,
    @Body(new ZodValidationPipe(setResponseSchema)) input: SetResponseInput,
  ): Promise<MeetingDetail> {
    return this.meetings.setActionResponse(caller, actionId, input);
  }

  @Delete('meeting-actions/:id')
  removeAction(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) actionId: string,
  ): Promise<MeetingDetail> {
    return this.meetings.removeAction(caller, actionId);
  }

  @Post('meetings/:id/files')
  @UseInterceptors(SingleFileUploadInterceptor)
  uploadFile(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) meetingId: string,
    @UploadedFile() file: IncomingFile | undefined,
  ): Promise<MeetingDetail> {
    return this.meetings.uploadFile(caller, meetingId, file);
  }

  @Get('meeting-files/:id/download')
  async download(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) documentId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const file = await this.meetings.downloadFile(caller, documentId);
    response.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(file.stream, {
      type: file.mimeType,
      disposition: attachment(file.fileName),
      length: file.sizeBytes,
    });
  }

  @Delete('meeting-files/:id')
  removeFile(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) documentId: string,
  ): Promise<MeetingDetail> {
    return this.meetings.removeFile(caller, documentId);
  }
}
