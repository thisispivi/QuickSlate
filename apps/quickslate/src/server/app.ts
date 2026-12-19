import Fastify, { LogController } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import { backupStatusSchema } from '../shared/contracts.js';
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

export async function buildApp(config: Config, db: Database, serveStatic = true) {
  const app = Fastify({
    logger:
      config.NODE_ENV !== 'test'
        ? { level: 'info', redact: ['req.headers.cookie', 'req.headers.authorization', 'req.body'] }
        : false,
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 4_000_000,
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
        connectSrc: ["'self'"],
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
    if (error instanceof ZodError) return reply.code(400).send({ error: 'validation' });
    if (error instanceof HttpError) return reply.code(error.statusCode).send({ error: error.code });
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
    if (status >= 500) reportError('request_failed', error, request.id);
    return reply
      .code(status)
      .send({ error: status === 413 ? 'fileTooLarge' : status === 429 ? 'rateLimit' : 'server' });
  });
  await authRoutes(app, db, config);
  app.get('/api/health', async () => {
    await db.query('SELECT 1');
    return { status: 'ok' };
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
    await app.register(fastifyStatic, { root: resolve('dist/client'), maxAge: '1h' });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) return reply.code(404).send({ error: 'notFound' });
      reply.header('Cache-Control', 'no-cache');
      return reply.sendFile('index.html');
    });
  }
  return app;
}
