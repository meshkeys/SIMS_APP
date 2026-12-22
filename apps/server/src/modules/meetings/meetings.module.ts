import { Module } from '@nestjs/common';
import { WorkRequestsService } from '../invitations/work-requests.service.js';
import { MeetingImportService } from './meeting-import.service.js';
import { MeetingsController } from './meetings.controller.js';
import { MeetingsService } from './meetings.service.js';

/** Meetings anyone calls, seen only by their own people (ADR-049). */
@Module({
  controllers: [MeetingsController],
  providers: [MeetingsService, MeetingImportService, WorkRequestsService],
})
export class MeetingsModule {}
