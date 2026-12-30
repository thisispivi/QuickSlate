import { pruneMutations } from './note-service.js';
import { existsSync } from 'node:fs';
import { applicationVersion, readConfig } from './config.js';
import { createPool, migrate } from './db.js';
import { buildApp } from './app.js';
import { flushErrors, initObservability, reportError } from './observability.js';

const environmentFile = '../../.env';
if (existsSync(environmentFile)) process.loadEnvFile(environmentFile);
const config = readConfig();
initObservability(config.BUGSINK_DSN, config.NODE_ENV, await applicationVersion());
const db = createPool(config.DATABASE_URL);
let app: Awaited<ReturnType<typeof buildApp>>;
try {
  await migrate(db);
  app = await buildApp(config, db, config.NODE_ENV === 'production');
  app.log.info({ event: 'migrations_applied' });
  await app.listen({ port: config.PORT, host: '0.0.0.0' });
} catch (error) {
  reportError('startup_failed', error);
  await flushErrors();
  await db.end();
  throw error;
}
process.on('uncaughtException', (error) => {
  console.error(error);
  reportError('process_crashed', error);
  void flushErrors().finally(() => process.exit(1));
});
const cleanup = setInterval(
  () => {
    void pruneMutations(db).catch(() => app.log.error({ event: 'mutation_cleanup_failed' }));
  },
  24 * 60 * 60 * 1000,
);
cleanup.unref();
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearInterval(cleanup);
  await app.close();
  await db.end();
  await flushErrors();
}
process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});
