import { describe, it, expect } from 'vitest';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  backupDelay,
  backupFailure,
  CommandError,
  expiredBackups,
  removeStaleWork,
} from '../../scripts/backup';
import { applicationVersion } from '../../src/server/config';
import pkg from '../../package.json' with { type: 'json' };

describe('backups', () => {
  it('retries failed backups early and resumes the normal interval on success', () => {
    expect(backupDelay(24, false)).toBe(15 * 60_000);
    expect(backupDelay(24, true)).toBe(86_400_000);
  });
  it('records the running application version in backups', async () => {
    expect(await applicationVersion()).toBe(pkg.version);
  });
  it('retains unrelated files and recent backups', () => {
    const now = Date.now();
    const expired = expiredBackups(
      [
        { name: 'quickslate-2020-01-01T00-00-00-000Z.tar.gz', modified: 0 },
        { name: 'quickslate-2020-01-02T00-00-00-000Z.tar.gz.age', modified: 0 },
        { name: 'notes.tar.gz', modified: 0 },
        { name: 'quickslate-2026-09-22T00-00-00-000Z.tar.gz', modified: now },
      ],
      now,
      14,
    );
    expect(expired).toEqual([
      'quickslate-2020-01-01T00-00-00-000Z.tar.gz',
      'quickslate-2020-01-02T00-00-00-000Z.tar.gz.age',
    ]);
  });
  it('logs the failed step with an exit or error code and no message', () => {
    expect(backupFailure('pg_dump', new CommandError('pg_dump', 1))).toEqual({
      event: 'backup_failed',
      step: 'pg_dump',
      code: 1,
    });
    const full = Object.assign(new Error('no space left on /secret/path'), { code: 'ENOSPC' });
    expect(backupFailure('tar', full)).toEqual({
      event: 'backup_failed',
      step: 'tar',
      code: 'ENOSPC',
    });
    expect(JSON.stringify(backupFailure('lock', new TypeError('password=x')))).not.toContain(
      'password',
    );
  });
  it('removes working folders left by interrupted runs and nothing else', async () => {
    const root = await mkdtemp(join(tmpdir(), 'quickslate-stale-'));
    try {
      await mkdir(join(root, '.working-abc'));
      await writeFile(join(root, '.working-abc', 'database.dump'), 'dump');
      await mkdir(join(root, '.restore-def'));
      await writeFile(join(root, 'quickslate-2026-01-01T00-00-00-000Z.tar.gz'), 'archive');
      const archive = 'quickslate-2026-01-01T00-00-00-000Z.tar.gz';
      for (const name of [
        archive + '.partial',
        archive + '.age.sha256.partial',
        'status.json.partial',
        'notes.partial',
      ])
        await writeFile(join(root, name), 'incomplete');
      await removeStaleWork([root, join(root, 'missing')]);
      expect(await readdir(root)).toEqual(['notes.partial', archive]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
