import { describe, it, expect } from 'vitest';
import { expiredBackups } from '../../scripts/backup';
import { applicationVersion } from '../../src/server/config';
import pkg from '../../package.json' with { type: 'json' };

describe('backups', () => {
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
});
