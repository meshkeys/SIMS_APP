import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { LicenceService } from './licence.service.js';

export const ALLOW_WHEN_READ_ONLY_KEY = 'licence:allowWhenReadOnly';

/**
 * Lets a change through while the install is read-only (ADR-068): signing in
 * and out, passwords, and installing a licence, so the way out stays open.
 */
export const AllowWhenReadOnly = () =>
  SetMetadata(ALLOW_WHEN_READ_ONLY_KEY, true);

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Global guard for look-but-do-not-change:
 * - someone seeing a subsidiary through a group role at its parent (ADR-069);
 * - everyone, once the trial or the licence's grace period is over (ADR-068).
 */
@Injectable()
export class ReadOnlyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly licence: LicenceService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (READS.has(request.method)) return true;
    const allowed = this.reflector.getAllAndOverride<boolean | undefined>(
      ALLOW_WHEN_READ_ONLY_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (allowed) return true;
    if (request.auth?.groupView) {
      throw new ForbiddenException({
        code: 'GROUP_VIEW_ONLY',
        message:
          'You are seeing this company from its group, so you can look but not change anything here. Switch back to your own company to work.',
      });
    }
    await this.licence.assertWritable();
    return true;
  }
}
