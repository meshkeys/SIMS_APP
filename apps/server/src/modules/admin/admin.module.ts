import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { GroupsModule } from '../groups/groups.module.js';
import { AdminController } from './admin.controller.js';
import { AuditLogService } from './audit-log.service.js';
import { DepartmentsAdminService } from './departments-admin.service.js';
import { MembersAdminService } from './members-admin.service.js';
import { OrganisationService } from './organisation.service.js';

/** Administration: members and roles, departments, organisation settings, audit log. */
@Module({
  imports: [AuthModule, GroupsModule],
  controllers: [AdminController],
  providers: [
    MembersAdminService,
    DepartmentsAdminService,
    OrganisationService,
    AuditLogService,
  ],
  exports: [OrganisationService],
})
export class AdminModule {}
