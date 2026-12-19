import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const content = (await readFile('.env.example', 'utf8'))
  .replace(/^POSTGRES_PASSWORD=.*$/m, `POSTGRES_PASSWORD=${randomBytes(32).toString('hex')}`)
  .replace(/^SETUP_TOKEN=.*$/m, `SETUP_TOKEN=${randomBytes(24).toString('hex')}`);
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
