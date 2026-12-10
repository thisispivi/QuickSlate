import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../src/server/db';
import { createPool, migrate } from '../../src/server/db';
import { buildApp } from '../../src/server/app';
import { readConfig } from '../../src/server/config';
import { blankNote } from '../../src/shared/contracts';
import { zipSync, strToU8 } from 'fflate';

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

  it('allows remote HTTPS images without sending a referrer', async () => {
    const response = await app.inject({ url: '/api/health' });
    expect(response.headers['content-security-policy']).toContain(
      "img-src 'self' blob: data: https:",
    );
    expect(response.headers['referrer-policy']).toBe('no-referrer');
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

  it('applies authentication, origin checks, and rate limits to percent-encoded API paths', async () => {
    expect((await app.inject({ url: '/%61pi/notes' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/%61pi/backup-status' })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'POST', url: '/%61pi/auth/login', payload: {} })).statusCode,
    ).toBe(403);
    const attempts = [];
    for (let attempt = 0; attempt < 11; attempt++) {
      const response = await app.inject({
        method: 'POST',
        url: '/%61pi/auth/login',
        headers: { origin, 'x-quickslate': '1' },
        remoteAddress: '203.0.113.7',
        payload: {},
      });
      attempts.push(response.statusCode);
    }
    expect(attempts.at(-1)).toBe(429);
  });

  it('keeps health and setup status out of the shared API rate limit', async () => {
    for (let attempt = 0; attempt < 601; attempt++) {
      const response = await app.inject({ url: '/api/health', remoteAddress: '203.0.113.8' });
      expect(response.statusCode).toBe(200);
    }
    expect(
      (await app.inject({ url: '/api/auth/status', remoteAddress: '203.0.113.8' })).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          url: '/api/bootstrap',
          headers: headers(),
          remoteAddress: '203.0.113.8',
        })
      ).statusCode,
    ).toBe(200);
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

  it('counts each folder’s active notes in the bootstrap', async () => {
    const folder = randomUUID();
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/folders/${folder}`,
          headers: headers(),
          payload: { name: 'Counted', parentId: null, position: 0, deletedAt: null },
        })
      ).statusCode,
    ).toBe(200);
    for (const [archived, deleted] of [
      [null, null],
      [null, null],
      ['now()', null],
      [null, 'now()'],
    ])
      await db.query(
        `INSERT INTO notes(id,user_id,content,folder_id,archived_at,deleted_at) VALUES($1,(SELECT id FROM users WHERE username='tester'),'',$2,${archived ?? 'NULL'},${deleted ?? 'NULL'})`,
        [randomUUID(), folder],
      );
    const bootstrap = await app.inject({ url: '/api/bootstrap', headers: headers() });
    expect(bootstrap.json().noteCounts[folder]).toBe(2);
  });

  it('clears only this account’s trashed notes and nested folders after confirmation', async () => {
    const parent = randomUUID();
    const child = randomUUID();
    const note = blankNote();
    const unattached = randomUUID();
    const foreignUser = randomUUID();
    const foreignNote = randomUUID();
    await db.query('INSERT INTO users(id,username,password_hash) VALUES($1,$2,$3)', [
      foreignUser,
      `trash-test-${foreignUser}`,
      'unused',
    ]);
    await db.query('INSERT INTO notes(id,user_id,content,deleted_at) VALUES($1,$2,$3,now())', [
      foreignNote,
      foreignUser,
      'Foreign Trash',
    ]);
    await db.query(
      "INSERT INTO attachments(id,user_id,name,mime,size,checksum) VALUES($1,(SELECT id FROM users WHERE username='tester'),$2,$3,$4,$5)",
      [unattached, 'draft.txt', 'text/plain', 1, 'draft'],
    );
    for (const [id, parentId] of [
      [parent, null],
      [child, parent],
    ] as const) {
      expect(
        (
          await app.inject({
            method: 'PUT',
            url: `/api/folders/${id}`,
            headers: headers(),
            payload: { name: 'Trash test', parentId, position: 0, deletedAt: null },
          })
        ).statusCode,
      ).toBe(200);
    }
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/notes/${note.id}`,
          headers: headers(),
          payload: { ...note, folderId: child, baseVersion: 0, mutationId: randomUUID() },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/folders/${parent}`,
          headers: headers(),
          payload: {
            name: 'Trash test',
            parentId: null,
            position: 0,
            deletedAt: new Date().toISOString(),
          },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/trash',
          headers: headers(),
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
    const cleared = await app.inject({
      method: 'DELETE',
      url: '/api/trash',
      headers: headers(),
      payload: { confirmation: 'DELETE' },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().ids).toContain(note.id);
    expect(
      (await app.inject({ url: `/api/notes/${note.id}`, headers: headers() })).statusCode,
    ).toBe(404);
    const bootstrap = await app.inject({ url: '/api/bootstrap', headers: headers() });
    expect(
      bootstrap
        .json()
        .folders.some((folder: { id: string }) => folder.id === parent || folder.id === child),
    ).toBe(false);
    expect((await db.query('SELECT id FROM notes WHERE id=$1', [foreignNote])).rowCount).toBe(1);
    expect((await db.query('SELECT id FROM attachments WHERE id=$1', [unattached])).rowCount).toBe(
      1,
    );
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

  it('imports a Google Keep Takeout archive with labels, state and attachments', async () => {
    const note = {
      title: 'Boiler service',
      textContent: 'Call the landlord',
      labels: [{ name: 'Home' }],
      attachments: [{ filePath: 'photo.png', mimetype: 'image/png' }],
      isArchived: true,
      createdTimestampUsec: 1_600_000_000_000_000,
      userEditedTimestampUsec: 1_600_000_060_000_000,
    };
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const archive = zipSync({
      'Takeout/Keep/Boiler service.json': strToU8(JSON.stringify(note)),
      'Takeout/Keep/photo.png': new Uint8Array(png),
    });
    const boundary = 'keepboundary';
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="takeout.zip"\r\nContent-Type: application/zip\r\n\r\n`,
      ),
      Buffer.from(archive),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const response = await app.inject({
      method: 'POST',
      url: '/api/import',
      headers: { ...headers(), 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ count: 1 });
    const imported = await db.query(
      "SELECT title, content, tags, archived_at, created_at FROM notes WHERE user_id=(SELECT id FROM users WHERE username='tester') AND title='Boiler service'",
    );
    const row = imported.rows[0] as {
      content: string;
      tags: string[];
      archived_at: string | null;
      created_at: string;
    };
    expect(row.tags).toEqual(['Home']);
    expect(row.archived_at).not.toBeNull();
    expect(row.created_at).toBe('2020-09-13T12:26:40.000Z');
    const attachment = /\/api\/attachments\/([0-9a-f-]{36})/.exec(row.content);
    expect(attachment).not.toBeNull();
    const download = await app.inject({
      url: `/api/attachments/${attachment?.[1]}`,
      headers: headers(),
    });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('image/png');
  });
  it('links imported attachments only to notes that reference them', async () => {
    const attachmentId = randomUUID();
    const bytes = Buffer.from('imported attachment');
    const now = new Date().toISOString();
    const note = (title: string, content: string) => ({
      ...blankNote(),
      title,
      content,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    const manifest = {
      format: 'quickslate',
      version: 1,
      exportedAt: now,
      folders: [],
      notes: [
        note('Linked import', `[file](/api/attachments/${attachmentId})`),
        note('Mention import', `The ID ${attachmentId} appears here as plain text`),
      ],
      attachments: [
        {
          id: attachmentId,
          noteId: null,
          name: 'file.txt',
          mime: 'text/plain',
          size: bytes.length,
          checksum: createHash('sha256').update(bytes).digest('hex'),
          createdAt: now,
        },
      ],
    };
    const archive = zipSync({
      'quickslate.json': strToU8(JSON.stringify(manifest)),
      [`attachments/${attachmentId}`]: new Uint8Array(bytes),
    });
    const boundary = 'manifestboundary';
    const response = await app.inject({
      method: 'POST',
      url: '/api/import',
      headers: { ...headers(), 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="export.zip"\r\nContent-Type: application/zip\r\n\r\n`,
        ),
        Buffer.from(archive),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
    expect(response.statusCode).toBe(200);
    const linked = await db.query<{ title: string }>(
      "SELECT n.title FROM attachment_links l JOIN notes n ON n.id=l.note_id WHERE n.title IN ('Linked import','Mention import') ORDER BY n.title",
    );
    expect(linked.rows.map((row) => row.title)).toEqual(['Linked import']);
  });

  it('deletes an attachment only after no note uses it', async () => {
    const note = blankNote();
    const save = (content: string, baseVersion: number) =>
      app.inject({
        method: 'PUT',
        url: `/api/notes/${note.id}`,
        headers: headers(),
        payload: { ...note, content, baseVersion, mutationId: randomUUID() },
      });
    expect((await save('Receipt', 0)).statusCode).toBe(200);
    const boundary = 'attachmentboundary';
    const upload = await app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/attachments`,
      headers: { ...headers(), 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="receipt.txt"\r\nContent-Type: text/plain\r\n\r\nPaid\r\n--${boundary}--\r\n`,
    });
    expect(upload.statusCode).toBe(200);
    const id = (upload.json() as { id: string }).id;
    expect((await save(`Receipt [receipt.txt](/api/attachments/${id})`, 1)).statusCode).toBe(200);
    const remove = () =>
      app.inject({
        method: 'DELETE',
        url: `/api/attachments/${id}`,
        headers: headers(),
        payload: {},
      });
    const inUse = await remove();
    expect(inUse.statusCode).toBe(409);
    expect(inUse.json()).toEqual({ error: 'attachmentInUse' });
    expect((await save('Receipt', 2)).statusCode).toBe(200);
    expect((await remove()).statusCode).toBe(200);
    expect(
      (await app.inject({ url: `/api/attachments/${id}`, headers: headers() })).statusCode,
    ).toBe(404);
    await expect(access(join(uploads, id))).rejects.toThrow();
    expect((await remove()).statusCode).toBe(404);
  });

  it('erases attachment files and replay records on permanent deletion', async () => {
    const boundary = 'eraseboundary';
    const trashedNoteWithFile = async (content: string) => {
      const note = blankNote();
      const save = (fields: object, baseVersion: number) =>
        app.inject({
          method: 'PUT',
          url: `/api/notes/${note.id}`,
          headers: headers(),
          payload: { ...note, ...fields, baseVersion, mutationId: randomUUID() },
        });
      expect((await save({ content }, 0)).statusCode).toBe(200);
      const upload = await app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/attachments`,
        headers: { ...headers(), 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload: `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="secret.txt"\r\nContent-Type: text/plain\r\n\r\n${content}\r\n--${boundary}--\r\n`,
      });
      expect(upload.statusCode).toBe(200);
      const file = (upload.json() as { id: string }).id;
      const trashed = await save(
        {
          content: `${content} [secret](/api/attachments/${file})`,
          deletedAt: new Date().toISOString(),
        },
        1,
      );
      expect(trashed.statusCode).toBe(200);
      await access(join(uploads, file));
      return { id: note.id, file };
    };
    const single = await trashedNoteWithFile('Delete this one');
    const cleared = await trashedNoteWithFile('Clear this one');
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/notes/${single.id}`,
          headers: headers(),
          payload: { confirmation: 'DELETE', version: 2 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/trash',
          headers: headers(),
          payload: { confirmation: 'DELETE' },
        })
      ).statusCode,
    ).toBe(200);
    for (const { id, file } of [single, cleared]) {
      await expect(access(join(uploads, file))).rejects.toThrow();
      const replay = await db.query(
        'SELECT 1 FROM mutations WHERE position($1 in result::text) > 0',
        [id],
      );
      expect(replay.rowCount).toBe(0);
    }
  });
});
