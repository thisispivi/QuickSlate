import { URL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../../../', import.meta.url);
const content = (await readFile(new URL('.env.example', root), 'utf8'))
  .replace(/^POSTGRES_PASSWORD=.*$/m, `POSTGRES_PASSWORD=${randomBytes(32).toString('hex')}`)
  .replace(/^SETUP_TOKEN=.*$/m, `SETUP_TOKEN=${randomBytes(24).toString('hex')}`);
try {
  await writeFile(new URL('.env', root), content, { flag: 'wx', mode: 0o600 });
  console.log(
    'Created .env with random credentials. Read SETUP_TOKEN in that file for first-run registration. Start with docker compose up -d --build from the repository root.',
  );
} catch (error) {
  if (error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')
    console.log('.env already exists; it was left unchanged.');
  else throw error;
}
