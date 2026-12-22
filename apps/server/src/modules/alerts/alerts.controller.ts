import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
} from '@nestjs/common';
import {
  type AlertCount,
  type AlertEmails,
  alertEmailsSchema,
  type AlertList,
  type MarkAlertsReadInput,
  markAlertsReadSchema,
} from '@sims/contracts';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth } from '../auth/index.js';
import { AlertsService } from './alerts.service.js';

/** Each person's own alerts and email choice (slice 49b). */
@Controller()
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get('alerts')
  list(@CurrentAuth() caller: AuthContext): Promise<AlertList> {
    return this.alerts.list(caller);
  }

  @Get('alerts/count')
  count(@CurrentAuth() caller: AuthContext): Promise<AlertCount> {
    return this.alerts.count(caller);
  }

  @Post('alerts/read')
  @HttpCode(HttpStatus.OK)
  markRead(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(markAlertsReadSchema))
    input: MarkAlertsReadInput,
  ): Promise<AlertCount> {
    return this.alerts.markRead(caller, input);
  }

  @Put('me/alert-emails')
  setEmails(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(alertEmailsSchema)) input: AlertEmails,
  ): Promise<AlertEmails> {
    return this.alerts.setEmails(caller, input);
  }
}
