import { HttpError } from './http-error.js';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import type { Database } from './db.js';
import { lockScopes, transaction } from './db.js';
import { nestedTagMatch, noteColumns } from './sql-columns.js';
import { recordRevision } from './note-service.js';
import { renameTag } from '../shared/inline-tags.js';
import { limits, tagColourSchema, uuid } from '../shared/contracts.js';
import type { Note } from '../shared/contracts.js';

const tagName = z.string().trim().min(1).max(limits.tag);

async function rewrite(client: PoolClient, userId: string, from: string, to: string | null) {
  const candidates = await client.query<Note>(
    `SELECT ${noteColumns} FROM notes WHERE user_id=$1 AND (EXISTS(SELECT 1 FROM unnest(tags) t WHERE ${nestedTagMatch('t', '$2')}) OR strpos(lower(content),'#'||lower($2))>0) ORDER BY id FOR UPDATE`,
    [userId, from],
  );
  const before: { id: string; version: number; tags: string[]; content: string }[] = [];
  for (const note of candidates.rows) {
    const next = renameTag(note, from, to);
    const long = next.tags.find((name) => name.length > limits.tag);
    if (long) throw new HttpError(400, 'tagTooLong', long);
    if (next.content.length > limits.content) throw new HttpError(400, 'validation');
    const same =
      next.content === note.content &&
      next.tags.length === note.tags.length &&
      next.tags.every((name, index) => name === note.tags[index]);
    if (same) continue;
    if (next.content !== note.content) await recordRevision(client, note);
    await client.query(
      'UPDATE notes SET tags=$3,content=$4,version=version+1,updated_at=now() WHERE id=$1 AND user_id=$2',
      [note.id, userId, next.tags, next.content],
    );
    before.push({ id: note.id, version: note.version + 1, tags: note.tags, content: note.content });
  }
  return before;
}

export function tagRoutes(app: FastifyInstance, db: Database) {
  app.patch('/api/tags', async (request) => {
    const input = z.strictObject({ name: tagName, replacement: tagName }).parse(request.body);
    return transaction(db, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,$2))', [
        request.userId,
        lockScopes.tags,
      ]);
      const names = await client.query<{ name: string; colour: string | null }>(
        `SELECT name,colour FROM tags WHERE user_id=$1 AND ${nestedTagMatch('name', '$2')}`,
        [request.userId, input.name],
      );
      for (const row of names.rows) {
        const next = `${input.replacement}${row.name.slice(input.name.length)}`;
        if (next.length > limits.tag) throw new HttpError(400, 'tagTooLong', next);
        await client.query(
          'INSERT INTO tags(user_id,name,colour) VALUES($1,$2,$3) ON CONFLICT(user_id,name) DO UPDATE SET colour=COALESCE(tags.colour,EXCLUDED.colour)',
          [request.userId, next, row.colour],
        );
        if (next !== row.name)
          await client.query('DELETE FROM tags WHERE user_id=$1 AND name=$2', [
            request.userId,
            row.name,
          ]);
      }
      const changed = await rewrite(client, request.userId, input.name, input.replacement);
      return { ids: changed.map((note) => note.id) };
    });
  });

  app.delete('/api/tags', async (request) => {
    const input = z.strictObject({ name: tagName }).parse(request.body);
    return transaction(db, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,$2))', [
        request.userId,
        lockScopes.tags,
      ]);
      const removed = await client.query<{ colour: string | null }>(
        'DELETE FROM tags WHERE user_id=$1 AND lower(name)=lower($2) RETURNING colour',
        [request.userId, input.name],
      );
      const notes = await rewrite(client, request.userId, input.name, null);
      return { name: input.name, colour: removed.rows[0]?.colour ?? null, notes };
    });
  });

  app.post('/api/tags/restore', async (request) => {
    const input = z
      .strictObject({
        name: tagName,
        colour: tagColourSchema.nullable(),
        notes: z
          .array(
            z.strictObject({
              id: uuid,
              version: z.number().int().positive(),
              tags: z.array(tagName).max(limits.tags),
              content: z.string().max(limits.content),
            }),
          )
          .max(limits.tagRestoreNotes),
      })
      .parse(request.body);
    return transaction(db, async (client) => {
      await client.query(
        'INSERT INTO tags(user_id,name,colour) VALUES($1,$2,$3) ON CONFLICT(user_id,name) DO UPDATE SET colour=COALESCE(tags.colour,EXCLUDED.colour)',
        [request.userId, input.name, input.colour],
      );
      const ids: string[] = [];
      for (const entry of input.notes) {
        const current = await client.query<Note>(
          `SELECT ${noteColumns} FROM notes WHERE id=$1 AND user_id=$2 FOR UPDATE`,
          [entry.id, request.userId],
        );
        const note = current.rows[0];
        if (!note || note.version !== entry.version) continue;
        if (note.content !== entry.content) await recordRevision(client, note);
        await client.query(
          'UPDATE notes SET tags=$3,content=$4,version=version+1,updated_at=now() WHERE id=$1 AND user_id=$2',
          [entry.id, request.userId, entry.tags, entry.content],
        );
        ids.push(entry.id);
      }
      return { ids };
    });
  });

  app.put('/api/tags/colour', async (request) => {
    const input = z
      .strictObject({ name: tagName, colour: tagColourSchema.nullable() })
      .parse(request.body);
    await db.query(
      'INSERT INTO tags(user_id,name,colour) VALUES($1,$2,$3) ON CONFLICT(user_id,name) DO UPDATE SET colour=EXCLUDED.colour',
      [request.userId, input.name, input.colour],
    );
    return { ok: true };
  });
}
