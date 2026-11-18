import { spawn } from 'node:child_process';
import { cp, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { readConfig } from '../src/server/config.js';
import type { Config } from '../src/server/config.js';
import { createPool, BACKUP_LOCK } from '../src/server/db.js';
import { checksum, command, databaseEnvironment } from './backup.js';

const manifestSchema = z.object({
  format: z.literal('quickslate-backup'),
  version: z.literal(1),
  applicationVersion: z.string(),
  createdAt: z.iso.datetime(),
  migrations: z.array(z.string()),
});

export async function assertRegularEntries(directory: string) {
  const uploads = await readdir(join(directory, 'uploads'), { withFileTypes: true });
  if (
    !(await lstat(join(directory, 'database.dump'))).isFile() ||
    !(await lstat(join(directory, 'manifest.json'))).isFile() ||
    !(await lstat(join(directory, 'uploads'))).isDirectory() ||
    uploads.some((entry) => !entry.isFile())
  )
    throw new Error('Unexpected archive entries');
}

export async function restore(config: Config, archive: string, confirmed: boolean) {
  if (!confirmed)
    throw new Error('Restore requires --confirm-restore. Stop the app and backup scheduler first.');
  const expected = (await readFile(`${archive}.sha256`, 'utf8')).split(/\s+/)[0];
  if (!expected || expected !== (await checksum(archive)))
    throw new Error('Backup checksum does not match');
  const listing = await new Promise<string>((resolve, reject) => {
    const child = spawn('tar', ['-tzf', archive]);
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString();
      if (output.length > 10_000_000) child.kill();
    });
    child.stderr.resume();
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve(output) : reject(new Error('Invalid archive')),
    );
  });
  if (
    listing
      .trim()
      .split('\n')
      .some(
        (name) => !/^(database\.dump|manifest\.json|uploads\/?|uploads\/[0-9a-f-]{36})$/.test(name),
      )
  )
    throw new Error('Unexpected archive entries');
  const temporary = await mkdtemp(join(config.BACKUP_DIR, '.restore-'));
  const db = createPool(config.DATABASE_URL);
  const client = await db.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [BACKUP_LOCK]);
    await command('tar', [
      '-xzf',
      archive,
      '-C',
      temporary,
      '--no-same-owner',
      '--no-same-permissions',
    ]);
    await assertRegularEntries(temporary);
    manifestSchema.parse(
      JSON.parse(await readFile(join(temporary, 'manifest.json'), 'utf8')) as unknown,
    );
    await mkdir(config.UPLOAD_DIR, { recursive: true });
    await cp(join(temporary, 'uploads'), config.UPLOAD_DIR, {
      recursive: true,
      force: false,
      errorOnExist: false,
    });
    await command(
      'pg_restore',
      [
        '--clean',
        '--if-exists',
        '--no-owner',
        '--no-acl',
        '--single-transaction',
        '--dbname',
        new URL(config.DATABASE_URL).pathname.slice(1),
        join(temporary, 'database.dump'),
      ],
      databaseEnvironment(config.DATABASE_URL),
    );
    console.log(JSON.stringify({ event: 'restore_completed', archive: basename(archive) }));
    await rename(join(temporary, 'manifest.json'), join(config.BACKUP_DIR, 'last-restore.json'));
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [BACKUP_LOCK]);
    client.release();
    await db.end();
    await rm(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const archive = process.argv.find((argument) => argument.endsWith('.tar.gz'));
  if (!archive) throw new Error('Usage: restore <archive.tar.gz> --confirm-restore');
  await restore(readConfig(), resolve(archive), process.argv.includes('--confirm-restore'));
}
