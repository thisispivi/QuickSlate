import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Database } from './db.js';
import type { Config } from './config.js';
import type { Attachment } from '../shared/contracts.js';
import { uuid } from '../shared/contracts.js';
import { BACKUP_LOCK, transaction } from './db.js';
import { HttpError, attachmentColumns } from './rows.js';

export function attachmentRoutes(app: FastifyInstance, db: Database, config: Config) {
  app.get('/api/notes/:id/attachments', async (request) => {
    const { id } = z.object({ id: uuid }).parse(request.params);
    const result = await db.query(
      `SELECT ${attachmentColumns} FROM attachments WHERE user_id=$2 AND id IN(SELECT attachment_id FROM attachment_links WHERE note_id=$1) ORDER BY created_at`,
      [id, request.userId],
    );
    return result.rows;
  });

  app.post('/api/notes/:id/attachments', async (request) => {
    const { id: noteId } = z.object({ id: uuid }).parse(request.params);
    const file = await request.file();
    if (!file) throw new HttpError(400, 'fileMissing');
    const data = await file.toBuffer();
    if (file.file.truncated) throw new HttpError(413, 'fileTooLarge');
    const id = randomUUID();
    const detected = await fileTypeFromBuffer(data);
    const mime = detected?.mime ?? 'application/octet-stream';
    const name =
      file.filename
        .split(/[\\/]/)
        .pop()
        ?.split('')
        .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
        .join('')
        .slice(0, 200) || 'attachment';
    const checksum = createHash('sha256').update(data).digest('hex');
    try {
      return await transaction(db, async (client) => {
        const note = await client.query(
          'SELECT id FROM notes WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL FOR UPDATE',
          [noteId, request.userId],
        );
        if (!note.rowCount) throw new HttpError(404, 'notFound');
        await writeFile(join(config.UPLOAD_DIR, id), data, { flag: 'wx' });
        const result = await client.query(
          `INSERT INTO attachments(id,note_id,user_id,name,mime,size,checksum) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${attachmentColumns}`,
          [id, noteId, request.userId, name, mime, data.length, checksum],
        );
        await client.query('INSERT INTO attachment_links(note_id,attachment_id) VALUES($1,$2)', [
          noteId,
          id,
        ]);
        return result.rows[0];
      });
    } catch (error) {
      await unlink(join(config.UPLOAD_DIR, id)).catch(() => undefined);
      throw error;
    }
  });

  app.delete('/api/attachments/:id', async (request) => {
    const { id } = z.object({ id: uuid }).parse(request.params);
    const lock = await db.connect();
    try {
      await lock.query('SELECT pg_advisory_lock_shared($1)', [BACKUP_LOCK]);
      await transaction(db, async (client) => {
        const attachment = await client.query(
          'SELECT id FROM attachments WHERE id=$1 AND user_id=$2 FOR UPDATE',
          [id, request.userId],
        );
        if (!attachment.rowCount) throw new HttpError(404, 'notFound');
        const used = await client.query(
          'SELECT 1 FROM notes WHERE user_id=$1 AND position($2 in content) > 0 LIMIT 1',
          [request.userId, `/api/attachments/${id}`],
        );
        if (used.rowCount) throw new HttpError(409, 'attachmentInUse');
        await client.query('DELETE FROM attachments WHERE id=$1', [id]);
      });
      await unlink(join(config.UPLOAD_DIR, id)).catch(() => undefined);
    } finally {
      await lock.query('SELECT pg_advisory_unlock_shared($1)', [BACKUP_LOCK]);
      lock.release();
    }
    return { ok: true };
  });

  app.get('/api/attachments/:id', async (request, reply) => {
    const { id } = z.object({ id: uuid }).parse(request.params);
    const result = await db.query<Attachment>(
      `SELECT ${attachmentColumns} FROM attachments WHERE id=$1 AND user_id=$2`,
      [id, request.userId],
    );
    const attachment = result.rows[0];
    if (!attachment) throw new HttpError(404, 'notFound');
    const inline = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'].includes(
      attachment.mime,
    );
    reply.header('Content-Type', inline ? attachment.mime : 'application/octet-stream');
    reply.header(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="attachment"; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,
    );
    reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
    return reply.send(createReadStream(join(config.UPLOAD_DIR, id)));
  });
}
