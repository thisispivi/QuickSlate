import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { backupStatusSchema } from '../shared/contracts.js';
import type { Config } from './config.js';

export async function backupStatus(config: Config) {
  const last = await readFile(join(config.BACKUP_DIR, 'status.json'), 'utf8')
    .then((text) => backupStatusSchema.shape.last.parse(JSON.parse(text)))
    .catch(() => null);
  const intervalHours = config.BACKUP_INTERVAL_HOURS;
  return {
    last,
    intervalHours,
    retentionDays: config.BACKUP_RETENTION_DAYS,
    overdue: !last || Date.now() - Date.parse(last.completedAt) > 2 * intervalHours * 3_600_000,
  };
}
