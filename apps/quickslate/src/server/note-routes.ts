import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import type { Config } from './config.js';
import type { Database } from './db.js';
import { transaction, withBackupLock } from './db.js';
import { noteColumns, summaryColumns, HttpError } from './rows.js';
import { saveNoteSchema, uuid, noteSortSchema } from '../shared/contracts.js';
import type { Note, Revision } from '../shared/contracts.js';
import { getNote, saveNote, recordRevision, insertNote } from './note-service.js';

const idParam = z.object({ id: uuid });

const purgeMutations = (client: PoolClient, userId: string, noteIds: string[]) =>
  client.query(
    "DELETE FROM mutations WHERE user_id=$1 AND (result->'note'->>'id'=ANY($2::text[]) OR result->'conflict'->>'id'=ANY($2::text[]))",
    [userId, noteIds],
  );

const orderBy = {
  modified: 'n.updated_at DESC',
  created: 'n.created_at DESC',
  name: "lower(coalesce(nullif(btrim(n.title),''),regexp_replace(left(n.content,200),'^[#>*\\s-]+',''))) ASC",
} as const;

export function noteRoutes(app: FastifyInstance, db: Database, config: Config) {
  const removeUploads = (ids: string[]) =>
    Promise.all(ids.map((id) => unlink(join(config.UPLOAD_DIR, id)).catch(() => undefined)));

  app.delete('/api/trash', async (request) => {
    z.object({ confirmation: z.literal('DELETE') }).parse(request.body);
    return withBackupLock(db, async () => {
      const { ids, files } = await transaction(db, async (client) => {
        const attachments = await client.query<{ attachment_id: string }>(
          'SELECT DISTINCT attachment_id FROM attachment_links JOIN notes ON notes.id=attachment_links.note_id WHERE notes.user_id=$1 AND notes.kind=$2 AND notes.deleted_at IS NOT NULL',
          [request.userId, 'note'],
        );
        const deleted = await client.query<{ id: string }>(
          "DELETE FROM notes WHERE user_id=$1 AND kind='note' AND deleted_at IS NOT NULL RETURNING id",
          [request.userId],
        );
        await client.query(
          'UPDATE notes SET folder_id=NULL,version=version+1,updated_at=now() WHERE user_id=$1 AND folder_id IN (SELECT id FROM folders WHERE user_id=$1 AND deleted_at IS NOT NULL)',
          [request.userId],
        );
        await client.query(
          'UPDATE folders SET parent_id=NULL WHERE user_id=$1 AND deleted_at IS NULL AND parent_id IN (SELECT id FROM folders WHERE user_id=$1 AND deleted_at IS NOT NULL)',
          [request.userId],
        );
        await client.query('DELETE FROM folders WHERE user_id=$1 AND deleted_at IS NOT NULL', [
          request.userId,
        ]);
        const removed = await client.query<{ id: string }>(
          'DELETE FROM attachments WHERE user_id=$1 AND id=ANY($2::uuid[]) AND NOT EXISTS(SELECT 1 FROM attachment_links WHERE attachment_id=attachments.id) RETURNING id',
          [request.userId, attachments.rows.map(({ attachment_id }) => attachment_id)],
        );
        const ids = deleted.rows.map(({ id }) => id);
        await purgeMutations(client, request.userId, ids);
        return { ids, files: removed.rows.map(({ id }) => id) };
      });
      await removeUploads(files);
      return { ids };
    });
  });

  app.get('/api/notes', async (request) => {
    const input = z
      .object({
        view: z.enum(['inbox', 'all', 'pinned', 'recent', 'archive', 'trash']).default('all'),
        q: z.string().max(500).default(''),
        folder: uuid.optional(),
        tag: z.string().max(60).optional(),
        scope: z.enum(['all', 'view']).default('all'),
        sort: noteSortSchema.default('modified'),
        offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
      })
      .parse(request.query);
    const searching = Boolean(input.q.trim());
    const scoped = !searching || input.scope === 'view';
    const params: unknown[] = [request.userId];
    const clauses = ['n.user_id=$1', "n.kind='note'"];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      clauses.push(sql.replace('?', `$${params.length}`));
    };
    const isTrash = input.view === 'trash' || input.q.includes('is:trash');
    clauses.push(isTrash ? 'n.deleted_at IS NOT NULL' : 'n.deleted_at IS NULL');
    if (input.view === 'archive' || input.q.includes('is:archived'))
      clauses.push('n.archived_at IS NOT NULL');
    else if (input.view !== 'trash') clauses.push('n.archived_at IS NULL');
    if (scoped && input.view === 'inbox') clauses.push('n.folder_id IS NULL');
    if ((scoped && input.view === 'pinned') || input.q.includes('is:pinned'))
      clauses.push('n.pinned_at IS NOT NULL');
    if (scoped && input.folder)
      add(
        searching
          ? 'n.folder_id IN (WITH RECURSIVE tree AS (SELECT id FROM folders WHERE id=? AND user_id=$1 UNION ALL SELECT f.id FROM folders f JOIN tree t ON f.parent_id=t.id WHERE f.user_id=$1) SELECT id FROM tree)'
          : 'n.folder_id=?',
        input.folder,
      );
    if (scoped && input.tag) add('?=ANY(n.tags)', input.tag);
    const terms = input.q
      .replace(
        /(?:^|\s)(folder|tag|before|after):("[^"]+"|\S+)/g,
        (_match, key: string, value: string) => {
          const clean = value.replace(/^"|"$/g, '');
          if (key === 'folder')
            add('n.folder_id IN (SELECT id FROM folders WHERE user_id=$1 AND name ILIKE ?)', clean);
          if (key === 'tag') add('?=ANY(n.tags)', clean);
          if (
            (key === 'before' || key === 'after') &&
            /^\d{4}-\d{2}-\d{2}$/.test(clean) &&
            !Number.isNaN(Date.parse(clean))
          )
            add(`n.updated_at ${key === 'before' ? '<' : '>'} ?::timestamptz`, clean);
          return '';
        },
      )
      .replace(/is:(pinned|archived|trash)/g, '')
      .trim();
    if (terms) {
      params.push(terms);
      const index = params.length;
      clauses.push(
        `(n.search_document @@ websearch_to_tsquery('simple',$${index}) OR n.title ILIKE '%' || $${index} || '%' OR EXISTS(SELECT 1 FROM unnest(n.tags) tag WHERE tag ILIKE '%' || $${index} || '%') OR n.folder_id IN(SELECT id FROM folders WHERE user_id=$1 AND name ILIKE '%' || $${index} || '%'))`,
      );
    }
    params.push(input.offset);
    const result = await db.query(
      `SELECT ${summaryColumns} FROM notes n WHERE ${clauses.join(' AND ')} ORDER BY ${orderBy[input.sort]},n.id LIMIT 51 OFFSET $${params.length}`,
      params,
    );
    return {
      notes: result.rows.slice(0, 50),
      next: result.rows.length > 50 ? input.offset + 50 : null,
    };
  });

  app.get('/api/notes/:id', async (request) => {
    const { id } = idParam.parse(request.params);
    const result = await db.query(`SELECT ${noteColumns} FROM notes WHERE id=$1 AND user_id=$2`, [
      id,
      request.userId,
    ]);
    if (!result.rows[0]) throw new HttpError(404, 'notFound');
    return result.rows[0];
  });

  app.put('/api/notes/:id', async (request) => {
    const { id } = idParam.parse(request.params);
    const input = saveNoteSchema.parse(request.body);
    return transaction(db, (client) => saveNote(client, request.userId, id, input));
  });

  app.post('/api/notes/:id/convert', async (request) => {
    const { id } = idParam.parse(request.params);
    const input = z.object({ version: z.number().int(), mutationId: uuid }).parse(request.body);
    return transaction(db, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        request.userId + input.mutationId,
      ]);
      const replay = await client.query<{ result: { note: Note; scratchpad: Note } }>(
        'SELECT result FROM mutations WHERE id=$1 AND user_id=$2',
        [input.mutationId, request.userId],
      );
      if (replay.rows[0]) return replay.rows[0].result;
      const scratchpad = await getNote(client, request.userId, id, true);
      if (!scratchpad || scratchpad.kind !== 'scratchpad') throw new HttpError(404, 'notFound');
      if (scratchpad.version !== input.version) throw new HttpError(409, 'versionConflict');
      await recordRevision(client, scratchpad);
      const note = await insertNote(client, request.userId, randomUUID(), {
        ...scratchpad,
        baseVersion: 0,
        mutationId: randomUUID(),
      });
      await client.query('UPDATE attachments SET note_id=$2 WHERE note_id=$1', [id, note.id]);
      await client.query(
        'INSERT INTO attachment_links(note_id,attachment_id) SELECT $2,attachment_id FROM attachment_links WHERE note_id=$1 ON CONFLICT DO NOTHING',
        [id, note.id],
      );
      const updated = await client.query<Note>(
        `UPDATE notes SET content='',title='',tags='{}',version=version+1,updated_at=now() WHERE id=$1 RETURNING ${noteColumns}`,
        [id],
      );
      const result = { note, scratchpad: updated.rows[0] };
      await client.query('INSERT INTO mutations(id,user_id,result) VALUES($1,$2,$3)', [
        input.mutationId,
        request.userId,
        JSON.stringify(result),
      ]);
      return result;
    });
  });

  app.get('/api/notes/:id/revisions', async (request) => {
    const { id } = idParam.parse(request.params);
    const query = z
      .object({ offset: z.coerce.number().int().min(0).default(0) })
      .parse(request.query);
    const result = await db.query<Revision>(
      'SELECT r.id,r.note_id AS "noteId",r.title,r.content,r.version,r.created_at AS "createdAt" FROM revisions r JOIN notes n ON n.id=r.note_id WHERE r.note_id=$1 AND n.user_id=$2 ORDER BY r.created_at DESC LIMIT 30 OFFSET $3',
      [id, request.userId, query.offset],
    );
    return result.rows;
  });

  app.delete('/api/notes/:id', async (request) => {
    const { id } = idParam.parse(request.params);
    const input = z
      .object({ confirmation: z.literal('DELETE'), version: z.number().int() })
      .parse(request.body);
    return withBackupLock(db, async () => {
      const files = await transaction(db, async (client) => {
        const note = await getNote(client, request.userId, id, true);
        if (!note) throw new HttpError(404, 'notFound');
        if (!note.deletedAt || note.kind === 'scratchpad') throw new HttpError(400, 'trashOnly');
        if (note.version !== input.version) throw new HttpError(409, 'versionConflict');
        const attachments = await client.query<{ attachment_id: string }>(
          'SELECT attachment_id FROM attachment_links WHERE note_id=$1',
          [id],
        );
        await client.query('DELETE FROM notes WHERE id=$1 AND user_id=$2', [id, request.userId]);
        const removed = await client.query<{ id: string }>(
          'DELETE FROM attachments WHERE user_id=$1 AND id=ANY($2::uuid[]) AND NOT EXISTS(SELECT 1 FROM attachment_links WHERE attachment_id=attachments.id) RETURNING id',
          [request.userId, attachments.rows.map(({ attachment_id }) => attachment_id)],
        );
        await purgeMutations(client, request.userId, [id]);
        return removed.rows.map((row) => row.id);
      });
      await removeUploads(files);
      return { ok: true };
    });
  });
}
