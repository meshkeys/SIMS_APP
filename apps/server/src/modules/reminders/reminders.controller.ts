import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  type EmailPreferences,
  emailPreferencesSchema,
  type ReminderRunResult,
  type ReminderSettings,
  type RunRemindersInput,
  runRemindersSchema,
  STRATEGY_EDITOR_ROLES,
  type UpdateReminderSettingsInput,
  updateReminderSettingsSchema,
} from '@sims/contracts';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { RemindersService } from './reminders.service.js';

/** Reminder emails: the organisation's settings, send now, my own choice (ADR-043). */
@Controller()
export class RemindersController {
  constructor(private readonly reminders: RemindersService) {}

  @Get('reminders/settings')
  @Roles(...STRATEGY_EDITOR_ROLES)
  settings(): Promise<ReminderSettings> {
    return this.reminders.settings();
  }

  @Patch('reminders/settings')
  @Roles(...STRATEGY_EDITOR_ROLES)
  update(
    @Body(new ZodValidationPipe(updateReminderSettingsSchema))
    input: UpdateReminderSettingsInput,
  ): Promise<ReminderSettings> {
    return this.reminders.updateSettings(input);
  }

  @Post('reminders/run')
  @HttpCode(HttpStatus.OK)
  @Roles(...STRATEGY_EDITOR_ROLES)
  run(
    @Body(new ZodValidationPipe(runRemindersSchema)) input: RunRemindersInput,
  ): Promise<ReminderRunResult> {
    return this.reminders.runNow(input);
  }

  @Put('me/email-preferences')
  preferences(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(emailPreferencesSchema))
    input: EmailPreferences,
  ): Promise<EmailPreferences> {
    return this.reminders.setPreferences(caller, input);
  }
}
