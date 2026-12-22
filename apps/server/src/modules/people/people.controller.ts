import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import {
  type Department,
  type Invitee,
  type InviteeQuery,
  inviteeQuerySchema,
  type MemberPage,
  type MemberQuery,
  memberQuerySchema,
  type MyWork,
  type DesignationInput,
  designationSchema,
} from '@sims/contracts';
import { type AuthContext, CurrentAuth } from '../auth/index.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { PeopleService } from './people.service.js';

/** The people directory and departments (for pickers and filters). */
@Controller()
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get('members')
  members(
    @Query(new ZodValidationPipe(memberQuerySchema)) query: MemberQuery,
  ): Promise<MemberPage> {
    return this.people.members(query);
  }

  @Get('members/invited')
  invitees(
    @Query(new ZodValidationPipe(inviteeQuerySchema)) query: InviteeQuery,
  ): Promise<Invitee[]> {
    return this.people.invitees(query);
  }

  @Get('me/work')
  myWork(@CurrentAuth() caller: AuthContext): Promise<MyWork> {
    return this.people.myWork(caller);
  }

  @Put('me/designation')
  designation(
    @CurrentAuth() caller: AuthContext,
    @Body(new ZodValidationPipe(designationSchema)) input: DesignationInput,
  ): Promise<DesignationInput> {
    return this.people.setDesignation(caller, input);
  }

  @Get('departments')
  departments(): Promise<Department[]> {
    return this.people.departments();
  }
}
