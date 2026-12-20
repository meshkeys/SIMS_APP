import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { OBJECTIVE_AUTHOR_ROLES } from '../../domain/roles/roles.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { ElementsService } from './elements.service.js';
import {
  type ElementDetail,
  idSchema,
  type UpdateElementInput,
  updateElementSchema,
} from '@sims/contracts';

const elementId = new ZodValidationPipe(idSchema);

@Controller('elements')
export class ElementsController {
  constructor(private readonly elements: ElementsService) {}

  /** The selected element: KPIs with progress to target, contributing initiatives, sub-items. */
  @Get(':id')
  detail(
    @CurrentAuth() caller: AuthContext,
    @Param('id', elementId) id: string,
  ): Promise<ElementDetail> {
    return this.elements.detail(caller, id);
  }

  /** Edit, reassign, renumber, reorder or move under another parent. */
  @Roles(...OBJECTIVE_AUTHOR_ROLES)
  @Patch(':id')
  update(
    @CurrentAuth() caller: AuthContext,
    @Param('id', elementId) id: string,
    @Body(new ZodValidationPipe(updateElementSchema)) input: UpdateElementInput,
  ): Promise<ElementDetail> {
    return this.elements.update(caller, id, input);
  }

  @Roles(...OBJECTIVE_AUTHOR_ROLES)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() caller: AuthContext,
    @Param('id', elementId) id: string,
  ): Promise<void> {
    return this.elements.remove(caller, id);
  }
}
