import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

/** Paths that belong to the API, never to the web app. */
const isApiPath = (path: string) =>
  path === '/api' ||
  path.startsWith('/api/') ||
  path === '/health' ||
  path.startsWith('/health/');

/** A request for a file (has an extension), which must 404 if missing. */
const looksLikeFile = (path: string) => /\.[a-z0-9]+$/i.test(path);

/**
 * Serves the built web app from the API's own address, so the browser sees
 * one origin and the refresh cookie (SameSite=Strict) is always sent.
 *
 * - Hashed files under /assets are cached for a year; everything else is
 *   revalidated, so a deploy shows up on the next page load.
 * - Any other page address (e.g. /strategy) returns index.html and the web
 *   app's router takes over.
 */
export function serveWebApp(app: NestExpressApplication, dir: string): void {
  const root = resolve(dir);
  const index = join(root, 'index.html');
  if (!existsSync(index)) {
    throw new Error(
      `WEB_DIST_DIR has no index.html: ${root}. Build the web app first.`,
    );
  }
  const hashed = `${sep}assets${sep}`;
  app.useStaticAssets(root, {
    index: false,
    setHeaders: (res, path) =>
      res.setHeader(
        'Cache-Control',
        path.includes(hashed)
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      ),
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      (req.method !== 'GET' && req.method !== 'HEAD') ||
      isApiPath(req.path) ||
      looksLikeFile(req.path)
    ) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  });
}
