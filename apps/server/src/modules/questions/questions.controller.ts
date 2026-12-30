import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  idSchema,
  type InitiativeConversation,
  type QuestionLog,
  type QuestionLogQuery,
  questionLogQuerySchema,
  type ReplyToThreadInput,
  replyToThreadSchema,
  type StartThreadInput,
  startThreadSchema,
  type ThreadList,
  type ThreadListQuery,
  threadListQuerySchema,
  type ThreadView,
} from '@sims/contracts';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { type AuthContext, CurrentAuth } from '../auth/index.js';
import { AllowInGroupView } from '../licensing/read-only.js';
import { QuestionsService } from './questions.service.js';

/**
 * Board oversight (slice 56b, ADR-070): comments, questions and
 * interventions. Taking part is allowed in a group view: it changes nothing
 * on the company's strategy or work.
 */
@Controller()
export class QuestionsController {
  constructor(private readonly questions: QuestionsService) {}

  @Get('threads')
  list(
    @CurrentAuth() caller: AuthContext,
    @Query(new ZodValidationPipe(threadListQuerySchema)) query: ThreadListQuery,
  ): Promise<ThreadList> {
    return this.questions.list(caller, query.subjectType, query.subjectId);
  }

  /** An initiative's updates and threads in one stream (ADR-082). */
  @Get('initiatives/:id/conversation')
  conversation(
    @CurrentAuth() caller: AuthContext,
    @Param('id', new ZodValidationPipe(idSchema)) initiativeId: string,
  ): Promise<InitiativeConversation> {
    return this.questions.conversation(caller, initiativeId);
  }

  @Post('threads')
  @AllowInGroupView()
  @HttpCode(HttpStatus.CREATED)
  start(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(startThreadSchema)) input: StartThreadInput,
  ): Promise<ThreadView> {
    return this.questions.start(caller, input);
  }

  @Post('threads/:id/replies')
  @AllowInGroupView()
  @HttpCode(HttpStatus.OK)
  reply(
    @CurrentAuth() caller: AuthContext,
    @Param('id', new ZodValidationPipe(idSchema)) threadId: string,
    @Body(new ZodValidationPipe(replyToThreadSchema)) input: ReplyToThreadInput,
  ): Promise<ThreadView> {
    return this.questions.reply(caller, threadId, input);
  }

  @Post('threads/:id/close')
  @AllowInGroupView()
  @HttpCode(HttpStatus.OK)
  close(
    @CurrentAuth() caller: AuthContext,
    @Param('id', new ZodValidationPipe(idSchema)) threadId: string,
  ): Promise<ThreadView> {
    return this.questions.close(caller, threadId);
  }

  @Get('questions')
  log(
    @CurrentAuth() caller: AuthContext,
    @Query(new ZodValidationPipe(questionLogQuerySchema))
    query: QuestionLogQuery,
  ): Promise<QuestionLog> {
    return this.questions.log(caller, query);
  }
}
