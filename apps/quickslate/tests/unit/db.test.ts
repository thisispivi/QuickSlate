import { describe, expect, it, vi } from 'vitest';
import { transaction, withBackupLock } from '../../src/server/db';
import type { Database } from '../../src/server/db';

function pool(failing: string) {
  const client = {
    query: vi.fn((sql: string) =>
      sql.includes(failing) ? Promise.reject(new Error('connection lost')) : Promise.resolve({}),
    ),
    release: vi.fn(),
  };
  return { client, db: { connect: () => Promise.resolve(client) } as unknown as Database };
}

describe('database helpers', () => {
  it('destroys the client and keeps the original error when ROLLBACK fails', async () => {
    const { client, db } = pool('ROLLBACK');
    await expect(transaction(db, () => Promise.reject(new Error('original')))).rejects.toThrow(
      'original',
    );
    expect(client.release).toHaveBeenCalledWith(true);
  });

  it('returns a healthy client to the pool after a rollback', async () => {
    const { client, db } = pool('never');
    await expect(transaction(db, () => Promise.reject(new Error('original')))).rejects.toThrow(
      'original',
    );
    expect(client.release).toHaveBeenCalledWith(false);
  });

  it('destroys the lock client when the shared unlock fails', async () => {
    const { client, db } = pool('unlock');
    await expect(withBackupLock(db, () => Promise.resolve('done'))).resolves.toBe('done');
    expect(client.release).toHaveBeenCalledWith(true);
  });
});
