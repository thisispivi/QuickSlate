import { z } from 'zod';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import type { Config } from './config.js';
import type { Database } from './db.js';
import { transaction, withBackupLock } from './db.js';
import { nestedTagMatch, noteColumns, summaryColumns } from './sql-columns.js';
import { HttpError } from './http-error.js';
import { limits, saveNoteSchema, treeBatch, uuid, noteSortSchema } from '../shared/contracts.js';
import type { NoteSummary, Revision } from '../shared/contracts.js';
import { getNote, saveNote } from './note-service.js';
import { deleteUnlinkedAttachments, removeAttachmentFiles } from './attachments.js';

const idParam = z.object({ id: uuid });

const purgeMutations = (client: PoolClient, userId: string, noteIds: string[]) =>
  client.query('DELETE FROM mutations WHERE user_id=$1 AND note_ids && $2::uuid[]', [
    userId,
    noteIds,
  ]);

const orderBy = {
  modified: 'n.updated_at DESC',
  created: 'n.created_at DESC',
  name: "lower(coalesce(nullif(btrim(n.title),''),regexp_replace(left(n.content,200),'^[#>*\\s-]+',''))) ASC",
} as const;

export function noteRoutes(app: FastifyInstance, db: Database, config: Config) {
  const removeUploads = (ids: string[], log: FastifyBaseLogger) =>
    removeAttachmentFiles(config.UPLOAD_DIR, ids, log);

  app.delete('/api/trash', async (request) => {
    z.object({ confirmation: z.literal('DELETE') }).parse(request.body);
    return withBackupLock(db, async (run) => {
      const { ids, files } = await run(async (client) => {
        const attachments = await client.query<{ attachment_id: string }>(
          'SELECT DISTINCT attachment_id FROM attachment_links JOIN notes ON notes.id=attachment_links.note_id WHERE notes.user_id=$1 AND notes.deleted_at IS NOT NULL',
          [request.userId],
        );
        const deleted = await client.query<{ id: string }>(
          'DELETE FROM notes WHERE user_id=$1 AND deleted_at IS NOT NULL RETURNING id',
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
        const removed = await deleteUnlinkedAttachments(
          client,
          request.userId,
          attachments.rows.map(({ attachment_id }) => attachment_id),
        );
        const ids = deleted.rows.map(({ id }) => id);
        await purgeMutations(client, request.userId, ids);
        return { ids, files: removed };
      });
      await removeUploads(files, request.log);
      return { ids };
    });
  });

  const tagSql = `EXISTS(SELECT 1 FROM unnest(n.tags) t WHERE ${nestedTagMatch('t', '?')})`;
  app.get('/api/notes', async (request) => {
    const input = z
      .object({
        view: z.enum(['inbox', 'all', 'pinned', 'recent', 'archive', 'trash']).default('all'),
        q: z.string().max(500).default(''),
        folder: uuid.optional(),
        tag: z
          .union([z.string().max(limits.tag), z.array(z.string().max(limits.tag)).max(10)])
          .optional(),
        scope: z.enum(['all', 'view']).default('all'),
        sort: noteSortSchema.default('modified'),
        offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
      })
      .parse(request.query);
    const searching = Boolean(input.q.trim());
    const scoped = !searching || input.scope === 'view';
    const params: unknown[] = [request.userId];
    const clauses = ['n.user_id=$1'];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      clauses.push(sql.replaceAll('?', `$${params.length}`));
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
    for (const tag of [input.tag ?? []].flat()) add(tagSql, tag);
    const terms = input.q
      .replace(
        /(?:^|\s)(folder|tag|before|after):("[^"]+"|\S+)/g,
        (_match, key: string, value: string) => {
          const clean = value.replace(/^"|"$/g, '');
          if (key === 'folder')
            add(
              'n.folder_id IN (SELECT id FROM folders WHERE user_id=$1 AND lower(name)=lower(?))',
              clean,
            );
          if (key === 'tag') add(tagSql, clean);
          if ((key === 'before' || key === 'after') && z.iso.date().safeParse(clean).success)
            add(`n.updated_at ${key === 'before' ? '<' : '>'} ?::timestamptz`, clean);
          return '';
        },
      )
      .replace(/is:(pinned|archived|trash)/g, '')
      .trim();
    if (terms) {
      const body = /[%_\\]/.test(terms)
        ? 'strpos(lower(n.content),lower(?))>0'
        : "n.search_document @@ websearch_to_tsquery('simple',?) OR (octet_length(n.content)>65536 AND strpos(lower(substr(n.content,greatest(1,65537-char_length(?)))),lower(?))>0)";
      add(
        `(${body} OR strpos(lower(n.title),lower(?))>0 OR EXISTS(SELECT 1 FROM unnest(n.tags) tag WHERE strpos(lower(tag),lower(?))>0) OR n.folder_id IN(SELECT id FROM folders WHERE user_id=$1 AND strpos(lower(name),lower(?))>0))`,
        terms,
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

  app.get('/api/notes/tree', async (request) => {
    const input = z
      .object({
        folder: z
          .union([uuid, z.array(uuid).max(treeBatch)])
          .optional()
          .transform((value) => [value ?? []].flat()),
        inbox: z.enum(['true', 'false']).default('false'),
      })
      .parse(request.query);
    const result = await db.query<NoteSummary & { rank: number }>(
      `SELECT * FROM (SELECT ${summaryColumns}, row_number() OVER (PARTITION BY n.folder_id ORDER BY ${orderBy.name},n.id)::int AS rank FROM notes n WHERE n.user_id=$1 AND n.deleted_at IS NULL AND n.archived_at IS NULL AND (n.folder_id=ANY($2::uuid[]) OR ($3 AND n.folder_id IS NULL))) ranked WHERE rank<=51 ORDER BY rank`,
      [request.userId, input.folder, input.inbox === 'true'],
    );
    const lists: Record<string, { notes: NoteSummary[]; next: number | null }> = {};
    for (const key of [...input.folder, ...(input.inbox === 'true' ? ['inbox'] : [])])
      lists[key] = { notes: [], next: null };
    for (const { rank, ...note } of result.rows) {
      const list = lists[note.folderId ?? 'inbox'];
      if (!list) continue;
      if (rank > 50) list.next = 50;
      else list.notes.push(note);
    }
    return lists;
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
    return transaction(db, (client) =>
      saveNote(client, request.userId, id, input, request.sessionHash),
    );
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
    return withBackupLock(db, async (run) => {
      const files = await run(async (client) => {
        const note = await getNote(client, request.userId, id, true);
        if (!note) throw new HttpError(404, 'notFound');
        if (!note.deletedAt) throw new HttpError(400, 'trashOnly');
        if (note.version !== input.version) throw new HttpError(409, 'versionConflict');
        const attachments = await client.query<{ attachment_id: string }>(
          'SELECT attachment_id FROM attachment_links WHERE note_id=$1',
          [id],
        );
        await client.query('DELETE FROM notes WHERE id=$1 AND user_id=$2', [id, request.userId]);
        const removed = await deleteUnlinkedAttachments(
          client,
          request.userId,
          attachments.rows.map(({ attachment_id }) => attachment_id),
        );
        await purgeMutations(client, request.userId, [id]);
        return removed;
      });
      await removeUploads(files, request.log);
      return { ok: true };
    });
  });
}
