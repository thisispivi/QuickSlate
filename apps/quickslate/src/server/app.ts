import Fastify, { LogController } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import pg from 'pg';
import { ZodError } from 'zod';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Config } from './config.js';
import { applicationVersion } from './config.js';
import { backupStatusSchema, jsonBodyLimit } from '../shared/contracts.js';
import type { BackupStatus } from '../shared/contracts.js';
import type { Database } from './db.js';
import { authRoutes } from './auth-routes.js';
import { noteRoutes } from './note-routes.js';
import { organisationRoutes } from './organisation-routes.js';
import { tagRoutes } from './tag-routes.js';
import { attachmentRoutes } from './attachment-routes.js';
import { transferRoutes } from './transfer-routes.js';
import { HttpError } from './http-error.js';
import { reportError } from './observability.js';

/** Whether PostgreSQL refused a value itself (SQLSTATE class 22), such as a NUL or a year 0. */
const isDataException = (error: unknown) =>
  error instanceof pg.DatabaseError &&
  (error.code?.startsWith('22') === true || error.code?.startsWith('54') === true);

/**
 * Builds the Fastify application. Logging is off when `NODE_ENV` is `test` unless `logStream`
 * is given, which then receives every JSON log line.
 */
export async function buildApp(
  config: Config,
  db: Database,
  serveStatic = true,
  logStream?: { write: (line: string) => void },
) {
  const app = Fastify({
    logger:
      config.NODE_ENV !== 'test' || logStream
        ? {
            level: 'info',
            redact: ['req.headers.cookie', 'req.headers.authorization', 'req.body'],
            ...(logStream && { stream: logStream }),
          }
        : false,
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: jsonBodyLimit,
    trustProxy: config.TRUST_PROXY
      ? config.TRUST_PROXY.split(',').map((value) => value.trim())
      : false,
  });
  await mkdir(config.UPLOAD_DIR, { recursive: true });
  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'blob:', 'data:', 'https:'],
        connectSrc: [
          "'self'",
          ...(config.VITE_BUGSINK_DSN ? [new URL(config.VITE_BUGSINK_DSN).origin] : []),
        ],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: config.APP_URL.startsWith('https:') ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  });
  await app.register(rateLimit, {
    max: 600,
    timeWindow: '1 minute',
    allowList: (request) => {
      const path = request.routeOptions.url ?? request.url;
      return !path.startsWith('/api/') || ['/api/health', '/api/auth/status'].includes(path);
    },
  });
  if (!config.TRUST_PROXY) {
    let warned = false;
    app.addHook('onRequest', (request, _reply, done) => {
      if (!warned && request.headers['x-forwarded-for']) {
        warned = true;
        app.log.warn({ event: 'untrusted_proxy', peer: request.socket.remoteAddress });
      }
      done();
    });
  }
  await app.register(multipart, {
    limits: { files: 1, fileSize: config.MAX_UPLOAD_MB * 1024 * 1024 },
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError || isDataException(error))
      return reply.code(400).send({ error: 'validation' });
    if (error instanceof HttpError)
      return reply.code(error.statusCode).send({ error: error.code, tag: error.tag });
    const status =
      typeof error === 'object' &&
      error !== null &&
      'statusCode' in error &&
      typeof error.statusCode === 'number'
        ? error.statusCode
        : 500;
    if (status >= 500)
      app.log.error({
        event: 'request_failed',
        requestId: request.id,
        errorType: error instanceof Error ? error.name : 'unknown',
      });
    if (status >= 500) reportError('request_failed', error, { requestId: request.id });
    return reply
      .code(status)
      .send({ error: status === 413 ? 'fileTooLarge' : status === 429 ? 'rateLimit' : 'server' });
  });
  await authRoutes(app, db, config);
  const version = await applicationVersion();
  const digest = (value: string) => createHash('sha256').update(value).digest();
  const healthToken = config.HEALTH_CHECK_TOKEN ? digest(config.HEALTH_CHECK_TOKEN) : null;
  let database = { up: false, checkedAt: 0 };
  app.get('/api/health', async (request, reply) => {
    if (Date.now() - database.checkedAt > 5000) {
      const up = await db.query('SELECT 1').then(
        () => true,
        () => false,
      );
      database = { up, checkedAt: Date.now() };
    }
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    const detailed =
      healthToken !== null &&
      scheme === 'Bearer' &&
      token !== undefined &&
      timingSafeEqual(digest(token), healthToken);
    const status = database.up ? 'ok' : 'unavailable';
    reply.code(database.up ? 200 : 503);
    return detailed
      ? { status, version, checks: { database: database.up ? 'up' : 'down' } }
      : { status };
  });
  noteRoutes(app, db, config);
  organisationRoutes(app, db);
  tagRoutes(app, db);
  attachmentRoutes(app, db, config);
  transferRoutes(app, db, config);
  app.get('/api/backup-status', async (): Promise<BackupStatus> => {
    const last = await readFile(join(config.BACKUP_DIR, 'status.json'), 'utf8')
      .then((text) => backupStatusSchema.shape.last.parse(JSON.parse(text)))
      .catch(() => null);
    return {
      last,
      retentionDays: config.BACKUP_RETENTION_DAYS,
      intervalHours: config.BACKUP_INTERVAL_HOURS,
    };
  });
  if (serveStatic) {
    await app.register(fastifyStatic, {
      root: resolve('dist/client'),
      preCompressed: true,
      cacheControl: false,
      setHeaders(reply, path) {
        const hashed = /[/\\]assets[/\\][^/\\]+-[\w-]{8}\.\w+(?:\.(?:br|gz))?$/.test(path);
        reply.header('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/') || request.url.startsWith('/assets/'))
        return reply.code(404).send({ error: 'notFound' });
      return reply.sendFile('index.html');
    });
  }
  return app;
}
