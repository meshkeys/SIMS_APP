import { Controller, Get, Query } from '@nestjs/common';
import {
  OVERSIGHT_ROLES,
  type Oversight,
  type OversightQuery,
  oversightQuerySchema,
} from '@sims/contracts';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { OversightService } from './oversight.service.js';

/** What is missing, overdue or off track (ADR-042). */
@Controller('oversight')
export class OversightController {
  constructor(private readonly oversight: OversightService) {}

  @Get()
  @Roles(...OVERSIGHT_ROLES)
  get(
    @CurrentAuth() viewer: AuthContext,
    @Query(new ZodValidationPipe(oversightQuerySchema)) query: OversightQuery,
  ): Promise<Oversight> {
    return this.oversight.get(viewer, query);
  }
}
