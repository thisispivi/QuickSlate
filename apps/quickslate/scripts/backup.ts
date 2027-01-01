import { spawn } from 'node:child_process';
import { backupStatus } from '../src/server/backup-status.js';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { applicationVersion, readConfig } from '../src/server/config.js';
import type { Config } from '../src/server/config.js';
import { createPool, locks } from '../src/server/db.js';
import { flushErrors, initObservability, reportError } from '../src/server/observability.js';

export class CommandError extends Error {
  constructor(
    readonly program: string,
    readonly exitCode: number | null,
  ) {
    super(`${program} failed with exit code ${exitCode}`);
  }
}

export async function command(program: string, args: string[], environment = process.env) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(program, args, { env: environment, stdio: ['ignore', 'ignore', 'pipe'] });
    child.stderr.resume();
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new CommandError(program, code))));
  });
}

/** The structured log line for a failed backup: the step and an exit or error code, never error text. */
export function backupFailure(step: string, error: unknown) {
  const code =
    error instanceof CommandError
      ? error.exitCode
      : error instanceof Error && 'code' in error && typeof error.code === 'string'
        ? error.code
        : error instanceof Error
          ? error.name
          : 'unknown';
  return { event: 'backup_failed', step, code };
}

/** Removes partial backup files and working folders that an interrupted backup or restore left behind. */
export async function removeStaleWork(directories: string[]) {
  for (const directory of directories) {
    const names = await readdir(directory).catch(() => []);
    for (const name of names) {
      if (
        name === 'status.json.partial' ||
        /^quickslate-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.tar\.gz(?:\.age)?(?:\.sha256)?\.partial$/.test(
          name,
        )
      )
        await rm(join(directory, name), { force: true });
    }
    for (const name of names.filter((entry) => /^\.(working|restore)-/.test(entry)))
      await rm(join(directory, name), { recursive: true, force: true });
  }
}

