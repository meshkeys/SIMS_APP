import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import {
  type CreatedSubsidiary,
  type CreateSubsidiaryInput,
  createSubsidiarySchema,
  GROUP_ADMIN_ROLES,
  idSchema,
  type GroupOverview,
  type GroupView,
  type SetGroupRoleInput,
  setGroupRoleSchema,
} from '@sims/contracts';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { GroupOverviewService } from './group-overview.service.js';
import { GroupsService } from './groups.service.js';

@Controller('group')
export class GroupsController {
  constructor(
    private readonly groups: GroupsService,
    private readonly overviews: GroupOverviewService,
  ) {}

  /** Every company side by side (slice 56d): overseers in a holding company. */
  @Get('overview')
  overview(@CurrentAuth() caller: AuthContext): Promise<GroupOverview> {
    return this.overviews.overview(caller);
  }

  @Get()
  @Roles(...GROUP_ADMIN_ROLES)
  view(@CurrentAuth() caller: AuthContext): Promise<GroupView> {
    return this.groups.view(caller);
  }

  @Post('subsidiaries')
  @Roles(...GROUP_ADMIN_ROLES)
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(createSubsidiarySchema))
    input: CreateSubsidiaryInput,
  ): Promise<CreatedSubsidiary> {
    return this.groups.createSubsidiary(caller, input);
  }

  @Put('oversight/:membershipId')
  @Roles(...GROUP_ADMIN_ROLES)
  setGroupRole(
    @CurrentAuth() caller: AuthContext,
    @Param('membershipId', new ZodValidationPipe(idSchema))
    membershipId: string,
    @Body(new ZodValidationPipe(setGroupRoleSchema)) input: SetGroupRoleInput,
  ): Promise<GroupView> {
    return this.groups.setGroupRole(caller, membershipId, input.groupRole);
  }
}
