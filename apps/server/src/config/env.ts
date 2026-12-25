import { config } from 'dotenv';
import { z } from 'zod';

// Local development keeps one .env at the repo root (shared with
// docker-compose). Workspace scripts run from apps/server, so look there too.
// Real environment variables always win: dotenv never overrides them.
config({ path: ['.env', '../../.env'], quiet: true });

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

/** Optional text where an empty value means "not set". */
const optionalText = z
  .string()
  .optional()
  .transform((value) => (value?.trim() ? value : undefined));

const commaList = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
);

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    /** Runtime connection as the least-privileged app role (RLS applies). */
    DATABASE_URL: postgresUrl,
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),

    /** HMAC key for access tokens. Generate with: openssl rand -base64 48 */
    JWT_ACCESS_SECRET: z
      .string()
      .min(32, 'must be at least 32 characters (use: openssl rand -base64 48)'),
    /** Short-lived on purpose: role changes and deactivations apply within this window. */
    ACCESS_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(3600)
      .default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    /** Send the refresh cookie only over HTTPS. Defaults to true in production. */
    COOKIE_SECURE: z.stringbool().optional(),
    /** Browser origins allowed to call the API with credentials. */
    CORS_ORIGINS: commaList.default(['http://localhost:5173']),
    /** Public address of the web app; used to build links in emails. */
    APP_URL: z.url().default('http://localhost:5173'),

    /** Outgoing mail (SMTP). Locally this is Mailpit; in production any SMTP provider. */
    SMTP_HOST: z.string().min(1).default('localhost'),
    SMTP_PORT: z.coerce.number().int().min(1).max(65_535).default(1025),
    /** true = implicit TLS (port 465). STARTTLS is used automatically when offered. */
    SMTP_SECURE: z.stringbool().default(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    MAIL_FROM: z.string().min(3).default('SIMS <no-reply@sims.local>'),

    /** Reverse proxies in front of the API (load balancer = 1), so client IPs are correct. */
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    /** Requests per minute per client IP, all endpoints. */
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
    /** Requests per minute per client IP on sign-up, sign-in and refresh. */
    RATE_LIMIT_AUTH_PER_MINUTE: z.coerce.number().int().min(1).default(10),

    /** Serve /api/openapi.json and the /api/docs reference. Defaults to off in production. */
    API_DOCS: z.stringbool().optional(),

    /**
     * Where uploaded evidence and generated packs are kept: `local` (a folder,
     * for development, tests and single-server installs) or `s3` (any
     * S3-compatible service: AWS S3, Cloudflare R2, Backblaze B2, Spaces…).
     */
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    /** Folder for the local driver, relative to the server's working directory. */
    STORAGE_LOCAL_DIR: z.string().min(1).default('var/storage'),
    S3_BUCKET: z.string().min(3).optional(),
    S3_REGION: z.string().min(1).default('auto'),
    /** For providers other than AWS, e.g. https://<account>.r2.cloudflarestorage.com */
    S3_ENDPOINT: z.url().optional(),
    /** Omit both to use the provider's default credential chain (e.g. an IAM role). */
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_FORCE_PATH_STYLE: z.stringbool().default(false),
    /** Largest file accepted for upload, in megabytes. */
    UPLOAD_MAX_MB: z.coerce.number().int().min(1).max(200).default(20),

    /** Redis, for the background job queue. */
    REDIS_URL: z
      .url({ protocol: /^rediss?$/ })
      .default('redis://localhost:6379'),
    /**
     * `bullmq`: jobs go through Redis and survive restarts (default).
     * `inline`: jobs run at once in the request (tests, quick local runs).
     */
    JOBS_DRIVER: z.enum(['bullmq', 'inline']).default('bullmq'),
    /** Process jobs in this server. Turn off on API-only instances when a separate worker runs. */
    JOBS_WORKER: z.stringbool().default(true),
    /** Chrome or Chromium for PDF packs; found automatically in the usual places when unset. */
    CHROME_PATH: z.string().min(1).optional(),
    /** Start Chrome without its sandbox, which most containers do not allow. */
    CHROME_NO_SANDBOX: z.stringbool().default(false),

    /**
     * Folder holding the built web app (apps/client/dist). When set, the API
     * serves it too: one address for both, so the sign-in cookie stays
     * same-origin. Unset in development, where Vite serves the web app.
     */
    WEB_DIST_DIR: z.string().min(1).optional(),

    /**
     * The licence (ADR-068), when the server provides it rather than a system
     * administrator in the app: the licence file's text, or the path of the
     * file. Either one takes the place of a licence installed in the app.
     * Left empty (`SIMS_LICENCE=`) counts as not set.
     */
    SIMS_LICENCE: optionalText,
    SIMS_LICENCE_FILE: optionalText,
  })
  .transform((env) => ({
    ...env,
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    API_DOCS: env.API_DOCS ?? env.NODE_ENV !== 'production',
  }))
  .superRefine((env, ctx) => {
    if (env.STORAGE_DRIVER === 's3' && !env.S3_BUCKET) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_BUCKET'],
        message: 'is required when STORAGE_DRIVER is s3',
      });
    }
    if (!env.S3_ACCESS_KEY_ID !== !env.S3_SECRET_ACCESS_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_SECRET_ACCESS_KEY'],
        message:
          'set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither',
      });
    }
    if (env.NODE_ENV === 'production' && !env.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'must be true in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export class InvalidEnvironmentError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid environment configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'InvalidEnvironmentError';
  }
}

/** Parses and validates configuration. Fails fast at boot, never at request time. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new InvalidEnvironmentError(
      result.error.issues.map(
        (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
      ),
    );
  }
  return result.data;
}
