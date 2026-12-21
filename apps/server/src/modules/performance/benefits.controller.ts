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
} from '@nestjs/common';
import {
  type CreateBenefitInput,
  createBenefitSchema,
  idSchema,
  type InitiativeBenefits,
  type RecordBenefitActualInput,
  recordBenefitActualSchema,
  STRATEGY_EDITOR_ROLES,
  type UpdateBenefitInput,
  updateBenefitSchema,
  type VerifyBenefitActualInput,
  verifyBenefitActualSchema,
} from '@sims/contracts';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { BenefitsService } from './benefits.service.js';

const id = new ZodValidationPipe(idSchema);

/** Benefits per initiative: define, re-forecast, record and verify (ADR-044). */
@Controller()
export class BenefitsController {
  constructor(private readonly benefits: BenefitsService) {}

  @Get('initiatives/:id/benefits')
  sheet(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) initiativeId: string,
  ): Promise<InitiativeBenefits> {
    return this.benefits.sheet(caller, initiativeId);
  }

  @Post('initiatives/:id/benefits')
  create(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) initiativeId: string,
    @Body(new ZodValidationPipe(createBenefitSchema)) input: CreateBenefitInput,
  ): Promise<InitiativeBenefits> {
    return this.benefits.create(caller, initiativeId, input);
  }

  @Patch('benefits/:id')
  update(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) benefitId: string,
    @Body(new ZodValidationPipe(updateBenefitSchema)) input: UpdateBenefitInput,
  ): Promise<InitiativeBenefits> {
    return this.benefits.update(caller, benefitId, input);
  }

  @Delete('benefits/:id')
  remove(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) benefitId: string,
  ): Promise<InitiativeBenefits> {
    return this.benefits.remove(caller, benefitId);
  }

  @Put('benefits/:id/actuals')
  record(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) benefitId: string,
    @Body(new ZodValidationPipe(recordBenefitActualSchema))
    input: RecordBenefitActualInput,
  ): Promise<InitiativeBenefits> {
    return this.benefits.record(caller, benefitId, input);
  }

  @Post('benefits/:id/actuals/verify')
  @HttpCode(HttpStatus.OK)
  @Roles(...STRATEGY_EDITOR_ROLES)
  verify(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) benefitId: string,
    @Body(new ZodValidationPipe(verifyBenefitActualSchema))
    input: VerifyBenefitActualInput,
  ): Promise<InitiativeBenefits> {
    return this.benefits.verify(caller, benefitId, input);
  }
}
