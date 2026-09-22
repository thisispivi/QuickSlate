import { existsSync } from 'node:fs';
import { readConfig } from './config.js';
import { createPool, migrate } from './db.js';
import { buildApp } from './app.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const config = readConfig();
const db = createPool(config.DATABASE_URL);
await migrate(db);
const app = await buildApp(config, db, config.NODE_ENV === 'production');
app.log.info({ event: 'migrations_applied' });
await app.listen({ port: config.PORT, host: '0.0.0.0' });
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  await app.close();
  await db.end();
}
process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});
