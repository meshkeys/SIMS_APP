import { Body, Controller, Get, Put } from '@nestjs/common';
import {
  type InstallLicenceInput,
  installLicenceSchema,
  LICENCE_ADMIN_ROLES,
  type LicenceDetail,
  type LicenceStatus,
} from '@sims/contracts';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { LicenceService } from './licence.service.js';
import { AllowWhenReadOnly } from './read-only.js';

@Controller('licence')
export class LicenceController {
  constructor(private readonly licence: LicenceService) {}

  @Get('status')
  status(): Promise<LicenceStatus> {
    return this.licence.status();
  }

  @Get()
  @Roles(...LICENCE_ADMIN_ROLES)
  detail(): Promise<LicenceDetail> {
    return this.licence.detail();
  }

  @Put()
  @Roles(...LICENCE_ADMIN_ROLES)
  @AllowWhenReadOnly()
  install(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(installLicenceSchema))
    input: InstallLicenceInput,
  ): Promise<LicenceDetail> {
    return this.licence.install(caller, input.text);
  }
}
