import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import {
  type CloseRealignmentReviewInput,
  closeRealignmentReviewSchema,
  type DecideRealignmentInput,
  decideRealignmentSchema,
  idSchema,
  type OpenRealignmentReviewInput,
  openRealignmentReviewSchema,
  REALIGNMENT_DECIDER_ROLES,
  REALIGNMENT_READER_ROLES,
  type RealignmentReview,
  type RealignmentReviewList,
} from '@sims/contracts';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { RealignmentService } from './realignment.service.js';

const id = new ZodValidationPipe(idSchema);

/** Quarterly realignment reviews (slice 51f, ADR-061). */
@Controller('realignment-reviews')
export class RealignmentController {
  constructor(private readonly reviews: RealignmentService) {}

  @Get()
  @Roles(...REALIGNMENT_READER_ROLES)
  list(@CurrentAuth() caller: AuthContext): Promise<RealignmentReviewList> {
    return this.reviews.list(caller);
  }

  @Post()
  @Roles(...REALIGNMENT_DECIDER_ROLES)
  @HttpCode(HttpStatus.CREATED)
  open(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(openRealignmentReviewSchema))
    body: OpenRealignmentReviewInput,
  ): Promise<RealignmentReview> {
    return this.reviews.open(caller, body);
  }

  @Get(':id')
  @Roles(...REALIGNMENT_READER_ROLES)
  get(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) reviewId: string,
  ): Promise<RealignmentReview> {
    return this.reviews.get(caller, reviewId);
  }

  @Put(':id/initiatives/:initiativeId')
  @Roles(...REALIGNMENT_DECIDER_ROLES)
  decide(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) reviewId: string,
    @Param('initiativeId', id) initiativeId: string,
    @Body(new ZodValidationPipe(decideRealignmentSchema))
    body: DecideRealignmentInput,
  ): Promise<RealignmentReview> {
    return this.reviews.decide(caller, reviewId, initiativeId, body);
  }

  @Post(':id/continue-rest')
  @Roles(...REALIGNMENT_DECIDER_ROLES)
  @HttpCode(HttpStatus.OK)
  continueRest(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) reviewId: string,
  ): Promise<RealignmentReview> {
    return this.reviews.continueRest(caller, reviewId);
  }

  @Post(':id/close')
  @Roles(...REALIGNMENT_DECIDER_ROLES)
  @HttpCode(HttpStatus.OK)
  close(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) reviewId: string,
    @Body(new ZodValidationPipe(closeRealignmentReviewSchema))
    body: CloseRealignmentReviewInput,
  ): Promise<RealignmentReview> {
    return this.reviews.close(caller, reviewId, body);
  }

  @Delete(':id')
  @Roles(...REALIGNMENT_DECIDER_ROLES)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() caller: AuthContext,
    @Param('id', id) reviewId: string,
  ): Promise<void> {
    return this.reviews.remove(caller, reviewId);
  }
}
