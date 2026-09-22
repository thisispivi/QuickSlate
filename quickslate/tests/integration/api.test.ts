import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../src/server/db';
import { createPool, migrate } from '../../src/server/db';
import { buildApp } from '../../src/server/app';
import { readConfig } from '../../src/server/config';
import { blankNote } from '../../src/shared/contracts';

const origin = 'http://localhost:15555';
let app: FastifyInstance;
let db: Database;
let cookie = '';
let uploads = '';
const headers = () => ({ origin, 'x-quickslate': '1', cookie });
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('real PostgreSQL API', () => {
  beforeAll(async () => {
    if (!databaseUrl || !new URL(databaseUrl).pathname.endsWith('_test'))
      throw new Error('TEST_DATABASE_URL must point to a database ending in _test');
    db = createPool(databaseUrl);
    await db.query('DROP SCHEMA public CASCADE');
    await db.query('CREATE SCHEMA public');
    await migrate(db);
    uploads = await mkdtemp(join(tmpdir(), 'quickslate-test-'));
    app = await buildApp(
      readConfig({
        NODE_ENV: 'test',
        DATABASE_URL: databaseUrl,
        APP_URL: origin,
        SETUP_TOKEN: 'test-setup-token-long-enough',
        UPLOAD_DIR: uploads,
      }),
      db,
      false,
    );
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      headers: headers(),
      payload: {
        username: 'tester',
        password: 'correct horse battery staple',
        token: 'test-setup-token-long-enough',
      },
    });
    expect(response.statusCode).toBe(200);
    cookie = response.cookies.map((value) => `${value.name}=${value.value}`).join('; ');
  });
  afterAll(async () => {
    await app?.close();
    await db?.end();
    if (uploads) await rm(uploads, { recursive: true, force: true });
  });

  it('requires authentication, origin checks, and closes registration', async () => {
    expect((await app.inject({ url: '/api/notes' })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'POST', url: '/api/auth/login', payload: {} })).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/setup',
          headers: headers(),
          payload: {
            username: 'second',
            password: 'correct horse battery staple',
            token: 'test-setup-token-long-enough',
          },
        })
      ).statusCode,
    ).toBe(409);
  });

  it('saves, searches, preserves conflicts, revisions and idempotent replays', async () => {
    const note = blankNote();
    const firstId = randomUUID();
    const first = await app.inject({
      method: 'PUT',
      url: `/api/notes/${note.id}`,
      headers: headers(),
      payload: {
        ...note,
        content: '# Jellyfin\nServer configuration',
        baseVersion: 0,
        mutationId: firstId,
      },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().note.version).toBe(1);
    const replay = await app.inject({
      method: 'PUT',
      url: `/api/notes/${note.id}`,
      headers: headers(),
      payload: {
        ...note,
        content: '# Jellyfin\nServer configuration',
        baseVersion: 0,
        mutationId: firstId,
      },
    });
    expect(replay.json()).toEqual(first.json());
    const second = await app.inject({
      method: 'PUT',
      url: `/api/notes/${note.id}`,
      headers: headers(),
      payload: {
        ...note,
        content: 'Remote edit Jellyfin',
        baseVersion: 1,
        mutationId: randomUUID(),
      },
    });
    expect(second.json().note.version).toBe(2);
    const conflict = await app.inject({
      method: 'PUT',
      url: `/api/notes/${note.id}`,
      headers: headers(),
      payload: { ...note, content: 'Offline side', baseVersion: 1, mutationId: randomUUID() },
    });
    expect(conflict.json().note.content).toBe('Remote edit Jellyfin');
    expect(conflict.json().conflict.content).toBe('Offline side');
    const revisions = await app.inject({
      url: `/api/notes/${note.id}/revisions`,
      headers: headers(),
    });
    expect(revisions.json()[0].content).toContain('# Jellyfin');
    const search = await app.inject({ url: '/api/notes?q=Jellyfin', headers: headers() });
    expect(search.json().notes).toHaveLength(1);
    expect(search.json().notes[0]).not.toHaveProperty('content');
  });

  it('keeps Trash until explicit permanent deletion and rejects stale deletion', async () => {
    const note = blankNote();
    const save = (fields = {}, baseVersion = 0) =>
      app.inject({
        method: 'PUT',
        url: `/api/notes/${note.id}`,
        headers: headers(),
        payload: { ...note, ...fields, baseVersion, mutationId: randomUUID() },
      });
    await save({ content: 'Keep me' });
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/notes/${note.id}`,
          headers: headers(),
          payload: { confirmation: 'DELETE', version: 1 },
        })
      ).statusCode,
    ).toBe(400);
    await save({ content: 'Keep me', deletedAt: '2000-01-01T00:00:00.000Z' }, 1);
    const trash = await app.inject({ url: '/api/notes?view=trash', headers: headers() });
    expect(trash.json().notes.some((row: { id: string }) => row.id === note.id)).toBe(true);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/notes/${note.id}`,
          headers: headers(),
          payload: { confirmation: 'DELETE', version: 1 },
        })
      ).statusCode,
    ).toBe(409);
    await save({ content: 'Keep me', deletedAt: null }, 2);
    await save({ content: 'Keep me', deletedAt: new Date().toISOString() }, 3);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/notes/${note.id}`,
          headers: headers(),
          payload: { confirmation: 'DELETE', version: 4 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ url: `/api/notes/${note.id}`, headers: headers() })).statusCode,
    ).toBe(404);
  });

  it('prevents cross-account reads and folder cycles', async () => {
    const foreignUser = randomUUID();
    const foreignNote = randomUUID();
    await db.query('INSERT INTO users(id,username,password_hash) VALUES($1,$2,$3)', [
      foreignUser,
      'other-user',
      'unused',
    ]);
    await db.query('INSERT INTO notes(id,user_id,content) VALUES($1,$2,$3)', [
      foreignNote,
      foreignUser,
      'Private',
    ]);
    expect(
      (await app.inject({ url: `/api/notes/${foreignNote}`, headers: headers() })).statusCode,
    ).toBe(404);
    const first = randomUUID();
    const second = randomUUID();
    const folder = (id: string, parentId: string | null) =>
      app.inject({
        method: 'PUT',
        url: `/api/folders/${id}`,
        headers: headers(),
        payload: { name: 'Folder', parentId, position: 0, deletedAt: null },
      });
    expect((await folder(first, null)).statusCode).toBe(200);
    expect((await folder(second, first)).statusCode).toBe(200);
    expect((await folder(first, second)).statusCode).toBe(400);
  });

  it('converts Scratchpad atomically and replays the conversion', async () => {
    const bootstrap = await app.inject({ url: '/api/bootstrap', headers: headers() });
    const id: string = bootstrap.json().user.scratchpadId;
    await app.inject({
      method: 'PUT',
      url: `/api/notes/${id}`,
      headers: headers(),
      payload: {
        ...blankNote(),
        content: 'A scratch thought',
        baseVersion: 1,
        mutationId: randomUUID(),
      },
    });
    const mutationId = randomUUID();
    const convert = () =>
      app.inject({
        method: 'POST',
        url: `/api/notes/${id}/convert`,
        headers: headers(),
        payload: { version: 2, mutationId },
      });
    const converted = await convert();
    expect(converted.statusCode).toBe(200);
    expect(converted.json().note.content).toBe('A scratch thought');
    expect(converted.json().scratchpad.content).toBe('');
    expect((await convert()).json()).toEqual(converted.json());
  });
});