export async function checksum(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export function expiredBackups(
  entries: { name: string; modified: number }[],
  now: number,
  retentionDays: number,
) {
  return entries
    .filter(
      (entry) =>
        /^quickslate-[\dT-]+Z\.tar\.gz(\.age)?$/.test(entry.name) &&
        entry.modified < now - retentionDays * 86_400_000,
    )
    .map((entry) => entry.name);
}

export function databaseEnvironment(url: string) {
  const parsed = new URL(url);
  return {
    ...process.env,
    PGHOST: parsed.hostname,
    PGPORT: parsed.port || '5432',
    PGUSER: decodeURIComponent(parsed.username),
    PGPASSWORD: decodeURIComponent(parsed.password),
    PGDATABASE: parsed.pathname.slice(1),
  };
}

/**
 * Publishes a complete checksummed snapshot before removing expired archives. With
 * `BACKUP_AGE_RECIPIENT` set, the archive is encrypted to that age recipient as `.tar.gz.age`
 * and the checksum covers the encrypted file. The snapshot is staged in `BACKUP_WORK_DIR`, with
 * partial archives published by rename in `BACKUP_DIR`. The backup lock is held for the database
 * dump and the uploads copy only. `progress.step` names the step running when it throws.
 */
export async function backup(config: Config, progress = { step: 'prepare' }) {
  await mkdir(config.BACKUP_DIR, { recursive: true });
  await mkdir(config.BACKUP_WORK_DIR, { recursive: true });
  const db = createPool(config.DATABASE_URL);
  progress.step = 'connect';
  const client = await db.connect().catch(async (error: unknown) => {
    await db.end();
    throw error;
  });
  progress.step = 'staging';
  const temporary = await mkdtemp(join(config.BACKUP_WORK_DIR, '.working-')).catch(
    async (error: unknown) => {
      client.release();
      await db.end();
      throw error;
    },
  );
  const started = new Date();
  const recipient = config.BACKUP_AGE_RECIPIENT;
  const basename = `quickslate-${started.toISOString().replace(/[:.]/g, '-')}.tar.gz${recipient ? '.age' : ''}`;
  const archive = join(config.BACKUP_DIR, basename);
  const bundle = recipient ? join(temporary, 'archive.tar.gz') : `${archive}.partial`;
  let unlocked = false;
  try {
    progress.step = 'lock';
    await client.query("SET lock_timeout = '10min'");
    await client.query('SELECT pg_advisory_lock($1)', [locks.backup]);
    let migrations;
    try {
      progress.step = 'pg_dump';
      await command(
        'pg_dump',
        ['--format=custom', '--no-owner', '--no-acl', `--file=${join(temporary, 'database.dump')}`],
        databaseEnvironment(config.DATABASE_URL),
      );
      progress.step = 'copy_uploads';
      await cp(config.UPLOAD_DIR, join(temporary, 'uploads'), { recursive: true });
      progress.step = 'migrations';
      migrations = await client.query<{ name: string }>(
        'SELECT name FROM migrations ORDER BY name',
      );
    } finally {
      unlocked = await client.query('SELECT pg_advisory_unlock($1)', [locks.backup]).then(
        () => true,
        () => false,
      );
    }
    progress.step = 'manifest';
    await writeFile(
      join(temporary, 'manifest.json'),
      JSON.stringify(
        {
          format: 'quickslate-backup',
          version: 1,
          applicationVersion: await applicationVersion(),
          createdAt: started.toISOString(),
          migrations: migrations.rows.map((row) => row.name),
        },
        null,
        2,
      ),
    );
    progress.step = 'tar';
    await command('tar', [
      '-czf',
      bundle,
      '-C',
      temporary,
      'database.dump',
      'uploads',
      'manifest.json',
    ]);
    progress.step = 'encrypt';
    if (recipient) await command('age', ['-r', recipient, '-o', `${archive}.partial`, bundle]);
    progress.step = 'publish';
    const digest = await checksum(`${archive}.partial`);
    await writeFile(`${archive}.sha256.partial`, `${digest}  ${basename}\n`);
    await rename(`${archive}.partial`, archive);
    await rename(`${archive}.sha256.partial`, `${archive}.sha256`);
    const completedAt = new Date().toISOString();
    const nextAt = new Date(Date.now() + config.BACKUP_INTERVAL_HOURS * 3_600_000).toISOString();
    await writeFile(
      join(config.BACKUP_DIR, 'status.json.partial'),
      JSON.stringify({ completedAt, nextAt, archive: basename, checksum: digest }),
    );
    await rename(
      join(config.BACKUP_DIR, 'status.json.partial'),
      join(config.BACKUP_DIR, 'status.json'),
    );
    progress.step = 'retention';
    const entries = await Promise.all(
      (await readdir(config.BACKUP_DIR)).map(async (name) => ({
        name,
        modified: (await stat(join(config.BACKUP_DIR, name))).mtimeMs,
      })),
    );
    for (const name of expiredBackups(entries, Date.now(), config.BACKUP_RETENTION_DAYS)) {
      await rm(join(config.BACKUP_DIR, name));
      await rm(join(config.BACKUP_DIR, `${name}.sha256`), { force: true });
    }
    console.log(JSON.stringify({ event: 'backup_completed', archive: basename }));
    return archive;
  } finally {
    client.release(!unlocked);
    await Promise.all([
      db.end(),
      rm(temporary, { recursive: true, force: true }),
      rm(`${archive}.partial`, { force: true }),
      rm(`${archive}.sha256.partial`, { force: true }),
      rm(join(config.BACKUP_DIR, 'status.json.partial'), { force: true }),
    ]);
  }
}

export function backupDelay(intervalHours: number, succeeded: boolean) {
  return succeeded ? intervalHours * 3_600_000 : 15 * 60_000;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  const config = readConfig();
  if (process.argv.includes('--health')) process.exit((await backupStatus(config)).overdue ? 1 : 0);
  initObservability(config.BUGSINK_DSN_BACKUP, config.NODE_ENV, await applicationVersion());
  const run = async () => {
    const progress = { step: 'prepare' };
    try {
      await backup(config, progress);
      return true;
    } catch (error) {
      const failure = backupFailure(progress.step, error);
      console.error(JSON.stringify(failure));
      reportError(failure.event, error, { step: failure.step, code: String(failure.code) });
      await flushErrors();
      return false;
    }
  };
  if (process.argv.includes('--schedule')) {
    let stopped = false;
    let timer: NodeJS.Timeout | undefined;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
    await removeStaleWork([config.BACKUP_DIR, config.BACKUP_WORK_DIR]);
    const schedule = async () => {
      const succeeded = await run();
      if (!stopped)
        timer = setTimeout(
          () => void schedule(),
          backupDelay(config.BACKUP_INTERVAL_HOURS, succeeded),
        );
    };
    if (!stopped) await schedule();
  } else if (!(await run())) process.exitCode = 1;
}
