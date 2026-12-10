import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { Database } from './db.js';
import type { Config } from './config.js';
import { transaction } from './db.js';
import { HttpError } from './rows.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
    sessionHash: string;
  }
}

const credentials = z.object({
  username: z.string().trim().min(1).max(100),
  password: z.string().min(12).max(200),
});
const passwordOptions = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function authRoutes(app: FastifyInstance, db: Database, config: Config) {
  app.decorateRequest('userId', '');
  app.decorateRequest('sessionHash', '');
  const dummyHash = await hash(randomBytes(32), passwordOptions);
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: config.APP_URL.startsWith('https:'),
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  };
  const rateLimit = { max: 10, timeWindow: '15 minutes' };

  async function createSession(userId: string, request: FastifyRequest, reply: FastifyReply) {
    const token = randomBytes(32).toString('base64url');
    await db.query(
      "INSERT INTO sessions(id, user_id, expires_at, agent) VALUES($1,$2,now() + interval '30 days',$3)",
      [tokenHash(token), userId, (request.headers['user-agent'] ?? '').slice(0, 250)],
    );
    await db.query('DELETE FROM sessions WHERE expires_at < now()');
    reply.setCookie('quickslate_session', token, cookieOptions);
    return { ok: true };
  }

  app.addHook('onRequest', async (request, reply) => {
    const path = request.routeOptions.url ?? request.url.split('?')[0] ?? '';
    if (!path.startsWith('/api/')) return;
    reply.header('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      if (request.headers.origin !== config.APP_URL || request.headers['x-quickslate'] !== '1')
        throw new HttpError(403, 'origin');
    }
    if (['/api/health', '/api/auth/status', '/api/auth/setup', '/api/auth/login'].includes(path))
      return;
    const token = request.cookies.quickslate_session;
    if (!token) throw new HttpError(401, 'unauthorised');
    const session = await db.query<{ user_id: string }>(
      'SELECT user_id FROM sessions WHERE id=$1 AND expires_at > now()',
      [tokenHash(token)],
    );
    const user = session.rows[0];
    if (!user) throw new HttpError(401, 'unauthorised');
    request.userId = user.user_id;
    request.sessionHash = tokenHash(token);
  });

  app.get('/api/auth/status', async () => {
    const result = await db.query('SELECT id FROM users LIMIT 1');
    return { setupRequired: result.rowCount === 0 };
  });

  app.post('/api/auth/setup', { config: { rateLimit } }, async (request, reply) => {
    const input = credentials.extend({ token: z.string() }).parse(request.body);
    const supplied = Buffer.from(tokenHash(input.token));
    const expected = Buffer.from(tokenHash(config.SETUP_TOKEN));
    if (!timingSafeEqual(supplied, expected)) throw new HttpError(403, 'setupToken');
    const passwordHash = await hash(input.password, passwordOptions);
    const userId = await transaction(db, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(73415557)');
      const existing = await client.query('SELECT id FROM users LIMIT 1');
      if (existing.rowCount) throw new HttpError(409, 'setupClosed');
      const id = randomUUID();
      await client.query('INSERT INTO users(id,username,password_hash) VALUES($1,$2,$3)', [
        id,
        input.username,
        passwordHash,
      ]);
      await client.query("INSERT INTO notes(id,user_id,kind) VALUES($1,$2,'scratchpad')", [
        randomUUID(),
        id,
      ]);
      return id;
    });
    return createSession(userId, request, reply);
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
      app.log.warn({ event: 'authentication_failed' });
      throw new HttpError(401, 'credentials');
    }
    return createSession(user.id, request, reply);
  });

  app.post('/api/auth/logout', async (request, reply) => {
    await db.query('DELETE FROM sessions WHERE id=$1', [request.sessionHash]);
    reply.clearCookie('quickslate_session', { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/sessions', async (request) => {
    const result = await db.query<{
      current: boolean;
      createdAt: string;
      expiresAt: string;
      agent: string;
    }>(
      'SELECT id=$2 AS current, created_at AS "createdAt", expires_at AS "expiresAt", agent FROM sessions WHERE user_id=$1 AND expires_at > now() ORDER BY created_at DESC',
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

  app.post('/api/auth/password', { config: { rateLimit } }, async (request) => {
    const input = z
      .object({ current: z.string().max(200), password: credentials.shape.password })
      .parse(request.body);
    const result = await db.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id=$1',
      [request.userId],
    );
    if (!(await verify(result.rows[0]?.password_hash ?? dummyHash, input.current)))
      throw new HttpError(400, 'credentials');
    const passwordHash = await hash(input.password, passwordOptions);
    await transaction(db, async (client) => {
      await client.query('UPDATE users SET password_hash=$2 WHERE id=$1', [
        request.userId,
        passwordHash,
      ]);
      await client.query('DELETE FROM sessions WHERE user_id=$1 AND id<>$2', [
        request.userId,
        request.sessionHash,
      ]);
    });
    return { ok: true };
  });
}
