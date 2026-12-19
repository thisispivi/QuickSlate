import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { applicationVersion, readConfig } from '../src/server/config.js';
import type { Config } from '../src/server/config.js';
import { createPool, locks } from '../src/server/db.js';

export async function command(program: string, args: string[], environment = process.env) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(program, args, { env: environment, stdio: ['ignore', 'ignore', 'pipe'] });
    child.stderr.resume();
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${program} failed with exit code ${code}`)),
    );
  });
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
 * and the checksum covers the encrypted file.
 */
export async function backup(config: Config) {
  await mkdir(config.BACKUP_DIR, { recursive: true });
  const temporary = await mkdtemp(join(config.BACKUP_DIR, '.working-'));
  const db = createPool(config.DATABASE_URL);
  const client = await db.connect();
  const started = new Date();
  const recipient = config.BACKUP_AGE_RECIPIENT;
  const basename = `quickslate-${started.toISOString().replace(/[:.]/g, '-')}.tar.gz${recipient ? '.age' : ''}`;
  const archive = join(config.BACKUP_DIR, basename);
  const bundle = recipient ? join(temporary, 'archive.tar.gz') : `${archive}.partial`;
  try {
    await client.query('SELECT pg_advisory_lock($1)', [locks.backup]);
    await command(
      'pg_dump',
      ['--format=custom', '--no-owner', '--no-acl', `--file=${join(temporary, 'database.dump')}`],
      databaseEnvironment(config.DATABASE_URL),
    );
    await cp(config.UPLOAD_DIR, join(temporary, 'uploads'), { recursive: true });
    const migrations = await client.query<{ name: string }>(
      'SELECT name FROM migrations ORDER BY name',
    );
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
    await command('tar', [
      '-czf',
      bundle,
      '-C',
      temporary,
      'database.dump',
      'uploads',
      'manifest.json',
    ]);
    if (recipient) await command('age', ['-r', recipient, '-o', `${archive}.partial`, bundle]);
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
    await client.query('SELECT pg_advisory_unlock($1)', [locks.backup]);
    client.release();
    await db.end();
    await rm(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  const config = readConfig();
  const run = async () => {
    try {
      await backup(config);
    } catch {
      console.error(JSON.stringify({ event: 'backup_failed' }));
      if (!process.argv.includes('--schedule')) process.exitCode = 1;
    }
  };
  await run();
  if (process.argv.includes('--schedule')) {
    const interval = setInterval(() => {
      void run();
    }, config.BACKUP_INTERVAL_HOURS * 3_600_000);
    process.on('SIGTERM', () => clearInterval(interval));
    process.on('SIGINT', () => clearInterval(interval));
  }
}
