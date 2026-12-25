import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Response } from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { FEED_DOWNLOAD } from '../../src/modules/indicators/indicator-feeds.service.js';
import { LICENCE_KEYS } from '../../src/modules/licensing/licence.service.js';
import { ContractCheckInterceptor } from './contract-check.js';
import { TEST_LICENCE_KEYS } from './test-licence.js';

/** The real application, configured exactly as in production (plus contract checks). */
export async function createTestApp(
  options: {
    controllers?: Type[];
    /** Replace providers, e.g. the mailer with a fake. */
    overrides?: { provide: unknown; useValue: unknown }[];
  } = {},
): Promise<NestExpressApplication> {
  let builder = Test.createTestingModule({
    imports: [AppModule],
    controllers: options.controllers ?? [],
  });
  // Tests never reach the publishers' sites: a feed is offline unless a test answers for it.
  const overrides = [...(options.overrides ?? [])];
  if (!overrides.some((o) => o.provide === FEED_DOWNLOAD)) {
    overrides.push({
      provide: FEED_DOWNLOAD,
      useValue: () => Promise.reject(new Error('No internet in tests')),
    });
  }
  // Licences signed by this run's test key are the ones accepted.
  if (!overrides.some((o) => o.provide === LICENCE_KEYS)) {
    overrides.push({ provide: LICENCE_KEYS, useValue: TEST_LICENCE_KEYS });
  }
  for (const { provide, useValue } of overrides) {
    builder = builder.overrideProvider(provide).useValue(useValue);
  }
  const moduleRef = await builder.compile();
  const app = configureApp(
    moduleRef.createNestApplication<NestExpressApplication>(),
  );
  // Every response is checked against @sims/contracts (contract-check.ts).
  app.useGlobalInterceptors(new ContractCheckInterceptor(options.controllers));
  await app.init();
  return app;
}

/** "name=value" for a cookie set by a response, ready for a Cookie header. */
export function cookieFrom(
  response: Response,
  name: string,
): string | undefined {
  const raw = response.headers['set-cookie'] as unknown as string[] | undefined;
  return raw
    ?.map((cookie) => cookie.split(';')[0])
    .find(
      (pair) => pair.startsWith(`${name}=`) && pair.length > name.length + 1,
    );
}

/** The full Set-Cookie line for a cookie, to inspect its attributes. */
export function setCookieLine(
  response: Response,
  name: string,
): string | undefined {
  const raw = response.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((cookie) => cookie.startsWith(`${name}=`));
}
