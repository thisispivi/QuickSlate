import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Note, SaveNote, SaveResult } from '../shared/contracts.js';
import { attachmentIds, noteSchema } from '../shared/contracts.js';
import { noteColumns } from './sql-columns.js';
import { HttpError } from './http-error.js';
import { lockScopes } from './db.js';

export async function linkAttachments(
  client: PoolClient,
  userId: string,
  noteId: string,
  content: string,
) {
  const ids = attachmentIds(content);
  if (!ids.length) return;
  await client.query(
    'INSERT INTO attachment_links(note_id,attachment_id) SELECT $1,id FROM attachments WHERE user_id=$2 AND id::text=ANY($3::text[]) ORDER BY id FOR KEY SHARE ON CONFLICT DO NOTHING',
    [noteId, userId, ids],
  );
}

export async function getNote(client: PoolClient, userId: string, id: string, lock = false) {
  const result = await client.query<Note>(
    `SELECT ${noteColumns} FROM notes WHERE id=$1 AND user_id=$2${lock ? ' FOR UPDATE' : ''}`,
    [id, userId],
  );
  return result.rows[0];
}

export async function recordRevision(
  client: PoolClient,
  note: Note,
  sessionId: string | null = null,
) {
  await client.query(
    'INSERT INTO revisions(id,note_id,title,content,version,session_id) VALUES($1,$2,$3,$4,$5,$6)',
    [randomUUID(), note.id, note.title, note.content, note.version, sessionId],
  );
}

async function recordedRecently(client: PoolClient, noteId: string, sessionId: string) {
  const recent = await client.query(
    "SELECT 1 FROM revisions WHERE note_id=$1 AND session_id=$2 AND created_at > now() - interval '10 minutes' LIMIT 1",
    [noteId, sessionId],
  );
  return Boolean(recent.rowCount);
}

async function insertNote(client: PoolClient, userId: string, id: string, input: SaveNote) {
  const result = await client.query<Note>(
    `INSERT INTO notes(id,user_id,title,content,folder_id,tags,pinned_at,archived_at,deleted_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${noteColumns}`,
    [
      id,
      userId,
      input.title,
      input.content,
      input.folderId,
      input.tags,
      input.pinnedAt,
      input.archivedAt,
      input.deletedAt,
    ],
  );
  const note = result.rows[0];
  if (!note) throw new Error('Insert returned no note');
  return note;
}

/** Replays mutation IDs safely and preserves both versions of conflicting edits. */
export async function saveNote(
  client: PoolClient,
  userId: string,
  id: string,
  input: SaveNote,
  sessionId: string,
): Promise<SaveResult> {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,$2))', [
    userId + input.mutationId,
    lockScopes.mutation,
  ]);
  type Receipt = Pick<Note, 'id' | 'createdAt' | 'updatedAt' | 'version'> & { digest: string };
  const digest = () =>
    createHash('sha256')
      .update(JSON.stringify([id, input]))
      .digest('hex');
  const replay = await client.query<{ result: SaveResult | Receipt }>(
    'SELECT result FROM mutations WHERE id=$1 AND user_id=$2',
    [input.mutationId, userId],
  );
  const previous = replay.rows[0]?.result;
  if (previous) {
    if ('note' in previous) return previous;
    if (previous.id !== id || previous.digest !== digest())
      throw new HttpError(409, 'versionConflict');
    return { note: noteSchema.parse({ ...input, ...previous }), conflict: null };
  }
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,$2))', [
    id,
    lockScopes.note,
  ]);
  const existing = await getNote(client, userId, id, true);
  if (input.folderId) {
    const folder = await client.query('SELECT id FROM folders WHERE id=$1 AND user_id=$2', [
      input.folderId,
      userId,
    ]);
    if (!folder.rowCount) throw new HttpError(400, 'folderMissing');
  }
  let result: SaveResult;
  if (!existing && input.baseVersion === 0) {
    const collision = await client.query('SELECT id FROM notes WHERE id=$1', [id]);
    if (collision.rowCount) throw new HttpError(404, 'notFound');
    result = { note: await insertNote(client, userId, id, input), conflict: null };
  } else if (!existing || existing.version !== input.baseVersion) {
    const conflict = await insertNote(client, userId, randomUUID(), {
      ...input,
      archivedAt: null,
      deletedAt: null,
    });
    await recordRevision(client, conflict);
    result = { note: existing ?? conflict, conflict };
  } else {
    if (
      (existing.content !== input.content || existing.title !== input.title) &&
      (input.checkpoint || !(await recordedRecently(client, id, sessionId)))
    )
      await recordRevision(client, existing, sessionId);
    const updated = await client.query<Note>(
      `UPDATE notes SET title=$3,content=$4,folder_id=$5,tags=$6,pinned_at=$7,archived_at=$8,deleted_at=$9,version=version+1,updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING ${noteColumns}`,
      [
        id,
        userId,
        input.title,
        input.content,
        input.folderId,
        input.tags,
        input.pinnedAt,
        input.archivedAt,
        input.deletedAt,
      ],
    );
    const note = updated.rows[0];
    if (!note) throw new HttpError(404, 'notFound');
    result = { note, conflict: null };
  }
  await ensureTags(client, userId, input.tags);
  await linkAttachments(client, userId, (result.conflict ?? result.note).id, input.content);
  await client.query('INSERT INTO mutations(id,user_id,result,note_ids) VALUES($1,$2,$3,$4)', [
    input.mutationId,
    userId,
    JSON.stringify(
      result.conflict
        ? result
        : {
            id: result.note.id,
            version: result.note.version,
            createdAt: result.note.createdAt,
            updatedAt: result.note.updatedAt,
            digest: digest(),
          },
    ),
    [result.note.id, ...(result.conflict ? [result.conflict.id] : [])],
  ]);
  return result;
}

/** Creates the tag rows a note refers to, in one statement. */
export async function ensureTags(client: PoolClient, userId: string, tags: string[]) {
  if (tags.length)
    await client.query(
      'INSERT INTO tags(user_id,name) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING',
      [userId, tags],
    );
}

/**
 * Deletes idempotency records older than 30 days. A save replayed after that is treated as a new
 * save and, being based on an old version, becomes a conflict copy, so nothing is lost.
 */
export async function pruneMutations(db: Pick<PoolClient, 'query'>) {
  const result = await db.query(
    "DELETE FROM mutations WHERE created_at < now() - interval '30 days'",
  );
  return result.rowCount ?? 0;
}
