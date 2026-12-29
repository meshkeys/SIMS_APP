import { Module } from '@nestjs/common';
import { InvitationsModule } from '../invitations/invitations.module.js';
import { GroupsController } from './groups.controller.js';
import { GroupOverviewService } from './group-overview.service.js';
import { GroupsService } from './groups.service.js';

/** Groups of companies: a parent, its subsidiaries and group roles (ADR-069). */
@Module({
  imports: [InvitationsModule],
  controllers: [GroupsController],
  providers: [GroupsService, GroupOverviewService],
  exports: [GroupsService],
})
export class GroupsModule {}
