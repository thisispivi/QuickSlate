import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  copyFile,
  rename,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { readConfig } from '../src/server/config.js';
import type { Config } from '../src/server/config.js';
import { createPool, locks } from '../src/server/db.js';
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

export function restoreList(list: string) {
  const entries = list.split('\n');
  const data = entries.filter((entry) => /^\d+; \d+ \d+ TABLE DATA public sessions /.test(entry));
  if (data.length !== 1) throw new Error('Unexpected session table in backup');
  return entries.filter((entry) => entry !== data[0]).join('\n');
}

export async function restoreUploads(source: string, destination: string) {
  await mkdir(destination, { recursive: true });
  let repaired = 0;
  for (const name of await readdir(source)) {
    const archived = join(source, name);
    const target = join(destination, name);
    const existing = await lstat(target).catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
      throw error;
    });
    if (existing) {
      if (!existing.isFile()) throw new Error('Unexpected upload destination');
      if ((await checksum(target)) === (await checksum(archived))) continue;
      repaired++;
    }
    const temporary = join(destination, randomUUID());
    try {
      await copyFile(archived, temporary);
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  return repaired;
}

/**
 * Restores a checksummed backup. An encrypted `.tar.gz.age` archive needs the matching age
 * identity file; the checksum is verified before decryption.
 */
export async function restore(
  config: Config,
  source: string,
  confirmed: boolean,
  identity?: string,
) {
  if (!confirmed)
    throw new Error('Restore requires --confirm-restore. Stop the app and backup scheduler first.');
  const encrypted = source.endsWith('.age');
  if (encrypted && !identity)
    throw new Error('This backup is encrypted. Pass --identity <age identity file>.');
  const expected = (await readFile(`${source}.sha256`, 'utf8')).split(/\s+/)[0];
  if (!expected || expected !== (await checksum(source)))
    throw new Error('Backup checksum does not match');
  await mkdir(config.BACKUP_WORK_DIR, { recursive: true });
  const temporary = await mkdtemp(join(config.BACKUP_WORK_DIR, '.restore-'));
  try {
    const archive = encrypted ? join(temporary, 'archive.tar.gz') : source;
    if (encrypted && identity)
      await command('age', ['-d', '-i', identity, '-o', archive, source]).catch(() => {
        throw new Error('The backup could not be decrypted with this identity.');
      });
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
          (name) =>
            !/^(database\.dump|manifest\.json|uploads\/?|uploads\/[0-9a-f-]{36})$/.test(name),
        )
    )
      throw new Error('Unexpected archive entries');
    const db = createPool(config.DATABASE_URL);
    const client = await db.connect();
    try {
      await client.query('SELECT pg_advisory_lock($1)', [locks.backup]);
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
      const dump = join(temporary, 'database.dump');
      const list = join(temporary, 'restore.list');
      await command('pg_restore', ['--list', '--file', list, dump]);
      await writeFile(list, restoreList(await readFile(list, 'utf8')));
      const repaired = await restoreUploads(join(temporary, 'uploads'), config.UPLOAD_DIR);
      await command(
        'pg_restore',
        [
          '--clean',
          '--if-exists',
          '--no-owner',
          '--no-acl',
          '--single-transaction',
          '--use-list',
          list,
          '--dbname',
          new URL(config.DATABASE_URL).pathname.slice(1),
          dump,
        ],
        databaseEnvironment(config.DATABASE_URL),
      );
      console.log(
        JSON.stringify({ event: 'restore_completed', archive: basename(source), repaired }),
      );
      await copyFile(
        join(temporary, 'manifest.json'),
        join(config.BACKUP_DIR, 'last-restore.json'),
      );
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [locks.backup]);
      client.release();
      await db.end();
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const archive = process.argv.find((argument) => /\.tar\.gz(\.age)?$/.test(argument));
  if (!archive)
    throw new Error(
      'Usage: restore <archive.tar.gz | archive.tar.gz.age> --confirm-restore [--identity <file>]',
    );
  const flag = process.argv.indexOf('--identity');
  const identity = flag > 0 ? process.argv[flag + 1] : undefined;
  await restore(
    readConfig(),
    resolve(archive),
    process.argv.includes('--confirm-restore'),
    identity && resolve(identity),
  );
}
