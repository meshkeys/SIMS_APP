import { Global, Module } from '@nestjs/common';
import { LICENCE_PUBLIC_KEYS } from '../../domain/licensing/public-keys.js';
import { LicenceController } from './licence.controller.js';
import { LICENCE_KEYS, LicenceService } from './licence.service.js';
import { ReadOnlyGuard } from './read-only.js';

/** The install's licence (ADR-068). Global: sign-up, invitations and people check its limits. */
@Global()
@Module({
  controllers: [LicenceController],
  providers: [
    LicenceService,
    ReadOnlyGuard,
    { provide: LICENCE_KEYS, useValue: LICENCE_PUBLIC_KEYS },
  ],
  exports: [LicenceService, ReadOnlyGuard],
})
export class LicensingModule {}
