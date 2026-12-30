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
  const pool = new pg.Pool({
    connectionString,
    max: 12,
    lock_timeout: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on('error', (error) => {
    const code =
      'code' in error && typeof error.code === 'string' && /^[A-Z0-9_]{2,32}$/.test(error.code)
        ? error.code
        : 'unknown';
    console.error(JSON.stringify({ event: 'database_connection_lost', code }));
  });
  return pool;
}

export type Database = ReturnType<typeof createPool>;

/** Executes an atomic mutation protected against concurrent backup snapshots. */
export async function transaction<T>(
  db: Database,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withBackupLock(db, (run) => run(operation));
}

export async function withBackupLock<T>(
  db: Database,
  operation: (run: <R>(work: (client: PoolClient) => Promise<R>) => Promise<R>) => Promise<T>,
): Promise<T> {
  const client = await db.connect();
  let broken = false;
  async function run<R>(work: (client: PoolClient) => Promise<R>) {
    await client.query('BEGIN');
    try {
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {
        broken = true;
      });
      throw error;
    }
  }
  try {
    await client.query('SELECT pg_advisory_lock_shared($1)', [locks.backup]);
    return await operation(run);
  } finally {
    await client.query('SELECT pg_advisory_unlock_shared($1)', [locks.backup]).catch(() => {
      broken = true;
    });
    client.release(broken);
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
