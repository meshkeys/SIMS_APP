import { Controller, Get, Query } from '@nestjs/common';
import {
  type DeliveryOversight,
  OVERSIGHT_ROLES,
  type Oversight,
  type OversightQuery,
  oversightQuerySchema,
} from '@sims/contracts';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { DeliveryOversightService } from './delivery-oversight.service.js';
import { OversightService } from './oversight.service.js';

/** What is missing, overdue or off track (ADR-042). */
@Controller('oversight')
export class OversightController {
  constructor(
    private readonly oversight: OversightService,
    private readonly delivery: DeliveryOversightService,
  ) {}

  /** Projects and meetings needing follow-up, by department (slice 48b). */
  @Get('delivery')
  @Roles(...OVERSIGHT_ROLES)
  getDelivery(@CurrentAuth() viewer: AuthContext): Promise<DeliveryOversight> {
    return this.delivery.get(viewer);
  }

  @Get()
  @Roles(...OVERSIGHT_ROLES)
  get(
    @CurrentAuth() viewer: AuthContext,
    @Query(new ZodValidationPipe(oversightQuerySchema)) query: OversightQuery,
  ): Promise<Oversight> {
    return this.oversight.get(viewer, query);
  }
}
