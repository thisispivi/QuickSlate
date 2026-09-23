import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const secret = randomBytes(32).toString('hex');
const token = randomBytes(24).toString('hex');
const content = `QUICKSLATE_PORT=15555\nAPP_URL=http://localhost:15555\nPOSTGRES_PASSWORD=${secret}\nSETUP_TOKEN=${token}\nUPLOAD_PATH=./data/uploads\nPOSTGRES_PATH=./data/postgres\nBACKUP_PATH=./backups\nMAX_UPLOAD_MB=25\nBACKUP_INTERVAL_HOURS=24\nBACKUP_RETENTION_DAYS=14\nTRUST_PROXY=\nBUGSINK_DSN=\n`;
try {
  await writeFile('.env', content, { flag: 'wx', mode: 0o600 });
  console.log(
    'Created .env with random credentials. Read SETUP_TOKEN in that file for first-run registration. Start with docker compose up -d --build.',
  );
} catch (error) {
  if (error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')
    console.log('.env already exists; it was left unchanged.');
  else throw error;
}
