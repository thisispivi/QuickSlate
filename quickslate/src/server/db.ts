import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { PoolClient } from 'pg';

export const BACKUP_LOCK = 73415555;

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
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock_shared($1)', [BACKUP_LOCK]);
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function withBackupLock<T>(db: Database, operation: () => Promise<T>): Promise<T> {
  const lock = await db.connect();
  try {
    await lock.query('SELECT pg_advisory_lock_shared($1)', [BACKUP_LOCK]);
    return await operation();
  } finally {
    await lock.query('SELECT pg_advisory_unlock_shared($1)', [BACKUP_LOCK]);
    lock.release();
  }
}

export async function migrate(db: Database) {
  await transaction(db, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(73415556)');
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
