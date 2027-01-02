import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../src/server/db';
import { createPool, migrate, locks, withBackupLock } from '../../src/server/db';
import { saveNote } from '../../src/server/note-service';
import { buildApp } from '../../src/server/app';
import { readConfig } from '../../src/server/config';
import { attachmentIds, attachmentPath, blankNote, limits } from '../../src/shared/contracts';
import type { Folder, NoteSummary, Revision, SaveResult } from '../../src/shared/contracts';
import { unzipSync, zipSync, strToU8 } from 'fflate';
import { visibleNotes } from '../../src/features/notes/visible-notes';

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
        BACKUP_DIR: uploads,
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

  it('completes file cleanup while a backup waits for the writer', async () => {
    const backup = await db.connect();
    try {
      await withBackupLock(db, async (run) => {
        await backup.query("SET lock_timeout = '500ms'");
        const waiting = backup.query('SELECT pg_advisory_xact_lock($1)', [locks.backup]);
        const timeout = expect(waiting).rejects.toMatchObject({ code: '55P03' });
        await run(async (client) => {
          expect((await client.query('SHOW lock_timeout')).rows[0]).toEqual({
            lock_timeout: '30s',
          });
        });
        await timeout;
      });
      await backup.query('SELECT pg_advisory_xact_lock($1)', [locks.backup]);
    } finally {
      backup.release(true);
    }
  });

  it('allows remote HTTPS images without sending a referrer', async () => {
    const response = await app.inject({ url: '/api/health' });
    expect(response.headers['content-security-policy']).toContain(
      "img-src 'self' blob: data: https:",
    );
    expect(response.headers['referrer-policy']).toBe('no-referrer');
  });

  it('rejects unknown writes before parsing JSON', async () => {
    const result = await app.inject({
      method: 'POST',
      url: '/unknown',
      headers: { 'content-type': 'application/json' },
      payload: 'x'.repeat(1_000_000),
    });
    expect(result.statusCode).toBe(404);
  });

  it('rate limits invalid sessions', async () => {
    let status = 0;
    for (let i = 0; i < 700; i++) {
      const response = await app.inject({
        url: '/api/notes',
        remoteAddress: '192.0.2.128',
        headers: { cookie: 'quickslate_session=expired' },
      });
      status = response.statusCode;
      if (status === 429) break;
    }
    expect(status).toBe(429);
  });

  it('rejects extra multipart fields before and after the file', async () => {
    const field = '--test\r\nContent-Disposition: form-data; name="label"\r\n\r\nx\r\n';
    const file =
      '--test\r\nContent-Disposition: form-data; name="file"; filename="note.md"\r\nContent-Type: text/plain\r\n\r\ntext\r\n';
    for (const payload of [file + field, field + file]) {
      const result = await app.inject({
        method: 'POST',
        url: '/api/import',
        headers: { ...headers(), 'content-type': 'multipart/form-data; boundary=test' },
        payload: payload + '--test--\r\n',
      });
      expect(result.statusCode).toBe(413);
    }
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

  it('coalesces autosave revisions and always keeps the content a restore replaces', async () => {
    const note = blankNote();
    const save = async (content: string, baseVersion: number, checkpoint?: boolean) => {
      const response = await app.inject({
        method: 'PUT',
        url: `/api/notes/${note.id}`,
        headers: headers(),
        payload: { ...note, content, baseVersion, mutationId: randomUUID(), checkpoint },
      });
      expect(response.statusCode).toBe(200);
      return response.json<SaveResult>().note.version;
    };
    const contents = async () =>
      (await app.inject({ url: `/api/notes/${note.id}/revisions`, headers: headers() }))
        .json<Revision[]>()
        .map((revision) => revision.content);
    let version = await save('original text', 0);
    version = await save('edited text', version);
    version = await save('edited text, more', version);
    version = await save('edited text, more again', version);
    expect(await contents()).toEqual(['original text']);
    await save('original text', version, true);
    expect(await contents()).toEqual(['edited text, more again', 'original text']);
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
    expect(first.json<SaveResult>().note.version).toBe(1);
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
    expect(second.json<SaveResult>().note.version).toBe(2);
    const conflict = await app.inject({
      method: 'PUT',
      url: `/api/notes/${note.id}`,
      headers: headers(),
      payload: { ...note, content: 'Offline side', baseVersion: 1, mutationId: randomUUID() },
    });
    expect(conflict.json<SaveResult>().note.content).toBe('Remote edit Jellyfin');
    expect(conflict.json<SaveResult>().conflict?.content).toBe('Offline side');
    const revisions = await app.inject({
      url: `/api/notes/${note.id}/revisions`,
      headers: headers(),
    });
    expect(revisions.json<Revision[]>()[0]?.content).toContain('# Jellyfin');
    const search = await app.inject({ url: '/api/notes?q=Jellyfin', headers: headers() });
    expect(search.json<{ notes: NoteSummary[] }>().notes).toHaveLength(1);
    expect(search.json<{ notes: NoteSummary[] }>().notes[0]).not.toHaveProperty('content');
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
    expect(trash.json<{ notes: NoteSummary[] }>().notes.some((row) => row.id === note.id)).toBe(
      true,
    );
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

  it('loads the first page of several folders and the Inbox in one request, scoped to the user', async () => {
    const [big, small, empty, foreignFolder, foreignUser] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ];
    for (const id of [big, small, empty])
      await app.inject({
        method: 'PUT',
        url: `/api/folders/${id}`,
        headers: headers(),
        payload: { name: `Tree ${id}`, parentId: null, position: 0, deletedAt: null },
      });
    const tester = "(SELECT id FROM users WHERE username='tester')";
    await db.query(
      `INSERT INTO notes(id,user_id,title,content,folder_id) SELECT gen_random_uuid(),${tester},'Note '||lpad(i::text,2,'0'),'',$1 FROM generate_series(1,51) i`,
      [big],
    );
    await db.query(
      `INSERT INTO notes(id,user_id,title,content,folder_id,archived_at) VALUES(gen_random_uuid(),${tester},'beta','',$1,NULL),(gen_random_uuid(),${tester},'Alpha','',$1,NULL),(gen_random_uuid(),${tester},'Archived','',$1,now())`,
      [small],
    );
    await db.query('INSERT INTO users(id,username,password_hash) VALUES($1,$2,$3)', [
      foreignUser,
      'tree-other',
      'unused',
    ]);
    await db.query('INSERT INTO folders(id,user_id,name) VALUES($1,$2,$3)', [
      foreignFolder,
      foreignUser,
      'Private',
    ]);
    await db.query('INSERT INTO notes(id,user_id,content,folder_id) VALUES($1,$2,$3,$4)', [
      randomUUID(),
      foreignUser,
      'Private',
      foreignFolder,
    ]);
    const query = new URLSearchParams([
      ['folder', big],
      ['folder', small],
      ['folder', empty],
      ['folder', foreignFolder],
      ['inbox', 'true'],
    ]);
    const response = await app.inject({ url: `/api/notes/tree?${query}`, headers: headers() });
    expect(response.statusCode).toBe(200);
    const lists =
      response.json<Record<string, { notes: { title: string }[]; next: number | null }>>();
    expect(lists[big]?.notes).toHaveLength(50);
    expect(lists[big]?.next).toBe(50);
    expect(lists[big]?.notes[0]?.title).toBe('Note 01');
    expect(lists[small]).toEqual({
      notes: [
        expect.objectContaining({ title: 'Alpha' }),
        expect.objectContaining({ title: 'beta' }),
      ],
      next: null,
    });
    expect(lists[empty]).toEqual({ notes: [], next: null });
    expect(lists[foreignFolder]).toEqual({ notes: [], next: null });
    expect(lists.inbox?.next).toBeNull();
    const tooMany = new URLSearchParams(
      Array.from({ length: 101 }, () => ['folder', randomUUID()]),
    );
    expect(
      (await app.inject({ url: `/api/notes/tree?${tooMany}`, headers: headers() })).statusCode,
    ).toBe(400);
  });

  it('moves and reorders folders in one step and rejects cycles', async () => {
    const [a, b, c, child] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const put = (id: string, name: string, parentId: string | null, position: number) =>
      app.inject({
        method: 'PUT',
        url: `/api/folders/${id}`,
        headers: headers(),
        payload: { name, parentId, position, deletedAt: null },
      });
    const move = (id: string, parentId: string | null, index: number) =>
      app.inject({
        method: 'POST',
        url: `/api/folders/${id}/move`,
        headers: headers(),
        payload: { parentId, index },
      });
    const parentRow = randomUUID();
    await put(parentRow, 'Order parent', null, 0);
    await put(a, 'Order A', parentRow, 0);
    await put(b, 'Order B', parentRow, 1);
    await put(c, 'Order C', parentRow, 2);
    await put(child, 'Order child', a, 0);
    const order = async (parentId: string) =>
      (
        await db.query<{ name: string }>(
          'SELECT name FROM folders WHERE parent_id=$1 AND deleted_at IS NULL ORDER BY position,name',
          [parentId],
        )
      ).rows.map((row) => row.name);
    expect((await move(c, parentRow, 0)).statusCode).toBe(200);
    expect(await order(parentRow)).toEqual(['Order C', 'Order A', 'Order B']);
    expect((await move(child, parentRow, 1)).statusCode).toBe(200);
    expect(await order(parentRow)).toEqual(['Order C', 'Order child', 'Order A', 'Order B']);
    expect(await order(a)).toEqual([]);
    expect((await move(b, parentRow, 99)).statusCode).toBe(200);
    expect(await order(parentRow)).toEqual(['Order C', 'Order child', 'Order A', 'Order B']);
    expect((await move(parentRow, a, 0)).statusCode).toBe(400);
    expect((await move(randomUUID(), null, 0)).statusCode).toBe(404);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/folders/${a}/move`,
          headers: headers(),
          payload: { parentId: null, index: 0, name: 'sneaky' },
        })
      ).statusCode,
    ).toBe(400);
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
    expect(bootstrap.json<{ noteCounts: Record<string, number> }>().noteCounts[folder]).toBe(2);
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
      [unattached, 'draft.txt', 'text/plain', 1, createHash('sha256').update('d').digest('hex')],
    );
    await writeFile(join(uploads, unattached), 'd');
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
    expect(cleared.json<{ ids: string[] }>().ids).toContain(note.id);
    expect(
      (await app.inject({ url: `/api/notes/${note.id}`, headers: headers() })).statusCode,
    ).toBe(404);
    const bootstrap = await app.inject({ url: '/api/bootstrap', headers: headers() });
    expect(
      bootstrap
        .json<{ folders: Folder[] }>()
        .folders.some((folder) => folder.id === parent || folder.id === child),
    ).toBe(false);
    expect((await db.query('SELECT id FROM notes WHERE id=$1', [foreignNote])).rowCount).toBe(1);
    expect((await db.query('SELECT id FROM attachments WHERE id=$1', [unattached])).rowCount).toBe(
      1,
    );
  });

  it('turns scratchpads into Inbox notes and drops empty ones when migrating', async () => {
    const client = await db.connect();
    const schema = `migration_${randomUUID().replaceAll('-', '')}`;
    try {
      await client.query(`CREATE SCHEMA ${schema}`);
      await client.query(`SET search_path TO ${schema}`);
      await client.query(await readFile(join('migrations', '001-initial.sql'), 'utf8'));
      const users = [randomUUID(), randomUUID(), randomUUID()];
      const notes = [randomUUID(), randomUUID(), randomUUID()];
      for (const [index, user] of users.entries()) {
        await client.query("INSERT INTO users(id,username,password_hash) VALUES($1,$2,'x')", [
          user,
          `user${index}`,
        ]);
      }
      await client.query(
        "INSERT INTO notes(id,user_id,kind,content) VALUES($1,$2,'scratchpad','A scratch thought'),($3,$4,'scratchpad',''),($5,$6,'scratchpad','')",
        [notes[0], users[0], notes[1], users[1], notes[2], users[2]],
      );
      await client.query(
        "INSERT INTO revisions(id,note_id,title,content,version) VALUES($1,$2,'','Older thought',1),($3,$4,'','Kept history',1)",
        [randomUUID(), notes[0], randomUUID(), notes[2]],
      );
      await client.query(await readFile(join('migrations', '002-remove-scratchpad.sql'), 'utf8'));
      const rows = await client.query<{ id: string; title: string; content: string }>(
        'SELECT id,title,content,folder_id FROM notes ORDER BY content DESC',
      );
      expect(rows.rows).toEqual([
        { id: notes[0], title: 'Scratchpad', content: 'A scratch thought', folder_id: null },
        { id: notes[2], title: 'Scratchpad', content: '', folder_id: null },
      ]);
      const revisions = await client.query('SELECT note_id FROM revisions');
      expect(revisions.rowCount).toBe(2);
      const column = await client.query(
        "SELECT 1 FROM information_schema.columns WHERE table_schema=$1 AND table_name='notes' AND column_name='kind'",
        [schema],
      );
      expect(column.rowCount).toBe(0);
    } finally {
      await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await client.query('RESET search_path');
      client.release();
    }
  });

  it('keeps a queued scratchpad edit whose empty scratchpad the migration removed', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: `/api/notes/${randomUUID()}`,
      headers: headers(),
      payload: {
        ...blankNote(),
        kind: 'scratchpad',
        content: 'Written offline before the upgrade',
        baseVersion: 1,
        mutationId: randomUUID(),
      },
    });
    expect(response.statusCode).toBe(200);
    const result = response.json<SaveResult>();
    expect(result.conflict?.content).toBe('Written offline before the upgrade');
    expect(result.conflict).not.toHaveProperty('kind');
  });

  it('imports a Google Keep Takeout archive with labels, state and attachments', async () => {
    const note = {
      title: 'Boiler service',
      textContent: 'Call the landlord',
      labels: [{ name: 'Home' }],
      attachments: Array.from({ length: 3 }, () => ({
        filePath: 'photo.png',
        mimetype: 'image/png',
      })),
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
    expect(attachmentIds(row.content)).toHaveLength(1);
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

  it('filters notes by several tags, nested tags included, with folder and search', async () => {
    const userId = "(SELECT id FROM users WHERE username='tester')";
    const word = `f${randomUUID().slice(0, 8)}`;
    const [both, nested, one] = [randomUUID(), randomUUID(), randomUUID()];
    await db.query(
      `INSERT INTO notes(id,user_id,content,tags) VALUES($1,${userId},'alpha',$4),($2,${userId},'beta',$5),($3,${userId},'alpha',$6)`,
      [both, nested, one, [`${word}a`, `${word}b`], [`${word}a/sub`, `${word}b`], [`${word}a`]],
    );
    const list = async (query: string) =>
      (await app.inject({ url: `/api/notes?view=all&${query}`, headers: headers() }))
        .json<{ notes: { id: string }[] }>()
        .notes.map((note) => note.id)
        .sort();
    expect(await list(`tag=${word}a`)).toEqual([both, nested, one].sort());
    expect(await list(`tag=${word}a&tag=${word}b`)).toEqual([both, nested].sort());
    expect(await list(`tag=${word}A&tag=${word}b&q=alpha`)).toEqual([both]);
    expect(await list(`q=${encodeURIComponent(`tag:${word}a/sub`)}`)).toEqual([nested]);
    const tooMany = new URLSearchParams(Array.from({ length: 11 }, () => ['tag', 'x']));
    expect(
      (await app.inject({ url: `/api/notes?${tooMany}`, headers: headers() })).statusCode,
    ).toBe(400);
  });

  it('undoes tag deletion on a maximum-length note', async () => {
    const id = randomUUID();
    const content = '#longundo '.padEnd(limits.content);
    await db.query(
      "INSERT INTO notes(id,user_id,content,tags) SELECT $1,id,$2,'{longundo}' FROM users WHERE username='tester'",
      [id, content],
    );
    const removed = await app.inject({
      method: 'DELETE',
      url: '/api/tags',
      headers: headers(),
      payload: { name: 'longundo' },
    });
    expect(removed.statusCode).toBe(200);
    const restored = await app.inject({
      method: 'POST',
      url: '/api/tags/restore',
      headers: headers(),
      payload: removed.json<object>(),
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toEqual({ ids: [id] });
    expect(
      (await db.query('SELECT content=$2 AS restored FROM notes WHERE id=$1', [id, content])).rows,
    ).toEqual([{ restored: true }]);
  });

  it.each([true, false])(
    'keeps both colours when renaming into a child, parent first %s',
    async (parentFirst) => {
      const name = `t${randomUUID().slice(0, 8)}`;
      const replacement = name + '/x';
      const tags = [
        [name, 'teal'],
        [replacement, 'blue'],
      ];
      for (const values of parentFirst ? tags : tags.reverse())
        await db.query(
          "INSERT INTO tags(user_id,name,colour) SELECT id,$1,$2 FROM users WHERE username='tester'",
          values,
        );
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/tags',
        headers: headers(),
        payload: { name, replacement },
      });
      expect(response.statusCode).toBe(200);
      const rows = await db.query(
        "SELECT name,colour FROM tags WHERE user_id=(SELECT id FROM users WHERE username='tester') AND name LIKE $1 ORDER BY name",
        [name + '%'],
      );
      expect(rows.rows).toEqual([
        { name: replacement, colour: 'teal' },
        { name: replacement + '/x', colour: 'blue' },
      ]);
    },
  );

  it('renames, colours, deletes and restores a tag across notes', async () => {
    const userId = "(SELECT id FROM users WHERE username='tester')";
    const word = `t${randomUUID().slice(0, 8)}`;
    const [first, second, other] = [randomUUID(), randomUUID(), randomUUID()];
    await db.query(
      `INSERT INTO notes(id,user_id,content,tags) VALUES($1,${userId},$4,$5),($2,${userId},$6,$7),($3,${userId},'plain','{}')`,
      [
        first,
        second,
        other,
        `Plan #${word} and #${word}/child`,
        [word, `${word}/child`],
        'No inline tag',
        [word],
      ],
    );
    await db.query(`INSERT INTO tags(user_id,name) VALUES(${userId},$1),(${userId},$2)`, [
      word,
      `${word}/child`,
    ]);
    const send = (method: 'PATCH' | 'DELETE' | 'POST' | 'PUT', url: string, payload: object) =>
      app.inject({ method, url, headers: headers(), payload });
    const notes = async () =>
      (
        await db.query<{ id: string; tags: string[]; content: string; version: number }>(
          'SELECT id,tags,content,version FROM notes WHERE id=ANY($1) ORDER BY content',
          [[first, second]],
        )
      ).rows;

    expect((await send('PUT', '/api/tags/colour', { name: word, colour: 'teal' })).statusCode).toBe(
      200,
    );
    const before = await notes();
    const replacement = 'x'.repeat(limits.tag);
    const invalid = await send('PATCH', '/api/tags', { name: word, replacement });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({ error: 'tagTooLong', tag: replacement + '/child' });
    expect(await notes()).toEqual(before);
    expect(
      (await db.query('SELECT name FROM tags WHERE name=ANY($1)', [[word, word + '/child']]))
        .rowCount,
    ).toBe(2);
    expect((await app.inject({ url: '/api/export', headers: headers() })).statusCode).toBe(200);
    const renamed = await send('PATCH', '/api/tags', { name: word, replacement: `${word}x` });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json<{ ids: string[] }>().ids.sort()).toEqual([first, second].sort());
    expect(await notes()).toEqual([
      { id: second, tags: [`${word}x`], content: 'No inline tag', version: 2 },
      {
        id: first,
        tags: [`${word}x`, `${word}x/child`],
        content: `Plan #${word}x and #${word}x/child`,
        version: 2,
      },
    ]);
    const revisions = await db.query('SELECT content FROM revisions WHERE note_id=$1', [first]);
    expect(revisions.rows).toEqual([{ content: `Plan #${word} and #${word}/child` }]);
    const bootstrap = await app.inject({ url: '/api/bootstrap', headers: headers() });
    const organisation = bootstrap.json<{ tags: string[]; tagColours: Record<string, string> }>();
    expect(organisation.tags).toEqual(expect.arrayContaining([`${word}x`, `${word}x/child`]));
    expect(organisation.tags).not.toContain(word);
    expect(organisation.tagColours[`${word}x`]).toBe('teal');
    for (const colour of ['indigo', 'brown', 'grey'])
      expect(
        (await send('PUT', '/api/tags/colour', { name: `${word}x/child`, colour })).statusCode,
      ).toBe(200);

    const deleted = await send('DELETE', '/api/tags', { name: `${word}x` });
    expect(deleted.statusCode).toBe(200);
    const undo = deleted.json<{
      name: string;
      colour: string | null;
      notes: { id: string; version: number }[];
    }>();
    expect(undo.colour).toBe('teal');
    expect(await notes()).toEqual([
      { id: second, tags: [], content: 'No inline tag', version: 3 },
      {
        id: first,
        tags: [`${word}x/child`],
        content: `Plan ${word}x and #${word}x/child`,
        version: 3,
      },
    ]);
    await db.query('UPDATE notes SET version=version+1 WHERE id=$1', [second]);
    const restored = await send('POST', '/api/tags/restore', undo);
    expect(restored.json<{ ids: string[] }>().ids).toEqual([first]);
    expect(await notes()).toEqual([
      { id: second, tags: [], content: 'No inline tag', version: 4 },
      {
        id: first,
        tags: [`${word}x`, `${word}x/child`],
        content: `Plan #${word}x and #${word}x/child`,
        version: 4,
      },
    ]);
    const colour = await db.query(`SELECT colour FROM tags WHERE user_id=${userId} AND name=$1`, [
      `${word}x`,
    ]);
    expect(colour.rows).toEqual([{ colour: 'teal' }]);
    expect((await send('PATCH', '/api/tags', { name: word, extra: 1 })).statusCode).toBe(400);
  });

  it('sorts the note list by modified, created or name', async () => {
    const userId = "(SELECT id FROM users WHERE username='tester')";
    const folder = randomUUID();
    await db.query(`INSERT INTO folders(id,user_id,name) VALUES($1,${userId},'Sorted')`, [folder]);
    const rows: [string, string, string, string][] = [
      ['', '# Banana bread', '2026-01-01', '2026-01-05'],
      ['Apple', 'body', '2026-01-02', '2026-01-04'],
      ['cherry', 'body', '2026-01-03', '2026-01-06'],
    ];
    for (const [title, content, created, updated] of rows)
      await db.query(
        `INSERT INTO notes(id,user_id,title,content,folder_id,created_at,updated_at) VALUES($1,${userId},$2,$3,$4,$5,$6)`,
        [randomUUID(), title, content, folder, created, updated],
      );
    const list = async (sort: string) =>
      (await app.inject({ url: `/api/notes?folder=${folder}&sort=${sort}`, headers: headers() }))
        .json<{ notes: { title: string; excerpt: string }[] }>()
        .notes.map((note) => note.title || note.excerpt);
    expect(await list('modified')).toEqual(['cherry', '# Banana bread', 'Apple']);
    expect(await list('created')).toEqual(['cherry', 'Apple', '# Banana bread']);
    expect(await list('name')).toEqual(['Apple', '# Banana bread', 'cherry']);
    expect(
      (await app.inject({ url: `/api/notes?sort=random`, headers: headers() })).statusCode,
    ).toBe(400);
  });

  it('sorts untitled notes by name the same way as the offline list', async () => {
    const userId = "(SELECT id FROM users WHERE username='tester')";
    const folder = randomUUID();
    await db.query(`INSERT INTO folders(id,user_id,name) VALUES($1,${userId},'Parity')`, [folder]);
    for (const [title, content] of [
      ['', 'zeta\n# Alpha heading'],
      ['', '- [ ] buy milk'],
      ['', '> quoted text'],
      ['Mango', ''],
      ['', '## delta'],
      ['', 'same'],
      ['', 'same'],
    ])
      await db.query(
        `INSERT INTO notes(id,user_id,title,content,folder_id) VALUES($1,${userId},$2,$3,$4)`,
        [randomUUID(), title, content, folder],
      );
    const server = (
      await app.inject({ url: `/api/notes?folder=${folder}&sort=name`, headers: headers() })
    ).json<{ notes: NoteSummary[] }>().notes;
    const offline = visibleNotes(
      [...server].reverse(),
      [],
      { view: 'all', folder },
      '',
      [],
      false,
      'name',
    );
    expect(offline.map((note) => note.id)).toEqual(server.map((note) => note.id));
  });

  it.each(['_', '%', '\\'])('matches %s literally in searches', async (character) => {
    const word = 'literal' + randomUUID().slice(0, 8);
    const title = word + character + 'text';
    await db.query(
      "INSERT INTO notes(id,user_id,title) SELECT gen_random_uuid(),id,unnest($1::text[]) FROM users WHERE username='tester'",
      [[title, word + 'Xtext']],
    );
    for (const q of [character, title]) {
      const response = await app.inject({
        url: '/api/notes',
        query: { view: 'all', q },
        headers: headers(),
      });
      const titles = response.json<{ notes: NoteSummary[] }>().notes.map((note) => note.title);
      expect(titles).toContain(title);
      expect(titles).not.toContain(word + 'Xtext');
    }
  });

  it('finds the last word of a long note', async () => {
    const id = randomUUID();
    await db.query(
      "INSERT INTO notes(id,user_id,title,content) SELECT $1,id,'Long note',$2 FROM users WHERE username='tester'",
      [id, 'word '.repeat(17000) + 'endmarker'],
    );
    const result = await app.inject({ url: '/api/notes?q=ENDMARKER', headers: headers() });
    expect(result.json<{ notes: NoteSummary[] }>().notes.map((note) => note.id)).toContain(id);
  });

  it('searches every note unless the search is limited to a folder or tag', async () => {
    const userId = "(SELECT id FROM users WHERE username='tester')";
    const work = randomUUID();
    const projects = randomUUID();
    const home = randomUUID();
    await db.query(
      `INSERT INTO folders(id,user_id,name,parent_id) VALUES($1,${userId},'Scope work',NULL),($2,${userId},'Scope projects',$1),($3,${userId},'Scope home',NULL)`,
      [work, projects, home],
    );
    const word = `scopeword${Date.now()}`;
    const insert = async (title: string, folderId: string | null, extra = '') => {
      const id = randomUUID();
      await db.query(
        `INSERT INTO notes(id,user_id,title,content,folder_id,tags,archived_at) VALUES($1,${userId},$2,$3,$4,$5,${extra === 'archived' ? 'now()' : 'NULL'})`,
        [id, title, word, folderId, extra === 'tagged' ? ['scope-tag'] : []],
      );
      return title;
    };
    await insert('Scope in projects', projects);
    await insert('Scope in home', home);
    await insert('Scope in inbox', null, 'tagged');
    await insert('Scope archived', null, 'archived');
    const titles = async (query: Record<string, string>) => {
      const response = await app.inject({
        url: `/api/notes?${new URLSearchParams(query)}`,
        headers: headers(),
      });
      expect(response.statusCode).toBe(200);
      return response
        .json<{ notes: NoteSummary[] }>()
        .notes.map((note) => note.title)
        .sort();
    };
    expect(await titles({ view: 'inbox', q: word })).toEqual([
      'Scope in home',
      'Scope in inbox',
      'Scope in projects',
    ]);
    expect(await titles({ view: 'inbox', q: '' })).not.toContain('Scope in home');
    expect(await titles({ view: 'all', folder: work, q: word })).toHaveLength(3);
    expect(await titles({ view: 'all', folder: work, q: word, scope: 'view' })).toEqual([
      'Scope in projects',
    ]);
    expect(await titles({ view: 'all', folder: work })).toEqual([]);
    expect(await titles({ view: 'all', tag: 'scope-tag', q: word, scope: 'view' })).toEqual([
      'Scope in inbox',
    ]);
    expect(await titles({ view: 'all', q: `is:archived ${word}` })).toEqual(['Scope archived']);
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
    const id = upload.json<{ id: string }>().id;
    expect((await save(`Receipt [receipt.txt](/api/attachments/${id})`, 1)).statusCode).toBe(200);
    const remove = (fileId = id) =>
      app.inject({
        method: 'DELETE',
        url: `/api/attachments/${fileId}`,
        headers: headers(),
        payload: {},
      });
    await rm(join(uploads, id));
    const missing = await app.inject({ url: '/api/attachments/' + id, headers: headers() });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'notFound' });
    const archive = await app.inject({ url: '/api/export', headers: headers() });
    expect(archive.statusCode).toBe(200);
    const files = unzipSync(archive.rawPayload);
    expect(files['attachments/' + id]).toBeUndefined();
    expect(JSON.parse(new TextDecoder().decode(files['quickslate.json']))).toMatchObject({
      missingAttachments: [{ id, name: 'receipt.txt' }],
    });
    await writeFile(join(uploads, id), 'Paid');
    const inUse = await remove();
    expect(inUse.statusCode).toBe(409);
    expect(inUse.json()).toEqual({ error: 'attachmentInUse' });
    expect((await remove(id.toUpperCase())).statusCode).toBe(409);
    expect(
      (await app.inject({ url: attachmentPath(id.toUpperCase()), headers: headers() })).body,
    ).toBe('Paid');
    expect((await save('Receipt', 2)).statusCode).toBe(200);
    expect((await remove()).statusCode).toBe(200);
    expect(
      (await app.inject({ url: `/api/attachments/${id}`, headers: headers() })).statusCode,
    ).toBe(404);
    await expect(access(join(uploads, id))).rejects.toThrow();
    expect((await remove()).statusCode).toBe(404);
  });

  it('preserves a file linked by a concurrent save during permanent deletion', async () => {
    const file = randomUUID();
    const original = randomUUID();
    const user = (await db.query<{ id: string }>("SELECT id FROM users WHERE username='tester'"))
      .rows[0];
    if (!user) throw new Error('Missing test user');
    await db.query(
      "INSERT INTO notes(id,user_id,title,content,deleted_at) VALUES($1,$2,'Original','',now())",
      [original, user.id],
    );
    await db.query(
      "INSERT INTO attachments(id,user_id,name,mime,size,checksum) VALUES($1,$2,'shared.txt','text/plain',4,$3)",
      [file, user.id, createHash('sha256').update('test').digest('hex')],
    );
    await writeFile(join(uploads, file), 'test');
    await db.query('INSERT INTO attachment_links(note_id,attachment_id) VALUES($1,$2)', [
      original,
      file,
    ]);
    const writer = await db.connect();
    try {
      await writer.query('BEGIN');
      const note = blankNote();
      await saveNote(
        writer,
        user.id,
        note.id,
        { ...note, content: attachmentPath(file), mutationId: randomUUID(), baseVersion: 0 },
        'test',
      );
      const deletion = app
        .inject({
          method: 'DELETE',
          url: `/api/notes/${original}`,
          headers: headers(),
          payload: { confirmation: 'DELETE', version: 1 },
        })
        .then((response) => response.statusCode);
      await expect
        .poll(
          async () =>
            (
              await writer.query(
                'SELECT DISTINCT pid FROM pg_locks WHERE NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid))',
              )
            ).rowCount,
          { timeout: 5000 },
        )
        .toBe(1);
      await writer.query('COMMIT');
      expect(await deletion).toBe(200);
      expect((await app.inject({ url: attachmentPath(file), headers: headers() })).body).toBe(
        'test',
      );
    } finally {
      writer.release(true);
    }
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
      const file = upload.json<{ id: string }>().id;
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

  const importArchive = (files: Record<string, Uint8Array>) => {
    const boundary = 'archiveboundary';
    return app.inject({
      method: 'POST',
      url: '/api/import',
      headers: { ...headers(), 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="archive.zip"\r\nContent-Type: application/zip\r\n\r\n`,
        ),
        Buffer.from(zipSync(files)),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
  };

  it('keeps local files used by imported notes after deleting the original', async () => {
    const original = blankNote();
    const file = randomUUID();
    const content = `[copy](${attachmentPath(file)})`;
    await db.query(
      "INSERT INTO notes(id,user_id,title,content,deleted_at) SELECT $1,id,'Original',$2,now() FROM users WHERE username='tester'",
      [original.id, content],
    );
    await db.query(
      "INSERT INTO attachments(id,user_id,note_id,name,mime,size,checksum) SELECT $1,id,$2,'test.txt','text/plain',4,$3 FROM users WHERE username='tester'",
      [file, original.id, createHash('sha256').update('test').digest('hex')],
    );
    await writeFile(join(uploads, file), 'test');
    await db.query('INSERT INTO attachment_links(note_id,attachment_id) VALUES($1,$2)', [
      original.id,
      file,
    ]);
    expect((await importArchive({ 'Copy.md': strToU8(content) })).statusCode).toBe(200);
    expect(
      (
        await importArchive({
          'Takeout/Keep/Copy.json': strToU8(
            JSON.stringify({
              title: 'Copy',
              textContent: content,
              userEditedTimestampUsec: 1600000060000000,
            }),
          ),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await importArchive({
          'quickslate.json': strToU8(
            JSON.stringify({
              format: 'quickslate',
              version: 1,
              exportedAt: new Date().toISOString(),
              folders: [],
              notes: [{ ...blankNote(), content, version: 1 }],
              attachments: [],
            }),
          ),
        })
      ).statusCode,
    ).toBe(200);
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/notes/${original.id}`,
      headers: headers(),
      payload: { confirmation: 'DELETE', version: 1 },
    });
    expect(deleted.statusCode).toBe(200);
    const links = () =>
      db.query('SELECT note_id FROM attachment_links WHERE attachment_id=$1', [file]);
    expect((await links()).rowCount).toBe(3);
    expect((await app.inject({ url: attachmentPath(file), headers: headers() })).body).toBe('test');
    await db.query('DELETE FROM attachment_links WHERE attachment_id=$1', [file]);
    await db.query("DELETE FROM migrations WHERE name='010-import-links.sql'");
    await migrate(db);
    expect((await links()).rowCount).toBe(3);
  });

  it('restores a QuickSlate export as a copy with folders, state, tags and attachments', async () => {
    const userId = "(SELECT id FROM users WHERE username='tester')";
    const parent = randomUUID();
    const child = randomUUID();
    await db.query(
      `INSERT INTO folders(id,user_id,name,parent_id) VALUES($1,${userId},'Round parent',NULL),($2,${userId},'Round child',$1)`,
      [parent, child],
    );
    const stamp = '2026-01-02T03:04:05.000Z';
    const save = (fields: Partial<ReturnType<typeof blankNote>>) => {
      const note = { ...blankNote(), ...fields };
      return app.inject({
        method: 'PUT',
        url: `/api/notes/${note.id}`,
        headers: headers(),
        payload: { ...note, baseVersion: 0, mutationId: randomUUID() },
      });
    };
    const withImage = blankNote();
    expect(
      (await save({ id: withImage.id, title: 'Round image', content: 'draft' })).statusCode,
    ).toBe(200);
    const boundary = 'roundboundary';
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const upload = await app.inject({
      method: 'POST',
      url: `/api/notes/${withImage.id}/attachments`,
      headers: { ...headers(), 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="dot.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        png,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
    expect(upload.statusCode).toBe(200);
    const imageId = upload.json<{ id: string }>().id;
    for (const response of [
      await app.inject({
        method: 'PUT',
        url: `/api/notes/${withImage.id}`,
        headers: headers(),
        payload: {
          ...withImage,
          title: 'Round image',
          content: `![dot](${attachmentPath(imageId)})`,
          folderId: child,
          baseVersion: 1,
          mutationId: randomUUID(),
        },
      }),
      await save({
        title: 'Round pinned',
        content: 'pinned',
        tags: ['round-trip'],
        pinnedAt: stamp,
      }),
      await save({
        title: 'Round archived',
        content: 'archived',
        folderId: parent,
        archivedAt: stamp,
      }),
      await save({ title: 'Round trashed', content: 'trashed', deletedAt: stamp }),
    ])
      expect(response.statusCode).toBe(200);

    const scoped = await app.inject({
      url: `/api/export?folder=${parent.toUpperCase()}`,
      headers: headers(),
    });
    expect(scoped.statusCode).toBe(200);
    const archive = unzipSync(new Uint8Array(scoped.rawPayload));
    expect(archive[`attachments/${imageId}`]).toBeDefined();
    expect(Object.keys(archive).filter((path) => path.endsWith('.md'))).toHaveLength(2);

    const snapshot = async () =>
      (
        await db.query<{
          id: string;
          title: string;
          content: string;
          tags: string[];
          pinned: boolean;
          archived: boolean;
          trashed: boolean;
          folder: string | null;
          folderId: string | null;
          parent: string | null;
          parentId: string | null;
          links: string[];
        }>(
          `SELECT n.id, n.title, n.content, n.tags, n.pinned_at IS NOT NULL AS pinned, n.archived_at IS NOT NULL AS archived,
             n.deleted_at IS NOT NULL AS trashed, f.name AS folder, f.id AS "folderId", p.name AS parent, p.id AS "parentId",
             ARRAY(SELECT a.checksum FROM attachment_links l JOIN attachments a ON a.id=l.attachment_id WHERE l.note_id=n.id) AS links
           FROM notes n LEFT JOIN folders f ON f.id=n.folder_id LEFT JOIN folders p ON p.id=f.parent_id
           WHERE n.user_id=${userId} AND n.title LIKE 'Round %' ORDER BY n.title`,
        )
      ).rows;
    const before = await snapshot();
    expect(before).toHaveLength(4);

    const exported = await app.inject({ url: '/api/export', headers: headers() });
    expect(exported.statusCode).toBe(200);
    const imported = await importArchive(unzipSync(new Uint8Array(exported.rawPayload)));
    expect(imported.statusCode).toBe(200);

    const originalIds = new Set(before.map((row) => row.id));
    const originalFolders = new Set<string>([parent, child]);
    const copies = (await snapshot()).filter((row) => !originalIds.has(row.id));
    expect(copies).toHaveLength(4);
    for (const copy of copies) {
      if (copy.folderId) expect(originalFolders.has(copy.folderId)).toBe(false);
      if (copy.parentId) expect(originalFolders.has(copy.parentId)).toBe(false);
    }
    const comparable = (rows: typeof before) =>
      rows.map((row) => ({
        title: row.title,
        content: attachmentIds(row.content).reduce(
          (value, id) => value.replaceAll(id, 'ATTACHMENT'),
          row.content,
        ),
        tags: row.tags,
        pinned: row.pinned,
        archived: row.archived,
        trashed: row.trashed,
        folder: row.folder,
        parent: row.parent,
        links: row.links,
      }));
    expect(comparable(copies)).toEqual(comparable(before));
    expect(copies.find((row) => row.title === 'Round image')).toMatchObject({
      folder: 'Round child',
      parent: 'Round parent',
      links: [createHash('sha256').update(png).digest('hex')],
    });

    const copiedImage = copies.find((row) => row.title === 'Round image');
    const [copiedId] = attachmentIds(copiedImage?.content ?? '');
    expect(copiedId).toBeDefined();
    expect(copiedId).not.toBe(imageId);
    const download = await app.inject({ url: attachmentPath(copiedId ?? ''), headers: headers() });
    expect(download.statusCode).toBe(200);
    expect(Buffer.from(download.rawPayload).equals(png)).toBe(true);
  });

  it('imports a ZIP of Markdown files as folders and notes', async () => {
    const response = await importArchive({
      'Plain a.md': strToU8('# Plain a'),
      'Plain work/Plain b.md': strToU8('# Plain b'),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ count: 2 });
    const rows = await db.query<{ title: string; folder: string | null }>(
      "SELECT n.title, f.name AS folder FROM notes n LEFT JOIN folders f ON f.id=n.folder_id WHERE n.title LIKE 'Plain %' ORDER BY n.title",
    );
    expect(rows.rows).toEqual([
      { title: 'Plain a', folder: null },
      { title: 'Plain b', folder: 'Plain work' },
    ]);
  });

  it('rejects an archive with a tampered attachment and writes nothing', async () => {
    const now = new Date().toISOString();
    const good = Buffer.from('good attachment');
    const bad = Buffer.from('bad attachment');
    const goodId = randomUUID();
    const badId = randomUUID();
    const entry = (id: string, bytes: Buffer, checksum: string) => ({
      id,
      noteId: null,
      name: `${id}.txt`,
      mime: 'text/plain',
      size: bytes.length,
      checksum,
      createdAt: now,
    });
    const manifest = {
      format: 'quickslate',
      version: 1,
      exportedAt: now,
      folders: [
        { id: randomUUID(), name: 'Tampered folder', parentId: null, position: 0, deletedAt: null },
      ],
      notes: [
        {
          ...blankNote(),
          title: 'Tampered note',
          content: `[good](${attachmentPath(goodId)}) [bad](${attachmentPath(badId)})`,
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
      ],
      attachments: [
        entry(goodId, good, createHash('sha256').update(good).digest('hex')),
        entry(badId, bad, createHash('sha256').update('something else').digest('hex')),
      ],
    };
    const count = async () =>
      (
        await db.query<{ notes: number; folders: number; attachments: number }>(
          'SELECT (SELECT count(*)::int FROM notes) AS notes, (SELECT count(*)::int FROM folders) AS folders, (SELECT count(*)::int FROM attachments) AS attachments',
        )
      ).rows[0];
    const rowsBefore = await count();
    const filesBefore = (await readdir(uploads)).sort();
    const response = await importArchive({
      'quickslate.json': strToU8(JSON.stringify(manifest)),
      [`attachments/${goodId}`]: new Uint8Array(good),
      [`attachments/${badId}`]: new Uint8Array(bad),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalidArchive' });
    expect(await count()).toEqual(rowsBefore);
    expect((await readdir(uploads)).sort()).toEqual(filesBefore);
  });

  it('rejects repeated note identifiers in a workspace', async () => {
    const note = { ...blankNote(), version: 1 };
    const response = await importArchive({
      'quickslate.json': strToU8(
        JSON.stringify({
          format: 'quickslate',
          version: 1,
          exportedAt: new Date().toISOString(),
          folders: [],
          notes: [note, note],
          attachments: [],
        }),
      ),
    });
    expect(response.statusCode).toBe(400);
  });

  it('imports an older export with a scratchpad as a normal Inbox note', async () => {
    const now = new Date().toISOString();
    const scratchpad = (content: string) => ({
      ...blankNote(),
      kind: 'scratchpad',
      content,
      version: 3,
      createdAt: now,
      updatedAt: now,
    });
    const marker = `Imported scratch ${randomUUID()}`;
    const response = await importArchive({
      'quickslate.json': strToU8(
        JSON.stringify({
          format: 'quickslate',
          version: 1,
          exportedAt: now,
          folders: [],
          notes: [scratchpad(marker), scratchpad('')],
          attachments: [],
        }),
      ),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ count: 1 });
    const imported = await db.query<{ title: string; folder_id: string | null }>(
      'SELECT title,folder_id FROM notes WHERE content=$1',
      [marker],
    );
    expect(imported.rows).toEqual([{ title: 'Scratchpad', folder_id: null }]);
  });
  const signIn = async (password: string, remoteAddress: string) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin, 'x-quickslate': '1' },
      remoteAddress,
      payload: { username: 'tester', password },
    });
    return {
      status: response.statusCode,
      cookie: response.cookies.map((value) => `${value.name}=${value.value}`).join('; '),
    };
  };
  const sessionStatus = async (session: string) =>
    (await app.inject({ url: '/api/notes', headers: { ...headers(), cookie: session } }))
      .statusCode;

  it('ends every other session on request but keeps the current one', async () => {
    const other = await signIn('correct horse battery staple', '198.51.100.11');
    expect(other.status).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/revoke-others',
          headers: { origin, 'x-quickslate': '1' },
        })
      ).statusCode,
    ).toBe(401);
    expect(await sessionStatus(other.cookie)).toBe(200);
    expect(
      (await app.inject({ method: 'POST', url: '/api/auth/revoke-others', headers: headers() }))
        .statusCode,
    ).toBe(200);
    expect(await sessionStatus(other.cookie)).toBe(401);
    expect(await sessionStatus(cookie)).toBe(200);
  });

  it('rotates the session and ends the others on password change', async () => {
    const original = 'correct horse battery staple';
    const replacement = 'a different long passphrase';
    const change = (current: string, password: string) =>
      app.inject({
        method: 'POST',
        url: '/api/auth/password',
        headers: headers(),
        payload: { current, password },
      });
    const other = await signIn(original, '198.51.100.12');
    expect(other.status).toBe(200);
    const wrong = await change('not the current password', replacement);
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json<{ error: string }>().error).toBe('credentials');
    expect((await change(original, 'too short')).statusCode).toBe(400);
    expect(await sessionStatus(other.cookie)).toBe(200);
    expect((await signIn(original, '198.51.100.13')).status).toBe(200);

    const changedToreplacement = await change(original, replacement);
    expect(changedToreplacement.statusCode).toBe(200);
    expect(await sessionStatus(cookie)).toBe(401);
    cookie = changedToreplacement.cookies.map((value) => value.name + '=' + value.value).join('; ');
    expect(await sessionStatus(cookie)).toBe(200);
    expect(await sessionStatus(other.cookie)).toBe(401);
    expect(await sessionStatus(cookie)).toBe(200);
    expect((await signIn(original, '198.51.100.14')).status).toBe(401);
    expect((await signIn(replacement, '198.51.100.14')).status).toBe(200);
    const changedTooriginal = await change(replacement, original);
    expect(changedTooriginal.statusCode).toBe(200);
    expect(await sessionStatus(cookie)).toBe(401);
    cookie = changedTooriginal.cookies.map((value) => value.name + '=' + value.value).join('; ');
    expect(await sessionStatus(cookie)).toBe(200);
  });

  it('restores a folder with its subfolders and the notes trashed with it only', async () => {
    const parent = randomUUID();
    const child = randomUUID();
    for (const [id, parentId] of [
      [parent, null],
      [child, parent],
    ] as const)
      expect(
        (
          await app.inject({
            method: 'PUT',
            url: `/api/folders/${id}`,
            headers: headers(),
            payload: { name: 'Restore test', parentId, position: 0, deletedAt: null },
          })
        ).statusCode,
      ).toBe(200);
    const saveNote = async (folderId: string, deletedAt: string | null) => {
      const note = blankNote();
      const response = await app.inject({
        method: 'PUT',
        url: `/api/notes/${note.id}`,
        headers: headers(),
        payload: { ...note, folderId, deletedAt, baseVersion: 0, mutationId: randomUUID() },
      });
      expect(response.statusCode).toBe(200);
      return note.id;
    };
    const earlier = await saveNote(child, '2020-01-01T00:00:00.000Z');
    const inParent = await saveNote(parent, null);
    const inChild = await saveNote(child, null);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/folders/${parent}`,
          headers: headers(),
          payload: {
            name: 'Restore test',
            parentId: null,
            position: 0,
            deletedAt: new Date().toISOString(),
          },
        })
      ).statusCode,
    ).toBe(200);
    const trashed = async () =>
      (
        await db.query<{ id: string }>(
          'SELECT id FROM notes WHERE id=ANY($1::uuid[]) AND deleted_at IS NOT NULL ORDER BY id',
          [[earlier, inParent, inChild]],
        )
      ).rows.map((row) => row.id);
    expect(await trashed()).toEqual([earlier, inParent, inChild].sort());

    const restore = (id: string, session = cookie) =>
      app.inject({
        method: 'POST',
        url: `/api/folders/${id}/restore`,
        headers: { ...headers(), cookie: session },
      });
    expect((await restore(randomUUID())).statusCode).toBe(404);
    expect((await restore(parent, '')).statusCode).toBe(401);
    expect((await restore(parent)).statusCode).toBe(200);
    expect(await trashed()).toEqual([earlier]);
    const folders = await db.query<{ id: string }>(
      'SELECT id FROM folders WHERE id=ANY($1::uuid[]) AND deleted_at IS NULL',
      [[parent, child]],
    );
    expect(folders.rows.map((row) => row.id).sort()).toEqual([parent, child].sort());
  });
  it('reports no backup when status.json does not match its schema', async () => {
    const status = () =>
      app.inject({ url: '/api/backup-status', headers: headers() }).then((r) => r.json<unknown>());
    await writeFile(join(uploads, 'status.json'), '{"completedAt": 42}');
    expect(await status()).toMatchObject({ last: null });
    await writeFile(join(uploads, 'status.json'), 'not json');
    expect(await status()).toMatchObject({ last: null });
    await writeFile(
      join(uploads, 'status.json'),
      JSON.stringify({ completedAt: '2026-12-19T08:00:00.000Z', file: 'a.tar.gz' }),
    );
    expect(await status()).toMatchObject({
      last: { completedAt: '2026-12-19T08:00:00.000Z', file: 'a.tar.gz' },
    });
    const file = join(uploads, 'status.json');
    await writeFile(
      file,
      JSON.stringify({ completedAt: new Date(Date.now() - 49 * 3600000).toISOString() }),
    );
    expect(await status()).toMatchObject({ overdue: true });
    await writeFile(file, JSON.stringify({ completedAt: new Date().toISOString() }));
    expect(await status()).toMatchObject({ overdue: false });
    await rm(file);
    expect(await status()).toMatchObject({ overdue: true, last: null });
  });

  it('expires a session left idle for seven days and refreshes active ones hourly', async () => {
    const idle = await signIn('correct horse battery staple', '198.51.100.21');
    const active = await signIn('correct horse battery staple', '198.51.100.22');
    const hash = (session: string) =>
      createHash('sha256')
        .update(session.split('=')[1] ?? '')
        .digest('hex');
    await db.query("UPDATE sessions SET last_seen_at=now() - interval '8 days' WHERE id=$1", [
      hash(idle.cookie),
    ]);
    await db.query("UPDATE sessions SET last_seen_at=now() - interval '2 hours' WHERE id=$1", [
      hash(active.cookie),
    ]);
    expect(await sessionStatus(idle.cookie)).toBe(401);
    expect(await sessionStatus(active.cookie)).toBe(200);
    const seen = await db.query<{ recent: boolean }>(
      "SELECT last_seen_at > now() - interval '1 minute' AS recent FROM sessions WHERE id=$1",
      [hash(active.cookie)],
    );
    expect(seen.rows[0]?.recent).toBe(true);
  });

  it('adds inline tags from imported Markdown, Keep text and QuickSlate exports', async () => {
    const tagsOf = async (title: string) =>
      (
        await db.query<{ tags: string[] }>(
          "SELECT tags FROM notes WHERE user_id=(SELECT id FROM users WHERE username='tester') AND title=$1",
          [title],
        )
      ).rows.map((row) => row.tags);
    const markdown = await importArchive({
      'Inline md.md': strToU8(
        'Plan #inlinework/x and `#notatag`\n\n```\n#fenced\n```\n# Heading #nope',
      ),
    });
    expect(markdown.statusCode).toBe(200);
    expect(await tagsOf('Inline md')).toEqual([['inlinework/x']]);
    const keep = await importArchive({
      'Takeout/Keep/Inline keep.json': strToU8(
        JSON.stringify({
          title: 'Inline keep',
          textContent: 'Buy #inlinegroceries',
          labels: [{ name: 'InlineGroceries' }, { name: 'Home' }],
          userEditedTimestampUsec: 1_600_000_060_000_000,
        }),
      ),
    });
    expect(keep.statusCode).toBe(200);
    expect(await tagsOf('Inline keep')).toEqual([['InlineGroceries', 'Home']]);
    const id = randomUUID();
    await db.query(
      `INSERT INTO notes(id,user_id,title,content,tags) VALUES($1,(SELECT id FROM users WHERE username='tester'),'Inline export','Ship #inlineexport',$2)`,
      [id, ['Other']],
    );
    const exported = await app.inject({ url: '/api/export', headers: headers() });
    await db.query('DELETE FROM notes WHERE id=$1', [id]);
    const restored = await importArchive(unzipSync(new Uint8Array(exported.rawPayload)));
    expect(restored.statusCode).toBe(200);
    expect(await tagsOf('Inline export')).toEqual([['Other', 'inlineexport']]);
    const rows = await db.query<{ name: string }>(
      "SELECT name FROM tags WHERE user_id=(SELECT id FROM users WHERE username='tester') AND name IN ('inlinework/x','Home','inlineexport') ORDER BY name",
    );
    expect(rows.rows.map((row) => row.name)).toEqual(['Home', 'inlineexport', 'inlinework/x']);
  });

  it('replays a compact receipt after later edits', async () => {
    const id = randomUUID();
    const first = randomUUID();
    const put = (version: number) =>
      app.inject({
        method: 'PUT',
        url: '/api/notes/' + id,
        headers: headers(),
        payload: {
          ...blankNote(),
          id,
          content: 'x'.repeat(100000) + version,
          baseVersion: version,
          mutationId: version ? randomUUID() : first,
        },
      });
    const original = await put(0);
    expect(original.statusCode).toBe(200);
    for (let i = 1; i < 60; i++) expect((await put(i)).statusCode).toBe(200);
    const sizes = await db.query<{ bytes: number }>(
      'SELECT sum(pg_column_size(m))::int AS bytes FROM mutations m WHERE $1=ANY(note_ids)',
      [id],
    );
    expect(sizes.rows[0]?.bytes).toBeLessThan(100000);
    expect((await put(0)).json()).toEqual(original.json());
    expect((await db.query('SELECT version FROM notes WHERE id=$1', [id])).rows[0]).toEqual({
      version: 60,
    });
  });

  it('prunes old save records on sign-in and an old replay becomes a conflict copy', async () => {
    const id = randomUUID();
    const first = randomUUID();
    const put = (mutationId: string, content: string, baseVersion: number) =>
      app.inject({
        method: 'PUT',
        url: `/api/notes/${id}`,
        headers: headers(),
        payload: { ...blankNote(), id, content, baseVersion, mutationId },
      });
    expect((await put(first, 'first', 0)).statusCode).toBe(200);
    expect((await put(randomUUID(), 'second', 1)).statusCode).toBe(200);
    expect((await put(first, 'first', 0)).json<SaveResult>().conflict).toBeNull();
    await db.query("UPDATE mutations SET created_at=now() - interval '31 days' WHERE id=$1", [
      first,
    ]);
    expect((await signIn('correct horse battery staple', '203.0.113.90')).status).toBe(200);
    expect((await db.query('SELECT 1 FROM mutations WHERE id=$1', [first])).rowCount).toBe(0);
    expect((await db.query('SELECT 1 FROM mutations WHERE $1=ANY(note_ids)', [id])).rowCount).toBe(
      1,
    );
    const replay = (await put(first, 'first', 0)).json<SaveResult>();
    expect(replay.note.content).toBe('second');
    expect(replay.conflict?.content).toBe('first');
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL enable_seqscan = off');
      const plan = await client.query<{ 'QUERY PLAN': string }>(
        'EXPLAIN DELETE FROM mutations WHERE user_id=$1 AND note_ids && $2::uuid[]',
        [randomUUID(), [id]],
      );
      expect(plan.rows.map((row) => row['QUERY PLAN']).join('\n')).toContain('mutations_note_ids');
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('saves and imports distinct words at the content limit', async () => {
    const content =
      Array.from({ length: 250000 }, (_, i) => String(i).padStart(7, '0')).join(' ') + '!';
    expect(content).toHaveLength(limits.content);
    const id = randomUUID();
    const response = await app.inject({
      method: 'PUT',
      url: '/api/notes/' + id,
      headers: headers(),
      payload: { ...blankNote(), id, content, baseVersion: 0, mutationId: randomUUID() },
    });
    expect(response.statusCode).toBe(200);
    expect((await importArchive({ 'large.md': strToU8(content) })).statusCode).toBe(200);
    expect((await db.query('SELECT id FROM notes WHERE content=$1', [content])).rowCount).toBe(2);
  });

  it('saves a note at the content limit in three-byte characters', async () => {
    const id = randomUUID();
    const response = await app.inject({
      method: 'PUT',
      url: `/api/notes/${id}`,
      headers: headers(),
      payload: {
        ...blankNote(),
        id,
        content: '漢'.repeat(limits.content),
        baseVersion: 0,
        mutationId: randomUUID(),
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<SaveResult>().note.content).toHaveLength(limits.content);
    await db.query('DELETE FROM mutations WHERE $1=ANY(note_ids)', [id]);
    await db.query('DELETE FROM notes WHERE id=$1', [id]);
  });

  describe('behind HTTPS with logging and a health token', () => {
    const secureOrigin = 'https://notes.example.test';
    const healthToken = 'health-check-token-0123456789';
    const lines: string[] = [];
    let secure: FastifyInstance;
    const events = () =>
      lines.map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => line.event);
    const post = (url: string, payload: object, extra: Record<string, string> = {}) =>
      secure.inject({
        method: 'POST',
        url,
        headers: { origin: secureOrigin, 'x-quickslate': '1', ...extra },
        remoteAddress: '192.0.2.40',
        payload,
      });

    beforeAll(async () => {
      secure = await buildApp(
        readConfig({
          NODE_ENV: 'test',
          DATABASE_URL: databaseUrl,
          APP_URL: secureOrigin,
          SETUP_TOKEN: 'test-setup-token-long-enough',
          UPLOAD_DIR: uploads,
          HEALTH_CHECK_TOKEN: healthToken,
        }),
        db,
        false,
        { write: (line) => lines.push(line) },
      );
    });
    afterAll(async () => {
      await secure.close();
    });

    it('names the cookie __Host-quickslate_session and clears it on sign-out', async () => {
      const login = await post('/api/auth/login', {
        username: 'tester',
        password: 'correct horse battery staple',
      });
      expect(login.statusCode).toBe(200);
      const [set] = login.cookies;
      expect(set).toMatchObject({ name: '__Host-quickslate_session', path: '/', secure: true });
      expect(set?.domain).toBeUndefined();
      const session = `${set?.name}=${set?.value}`;
      const logout = await post('/api/auth/logout', {}, { cookie: session });
      expect(logout.statusCode).toBe(200);
      expect(logout.cookies[0]).toMatchObject({ name: '__Host-quickslate_session', secure: true });
      const after = await secure.inject({ url: '/api/notes', headers: { cookie: session } });
      expect(after.statusCode).toBe(401);
    });

    it('logs each kind of auth failure with the client address and no credentials', async () => {
      lines.length = 0;
      await post('/api/auth/login', { username: 'tester', password: 'wrong password here' });
      await post('/api/auth/setup', {
        username: 'tester',
        password: 'another long password',
        token: 'not-the-setup-token-at-all',
      });
      const login = await post('/api/auth/login', {
        username: 'tester',
        password: 'correct horse battery staple',
      });
      const session = login.cookies.map((value) => `${value.name}=${value.value}`).join('; ');
      await post(
        '/api/auth/password',
        { current: 'not my password at all', password: 'a brand new passphrase' },
        { cookie: session },
      );
      for (let attempt = 0; attempt < 10; attempt++)
        await post('/api/auth/login', { username: 'tester', password: 'wrong password here' });
      const seen = events();
      for (const event of [
        'authentication_failed',
        'setup_token_rejected',
        'password_change_failed',
        'auth_rate_limited',
      ])
        expect(seen).toContainEqual(expect.objectContaining({ event, ip: '192.0.2.40' }));
      expect(seen).toContainEqual(
        expect.objectContaining({ event: 'auth_rate_limited', route: '/api/auth/login' }),
      );
      const text = lines.join('\n');
      for (const secret of [
        'wrong password here',
        'correct horse battery staple',
        'not-the-setup-token-at-all',
        'not my password at all',
        'tester',
        login.cookies[0]?.value ?? 'missing',
      ])
        expect(text).not.toContain(secret);
    });

    it('gives the version and checks only to holders of the health token', async () => {
      const health = (authorization?: string) =>
        secure.inject({ url: '/api/health', headers: authorization ? { authorization } : {} });
      for (const authorization of [undefined, 'Bearer wrong-token-0123456789', healthToken]) {
        const response = await health(authorization);
        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ status: 'ok' });
        expect(response.headers['cache-control']).toBe('no-store');
      }
      const detailed = await health(`Bearer ${healthToken}`);
      expect(detailed.json()).toEqual({
        status: 'ok',
        version: expect.stringMatching(/^\d+\.\d+\.\d+$/) as unknown,
        checks: { database: 'up' },
      });
    });
  });

  it('replaces an idle database connection after a disconnect', async () => {
    const pool = createPool(String(databaseUrl));
    try {
      const pid = async () =>
        (await pool.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]?.pid;
      const previous = await pid();
      await db.query('SELECT pg_terminate_backend($1)', [previous]);
      await expect.poll(() => pool.totalCount).toBe(0);
      expect(await pid()).not.toBe(previous);
      expect((await app.inject({ url: '/api/auth/sessions', headers: headers() })).statusCode).toBe(
        200,
      );
    } finally {
      await pool.end();
    }
  });

  it('answers 503 from the health route when the database is unreachable', async () => {
    const unreachable = createPool('postgres://nobody:nothing@127.0.0.1:1/missing_test');
    const down = await buildApp(
      readConfig({
        NODE_ENV: 'test',
        DATABASE_URL: databaseUrl,
        APP_URL: origin,
        SETUP_TOKEN: 'test-setup-token-long-enough',
        UPLOAD_DIR: uploads,
        HEALTH_CHECK_TOKEN: 'health-check-token-0123456789',
      }),
      unreachable,
      false,
    );
    try {
      const anonymous = await down.inject({ url: '/api/health' });
      expect(anonymous.statusCode).toBe(503);
      expect(anonymous.json()).toEqual({ status: 'unavailable' });
      const detailed = await down.inject({
        url: '/api/health',
        headers: { authorization: 'Bearer health-check-token-0123456789' },
      });
      expect(detailed.statusCode).toBe(503);
      expect(detailed.json()).toMatchObject({
        status: 'unavailable',
        checks: { database: 'down' },
      });
    } finally {
      await down.close();
      await unreachable.end();
    }
  });

  it('answers input PostgreSQL cannot store or parse with a client error', async () => {
    const list = (q: string) =>
      app.inject({ url: `/api/notes?q=${encodeURIComponent(q)}`, headers: headers() });
    expect((await list('before:2026-02-30')).statusCode).toBe(200);
    expect((await list('after:0000-01-01')).statusCode).toBe(400);
    expect((await list('null\0character')).statusCode).toBe(400);
    const saved = await app.inject({
      method: 'PUT',
      url: `/api/notes/${randomUUID()}`,
      headers: headers(),
      payload: {
        ...blankNote(),
        content: 'null\0character',
        baseVersion: 0,
        mutationId: randomUUID(),
      },
    });
    expect(saved.statusCode).toBe(400);
  });

  it('rejects an archive whose manifest is not JSON', async () => {
    const boundary = 'brokenboundary';
    const response = await app.inject({
      method: 'POST',
      url: '/api/import',
      headers: { ...headers(), 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="export.zip"\r\nContent-Type: application/zip\r\n\r\n`,
        ),
        zipSync({ 'quickslate.json': strToU8('{"format":') }),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalidArchive' });
  });
});
