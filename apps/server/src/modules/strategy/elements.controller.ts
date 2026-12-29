import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Put,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import {
  OBJECTIVE_AUTHOR_ROLES,
  STRATEGY_EDITOR_ROLES,
} from '../../domain/roles/roles.js';
import { type AuthContext, CurrentAuth, Roles } from '../auth/index.js';
import { ElementsService } from './elements.service.js';
import { GroupObjectivesService } from './group-objectives.service.js';
import {
  type ElementDetail,
  type GroupObjectives,
  idSchema,
  type LinkGroupObjectiveInput,
  linkGroupObjectiveSchema,
  type UpdateElementInput,
  updateElementSchema,
} from '@sims/contracts';

const elementId = new ZodValidationPipe(idSchema);

@Controller('elements')
export class ElementsController {
  constructor(
    private readonly elements: ElementsService,
    private readonly group: GroupObjectivesService,
  ) {}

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

  /** Link to the group objective it contributes to, or unlink (slice 56c). */
  @Roles(...STRATEGY_EDITOR_ROLES)
  @Put(':id/group-objective')
  async linkGroupObjective(
    @CurrentAuth() caller: AuthContext,
    @Param('id', elementId) id: string,
    @Body(new ZodValidationPipe(linkGroupObjectiveSchema))
    input: LinkGroupObjectiveInput,
  ): Promise<ElementDetail> {
    await this.group.link(id, input);
    return this.elements.detail(caller, id);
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

/** The parent company's plan, to link this company's objectives to (slice 56c). */
@Controller('group/objectives')
export class GroupObjectivesController {
  constructor(private readonly group: GroupObjectivesService) {}

  @Roles(...STRATEGY_EDITOR_ROLES)
  @Get()
  options(): Promise<GroupObjectives> {
    return this.group.options();
  }
}
