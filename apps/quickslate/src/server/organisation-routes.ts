import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Database } from './db.js';
import { transaction } from './db.js';
import { folderSchema, uuid } from '../shared/contracts.js';
import type { Folder } from '../shared/contracts.js';
import { folderColumns, HttpError } from './rows.js';

export function organisationRoutes(app: FastifyInstance, db: Database) {
  app.get('/api/bootstrap', async (request) => {
    const [users, folders, tags, counts, tagCounts] = await Promise.all([
      db.query<{ id: string; username: string }>('SELECT id,username FROM users WHERE id=$1', [
        request.userId,
      ]),
      db.query<Folder>(
        `SELECT ${folderColumns} FROM folders WHERE user_id=$1 ORDER BY position,name`,
        [request.userId],
      ),
      db.query<{ name: string }>('SELECT name FROM tags WHERE user_id=$1 ORDER BY name', [
        request.userId,
      ]),
      db.query<{ id: string; count: number }>(
        'SELECT folder_id AS id,count(*)::int AS count FROM notes WHERE user_id=$1 AND folder_id IS NOT NULL AND deleted_at IS NULL AND archived_at IS NULL GROUP BY folder_id',
        [request.userId],
      ),
      db.query<{ name: string; count: number }>(
        'SELECT tag AS name,count(*)::int AS count FROM notes, unnest(tags) AS tag WHERE user_id=$1 AND deleted_at IS NULL GROUP BY tag',
        [request.userId],
      ),
    ]);
    return {
      user: users.rows[0],
      folders: folders.rows,
      tags: tags.rows.map((tag) => tag.name),
      noteCounts: Object.fromEntries(counts.rows.map((row) => [row.id, row.count])),
      tagCounts: Object.fromEntries(tagCounts.rows.map((row) => [row.name, row.count])),
    };
  });

  app.put('/api/folders/:id', async (request) => {
    const { id } = z.object({ id: uuid }).parse(request.params);
    const input = folderSchema.omit({ id: true }).parse(request.body);
    return transaction(db, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))', [request.userId]);
      await checkParent(client, request.userId, id, input.parentId);
      const result = await client.query<Folder>(
        `INSERT INTO folders(id,user_id,name,parent_id,position,deleted_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,parent_id=EXCLUDED.parent_id,position=EXCLUDED.position,deleted_at=EXCLUDED.deleted_at WHERE folders.user_id=$2 RETURNING ${folderColumns}`,
        [id, request.userId, input.name, input.parentId, input.position, input.deletedAt],
      );
      if (!result.rows[0]) throw new HttpError(404, 'notFound');
      if (input.deletedAt) {
        await client.query(
          'WITH RECURSIVE children AS(SELECT id FROM folders WHERE id=$1 AND user_id=$2 UNION ALL SELECT f.id FROM folders f JOIN children c ON f.parent_id=c.id WHERE f.user_id=$2) UPDATE folders SET deleted_at=$3 WHERE id IN(SELECT id FROM children)',
          [id, request.userId, input.deletedAt],
        );
        await client.query(
          'WITH RECURSIVE children AS(SELECT id FROM folders WHERE id=$1 AND user_id=$2 UNION ALL SELECT f.id FROM folders f JOIN children c ON f.parent_id=c.id WHERE f.user_id=$2) UPDATE notes SET deleted_at=$3,version=version+1,updated_at=now() WHERE user_id=$2 AND folder_id IN(SELECT id FROM children) AND deleted_at IS NULL',
          [id, request.userId, input.deletedAt],
        );
      }
      return result.rows[0];
    });
  });

  app.post('/api/folders/:id/move', async (request) => {
    const { id } = z.object({ id: uuid }).parse(request.params);
    const input = z
      .object({ parentId: uuid.nullable(), index: z.number().int().min(0) })
      .strict()
      .parse(request.body);
    return transaction(db, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))', [request.userId]);
      const folder = await client.query(
        'SELECT id FROM folders WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL FOR UPDATE',
        [id, request.userId],
      );
      if (!folder.rowCount) throw new HttpError(404, 'notFound');
      await checkParent(client, request.userId, id, input.parentId);
      const siblings = await client.query<{ id: string }>(
        'SELECT id FROM folders WHERE user_id=$1 AND parent_id IS NOT DISTINCT FROM $2 AND deleted_at IS NULL AND id<>$3 ORDER BY position,name',
        [request.userId, input.parentId, id],
      );
      const order = siblings.rows.map((row) => row.id);
      order.splice(Math.min(input.index, order.length), 0, id);
      await client.query(
        'UPDATE folders f SET parent_id=$3,position=o.position FROM unnest($2::uuid[]) WITH ORDINALITY AS o(id,position) WHERE f.id=o.id AND f.user_id=$1',
        [request.userId, order, input.parentId],
      );
      return { ok: true };
    });
  });

  app.post('/api/folders/:id/restore', async (request) => {
    const { id } = z.object({ id: uuid }).parse(request.params);
    return transaction(db, async (client) => {
      const folders = await client.query<{ deleted_at: string; parent_id: string | null }>(
        'SELECT deleted_at,parent_id FROM folders WHERE id=$1 AND user_id=$2 FOR UPDATE',
        [id, request.userId],
      );
      const folder = folders.rows[0];
      if (!folder) throw new HttpError(404, 'notFound');
      await client.query(
        'UPDATE folders SET parent_id=NULL WHERE id=$1 AND parent_id IN(SELECT id FROM folders WHERE deleted_at IS NOT NULL)',
        [id],
      );
      await client.query(
        'WITH RECURSIVE children AS(SELECT id FROM folders WHERE id=$1 AND user_id=$2 UNION ALL SELECT f.id FROM folders f JOIN children c ON f.parent_id=c.id WHERE f.user_id=$2) UPDATE notes SET deleted_at=NULL,version=version+1,updated_at=now() WHERE user_id=$2 AND folder_id IN(SELECT id FROM children) AND deleted_at=$3',
        [id, request.userId, folder.deleted_at],
      );
      await client.query(
        'WITH RECURSIVE children AS(SELECT id FROM folders WHERE id=$1 AND user_id=$2 UNION ALL SELECT f.id FROM folders f JOIN children c ON f.parent_id=c.id WHERE f.user_id=$2) UPDATE folders SET deleted_at=NULL WHERE id IN(SELECT id FROM children) AND deleted_at=$3',
        [id, request.userId, folder.deleted_at],
      );
      return { ok: true };
    });
  });

  app.post('/api/tags', async (request) => {
    const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(request.body);
    await db.query('INSERT INTO tags(user_id,name) VALUES($1,$2) ON CONFLICT DO NOTHING', [
      request.userId,
      name,
    ]);
    return { ok: true };
  });

  app.patch('/api/tags', async (request) => {
    const input = z
      .object({
        name: z.string().max(60),
        replacement: z.string().trim().min(1).max(60).nullable(),
      })
      .parse(request.body);
    return transaction(db, async (client) => {
      if (input.replacement)
        await client.query('INSERT INTO tags(user_id,name) VALUES($1,$2) ON CONFLICT DO NOTHING', [
          request.userId,
          input.replacement,
        ]);
      await client.query(
        'UPDATE notes SET tags=ARRAY(SELECT DISTINCT unnest(CASE WHEN $3::text IS NULL THEN array_remove(tags,$2) ELSE array_replace(tags,$2,$3) END)),version=version+1,updated_at=now() WHERE user_id=$1 AND $2=ANY(tags)',
        [request.userId, input.name, input.replacement],
      );
      if (input.replacement !== input.name)
        await client.query('DELETE FROM tags WHERE user_id=$1 AND name=$2', [
          request.userId,
          input.name,
        ]);
      return { ok: true };
    });
  });

  app.post('/api/folders', async (request) => {
    const { name } = z.object({ name: z.string().trim().min(1).max(100) }).parse(request.body);
    const result = await db.query<Folder>(
      `INSERT INTO folders(id,user_id,name) VALUES($1,$2,$3) RETURNING ${folderColumns}`,
      [randomUUID(), request.userId, name],
    );
    return result.rows[0];
  });
}

async function checkParent(
  client: Pick<Database, 'query'>,
  userId: string,
  id: string,
  parentId: string | null,
) {
  if (!parentId) return;
  const parent = await client.query(
    'SELECT id FROM folders WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL',
    [parentId, userId],
  );
  if (!parent.rowCount) throw new HttpError(400, 'folderMissing');
  const cycle = await client.query(
    'WITH RECURSIVE parents AS (SELECT id,parent_id FROM folders WHERE id=$1 AND user_id=$3 UNION ALL SELECT f.id,f.parent_id FROM folders f JOIN parents p ON p.parent_id=f.id WHERE f.user_id=$3) SELECT id FROM parents WHERE id=$2',
    [parentId, id, userId],
  );
  if (id === parentId || cycle.rowCount) throw new HttpError(400, 'folderCycle');
}
