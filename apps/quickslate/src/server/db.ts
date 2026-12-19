import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { PoolClient } from 'pg';

/** Fixed advisory lock keys: backups and restores, migrations, and first-run setup. */
export const locks = { backup: 73415555, migrations: 73415556, setup: 73415557 } as const;

/** Seeds for per-key transaction locks taken with `hashtextextended(key, scope)`. */
export const lockScopes = { mutation: 0, note: 1, folders: 2, tags: 3 } as const;

export function createPool(connectionString: string) {
  pg.types.setTypeParser(1184, (value) => new Date(value).toISOString());
  return new pg.Pool({ connectionString, max: 12, connectionTimeoutMillis: 10_000 });
}

export type Database = ReturnType<typeof createPool>;

/** Executes an atomic mutation protected against concurrent backup snapshots. */
export async function transaction<T>(
  db: Database,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await db.connect();
  let broken = false;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock_shared($1)', [locks.backup]);
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {
      broken = true;
    });
    throw error;
  } finally {
    client.release(broken);
  }
}

export async function withBackupLock<T>(db: Database, operation: () => Promise<T>): Promise<T> {
  const lock = await db.connect();
  let broken = false;
  try {
    await lock.query('SELECT pg_advisory_lock_shared($1)', [locks.backup]);
    return await operation();
  } finally {
    await lock.query('SELECT pg_advisory_unlock_shared($1)', [locks.backup]).catch(() => {
      broken = true;
    });
    lock.release(broken);
  }
}

export async function migrate(db: Database) {
  await transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [locks.migrations]);
    await client.query(
      'CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const applied = await client.query<{ name: string }>('SELECT name FROM migrations');
    for (const name of (await readdir(resolve('migrations')))
      .filter((name) => name.endsWith('.sql'))
      .sort()) {
      if (applied.rows.some((row) => row.name === name)) continue;
      await client.query(await readFile(resolve('migrations', name), 'utf8'));
      await client.query('INSERT INTO migrations (name) VALUES ($1)', [name]);
    }
  });
}
