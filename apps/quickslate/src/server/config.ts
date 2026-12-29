import { z } from 'zod';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const maxBackupHours = 596;
const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url(),
  APP_URL: z.url(),
  SETUP_TOKEN: z.string().min(24),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  UPLOAD_DIR: z.string().default('./data/uploads'),
  BACKUP_DIR: z.string().default('./backups'),
  BACKUP_WORK_DIR: z.string().default('./data/backup-work'),
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(500).default(25),
  BACKUP_INTERVAL_HOURS: z.coerce.number().int().min(1).max(maxBackupHours).default(24),
  BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).default(14),
  TRUST_PROXY: z.string().trim().default(''),
  BUGSINK_DSN: z.union([z.literal(''), z.url()]).default(''),
  BUGSINK_DSN_BACKUP: z.union([z.literal(''), z.url()]).default(''),
  VITE_BUGSINK_DSN: z.union([z.literal(''), z.url()]).default(''),
  BACKUP_AGE_RECIPIENT: z
    .union([
      z.literal(''),
      z
        .string()
        .max(4096)
        .regex(/^age1(?:pq1)?[02-9ac-hj-np-z]{58,}$/),
    ])
    .default(''),
  HEALTH_CHECK_TOKEN: z.union([z.literal(''), z.string().min(16)]).default(''),
});

/** Reads the application version from package.json in the working directory. */
export async function applicationVersion() {
  const pkg = z
    .object({ version: z.string() })
    .parse(JSON.parse(await readFile(resolve('package.json'), 'utf8')) as unknown);
  return pkg.version;
}

export type Config = ReturnType<typeof readConfig>;

export function readConfig(environment = process.env) {
  const parsed = environmentSchema.safeParse(environment);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) =>
      issue.path[0] === 'BACKUP_INTERVAL_HOURS'
        ? `BACKUP_INTERVAL_HOURS (1–${maxBackupHours} whole hours)`
        : issue.path.join('.'),
    );
    throw new Error(`Invalid configuration: ${fields.join(', ')}`);
  }
  const config = parsed.data;
  const url = new URL(config.APP_URL);
  if (url.pathname !== '/' || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('APP_URL must be an HTTP(S) origin without a path');
  }
  if (
    config.NODE_ENV === 'production' &&
    url.protocol !== 'https:' &&
    !['localhost', '127.0.0.1'].includes(url.hostname)
  ) {
    throw new Error('Production APP_URL requires HTTPS except on localhost');
  }
  if (config.NODE_ENV === 'production' && url.protocol === 'https:' && !config.TRUST_PROXY) {
    throw new Error(
      'TRUST_PROXY is required when APP_URL uses HTTPS: set it to the address of the reverse proxy, as described in docs/SECURITY.md',
    );
  }
  return {
    ...config,
    APP_URL: url.origin,
    UPLOAD_DIR: resolve(config.UPLOAD_DIR),
    BACKUP_DIR: resolve(config.BACKUP_DIR),
    BACKUP_WORK_DIR: resolve(config.BACKUP_WORK_DIR),
  };
}
