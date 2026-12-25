import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { StrictRateLimit } from '../../common/http/rate-limit.js';
import { AllowWhenReadOnly } from '../licensing/read-only.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import type { AuthContext } from './auth-context.js';
import { clientMeta } from './client-meta.js';
import { CurrentAuth, Public } from './decorators.js';
import { PasswordResetService } from './password-reset.service.js';
import {
  type ChangePasswordInput,
  changePasswordSchema,
  type PasswordResetCompleteInput,
  passwordResetCompleteSchema,
  type PasswordResetPreview,
  type PasswordResetRequestInput,
  passwordResetRequestSchema,
  type PasswordResetTokenInput,
  passwordResetTokenSchema,
} from '@sims/contracts';

/**
 * "Forgot password": request a link, check it, set a new password.
 * Also changing the password while signed in.
 */
/** Works while the install is read-only: the way back in stays open (ADR-068). */
@AllowWhenReadOnly()
@Controller('auth')
export class PasswordResetController {
  constructor(private readonly resets: PasswordResetService) {}

  /** Always 204, so the form cannot reveal who has an account. */
  @Public()
  @StrictRateLimit()
  @Post('password-reset/request')
  @HttpCode(HttpStatus.NO_CONTENT)
  request(
    @Body(new ZodValidationPipe(passwordResetRequestSchema))
    input: PasswordResetRequestInput,
    @Req() req: Request,
  ): Promise<void> {
    return this.resets.request(input, clientMeta(req));
  }

  @Public()
  @StrictRateLimit()
  @Post('password-reset/check')
  @HttpCode(HttpStatus.OK)
  check(
    @Body(new ZodValidationPipe(passwordResetTokenSchema))
    input: PasswordResetTokenInput,
  ): Promise<PasswordResetPreview> {
    return this.resets.check(input.token);
  }

  @Public()
  @StrictRateLimit()
  @Post('password-reset/complete')
  @HttpCode(HttpStatus.NO_CONTENT)
  complete(
    @Body(new ZodValidationPipe(passwordResetCompleteSchema))
    input: PasswordResetCompleteInput,
  ): Promise<void> {
    return this.resets.complete(input);
  }

  /** Signed in: the current password, then the new one. */
  @StrictRateLimit()
  @Post('change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  change(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(changePasswordSchema))
    input: ChangePasswordInput,
  ): Promise<void> {
    return this.resets.change(caller, input);
  }
}
