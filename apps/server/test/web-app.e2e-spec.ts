import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { ENV } from '../src/config/config.module.js';
import { loadEnv } from '../src/config/env.js';
import { createTestApp } from './setup/create-app.js';

/** One address for the web app and the API, as deployed (WEB_DIST_DIR). */
describe('serving the web app', () => {
  let app: NestExpressApplication;
  let dir: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'sims-web-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(
      join(dir, 'index.html'),
      '<!doctype html><title>SIMS</title>',
    );
    writeFileSync(join(dir, 'assets', 'index-abc123.js'), 'console.log(1);');
    writeFileSync(join(dir, 'favicon.svg'), '<svg/>');
    app = await createTestApp({
      overrides: [
        { provide: ENV, useValue: { ...loadEnv(), WEB_DIST_DIR: dir } },
      ],
    });
  });

  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('opens any page address on the web app, revalidated on every load', async () => {
    for (const path of ['/', '/strategy', '/initiatives/INI-001']) {
      const response = await request(app.getHttpServer()).get(path);
      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.text).toContain('<title>SIMS</title>');
      expect(response.headers['cache-control']).toBe('no-cache');
    }
  });

  it('caches hashed assets for a year, but not other files', async () => {
    const asset = await request(app.getHttpServer()).get(
      '/assets/index-abc123.js',
    );
    expect(asset.status).toBe(200);
    expect(asset.headers['cache-control']).toBe(
      'public, max-age=31536000, immutable',
    );
    const icon = await request(app.getHttpServer()).get('/favicon.svg');
    expect(icon.headers['cache-control']).toBe('no-cache');
  });

  it('answers a missing file with 404, not the web app', async () => {
    const response = await request(app.getHttpServer()).get(
      '/assets/gone-123.js',
    );
    expect(response.status).toBe(404);
  });

  it('leaves the API and health check alone', async () => {
    const missing = await request(app.getHttpServer()).get('/api/v1/nope');
    expect(missing.status).toBe(404);
    expect(missing.headers['content-type']).toContain(
      'application/problem+json',
    );
    await request(app.getHttpServer()).get('/health').expect(200);
  });
});
