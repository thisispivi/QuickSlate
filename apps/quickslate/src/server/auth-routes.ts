import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { Database } from './db.js';
import type { Config } from './config.js';
import { locks, transaction } from './db.js';
import { checkNewPassword } from './password-policy.js';
import { HttpError } from './http-error.js';
import { pruneMutations } from './note-service.js';
import { limits } from '../shared/contracts.js';
import type { DeviceSession } from '../shared/contracts.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
    sessionHash: string;
  }
}

const credentials = z.object({
  username: z.string().trim().min(1).max(limits.username),
  password: z.string().min(12).max(200),
});
const passwordOptions = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function authRoutes(app: FastifyInstance, db: Database, config: Config) {
  app.decorateRequest('userId', '');
  app.decorateRequest('sessionHash', '');
  const dummyHash = await hash(randomBytes(32), passwordOptions);
  const secure = config.APP_URL.startsWith('https:');
  const sessionCookie = secure ? '__Host-quickslate_session' : 'quickslate_session';
  const clearOptions = { httpOnly: true, sameSite: 'strict' as const, secure, path: '/' };
  const cookieOptions = { ...clearOptions, maxAge: 60 * 60 * 24 * 30 };
  const rateLimit = {
    max: 10,
    timeWindow: '15 minutes',
    onExceeded: (request: FastifyRequest) =>
      request.log.warn({
        event: 'auth_rate_limited',
        ip: request.ip,
        route: request.routeOptions.url,
      }),
  };

  async function createSession(
    userId: string,
    expectedHash: string,
    request: FastifyRequest,
    reply: FastifyReply,
    replacement?: string,
  ) {
    const token = randomBytes(32).toString('base64url');
    await transaction(db, async (client) => {
      const current = await client.query(
        'SELECT id FROM users WHERE id=$1 AND password_hash=$2 FOR UPDATE',
        [userId, expectedHash],
      );
      if (!current.rowCount) throw new HttpError(401, 'credentials');
      if (replacement) {
        await client.query('UPDATE users SET password_hash=$2 WHERE id=$1', [userId, replacement]);
        await client.query('DELETE FROM sessions WHERE user_id=$1', [userId]);
      }
      await client.query(
        "INSERT INTO sessions(id, user_id, expires_at, agent) VALUES($1,$2,now() + interval '30 days',$3)",
        [tokenHash(token), userId, (request.headers['user-agent'] ?? '').slice(0, 250)],
      );
      await client.query(
        "DELETE FROM sessions WHERE expires_at < now() OR last_seen_at < now() - interval '7 days'",
      );
      await pruneMutations(client);
    });
    reply.setCookie(sessionCookie, token, cookieOptions);
    return { ok: true };
  }

  app.addHook('preParsing', async (request, reply, payload) => {
    const path = request.routeOptions.url ?? request.url.split('?')[0] ?? '';
    if (!path.startsWith('/api/')) {
      if (!['GET', 'HEAD'].includes(request.method)) throw new HttpError(404, 'notFound');
      return payload;
    }
    reply.header('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      if (request.headers.origin !== config.APP_URL || request.headers['x-quickslate'] !== '1')
        throw new HttpError(403, 'origin');
    }
    if (['/api/health', '/api/auth/status', '/api/auth/setup', '/api/auth/login'].includes(path))
      return payload;
    const token = request.cookies[sessionCookie];
    if (!token) throw new HttpError(401, 'unauthorised');
    const session = await db.query<{ user_id: string; stale: boolean }>(
      `SELECT user_id, last_seen_at < now() - interval '1 hour' AS stale FROM sessions
       WHERE id=$1 AND expires_at > now() AND last_seen_at > now() - interval '7 days'`,
      [tokenHash(token)],
    );
    const user = session.rows[0];
    if (!user) throw new HttpError(401, 'unauthorised');
    if (user.stale)
      await db.query('UPDATE sessions SET last_seen_at=now() WHERE id=$1', [tokenHash(token)]);
    request.userId = user.user_id;
    request.sessionHash = tokenHash(token);
    return payload;
  });

  app.get('/api/auth/status', async () => {
    const result = await db.query('SELECT id FROM users LIMIT 1');
    return { setupRequired: result.rowCount === 0 };
  });

  app.post('/api/auth/setup', { config: { rateLimit } }, async (request, reply) => {
    const input = credentials.extend({ token: z.string() }).parse(request.body);
    const supplied = Buffer.from(tokenHash(input.token));
    const expected = Buffer.from(tokenHash(config.SETUP_TOKEN));
    if (!timingSafeEqual(supplied, expected)) {
      request.log.warn({ event: 'setup_token_rejected', ip: request.ip });
      throw new HttpError(403, 'setupToken');
    }
    checkNewPassword(input.password);
    const passwordHash = await hash(input.password, passwordOptions);
    const userId = await transaction(db, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [locks.setup]);
      const existing = await client.query('SELECT id FROM users LIMIT 1');
      if (existing.rowCount) throw new HttpError(409, 'setupClosed');
      const id = randomUUID();
      await client.query('INSERT INTO users(id,username,password_hash) VALUES($1,$2,$3)', [
        id,
        input.username,
        passwordHash,
      ]);
      return id;
    });
    return createSession(userId, passwordHash, request, reply);
  });

  app.post('/api/auth/login', { config: { rateLimit } }, async (request, reply) => {
    const input = credentials.parse(request.body);
    const result = await db.query<{ id: string; password_hash: string }>(
      'SELECT id,password_hash FROM users WHERE username=$1',
      [input.username],
    );
    const user = result.rows[0];
    const valid = await verify(user?.password_hash ?? dummyHash, input.password);
    if (!user || !valid) {
      request.log.warn({ event: 'authentication_failed', ip: request.ip });
      throw new HttpError(401, 'credentials');
    }
    return createSession(user.id, user.password_hash, request, reply);
  });

  app.post('/api/auth/logout', async (request, reply) => {
    await db.query('DELETE FROM sessions WHERE id=$1', [request.sessionHash]);
    reply.clearCookie(sessionCookie, clearOptions);
    return { ok: true };
  });

  app.get('/api/auth/sessions', async (request) => {
    const result = await db.query<DeviceSession>(
      `SELECT id=$2 AS current, created_at AS "createdAt", last_seen_at AS "lastSeenAt", expires_at AS "expiresAt", agent FROM sessions WHERE user_id=$1 AND expires_at > now() AND last_seen_at > now() - interval '7 days' ORDER BY created_at DESC`,
      [request.userId, request.sessionHash],
    );
    return result.rows;
  });

  app.post('/api/auth/revoke-others', async (request) => {
    await db.query('DELETE FROM sessions WHERE user_id=$1 AND id<>$2', [
      request.userId,
      request.sessionHash,
    ]);
    return { ok: true };
  });

  app.post('/api/auth/password', { config: { rateLimit } }, async (request, reply) => {
    const input = z
      .object({ current: z.string().max(200), password: credentials.shape.password })
      .parse(request.body);
    const result = await db.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id=$1',
      [request.userId],
    );
    const current = result.rows[0]?.password_hash;
    if (!current || !(await verify(current, input.current))) {
      request.log.warn({ event: 'password_change_failed', ip: request.ip });
      throw new HttpError(400, 'credentials');
    }
    checkNewPassword(input.password);
    const passwordHash = await hash(input.password, passwordOptions);
    return createSession(request.userId, current, request, reply, passwordHash);
  });
}
