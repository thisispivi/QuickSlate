import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Database } from './db.js';
import type { Config } from './config.js';
import type { Attachment } from '../shared/contracts.js';
import { attachmentPath, uuid } from '../shared/contracts.js';
import { transaction, withBackupLock } from './db.js';
import { attachmentColumns } from './sql-columns.js';
import { HttpError } from './http-error.js';
import { openAttachment, removeAttachmentFiles, storeAttachment } from './attachments.js';

export function attachmentRoutes(app: FastifyInstance, db: Database, config: Config) {
  app.get('/api/notes/:id/attachments', async (request) => {
    const { id } = z.object({ id: uuid }).parse(request.params);
    const result = await db.query<Attachment>(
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
    const written: string[] = [];
    try {
      return await transaction(db, async (client) => {
        const note = await client.query(
          'SELECT id FROM notes WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL FOR UPDATE',
          [noteId, request.userId],
        );
        if (!note.rowCount) throw new HttpError(404, 'notFound');
        return storeAttachment(client, config.UPLOAD_DIR, written, {
          id: randomUUID(),
          userId: request.userId,
          noteId,
          links: [noteId],
          name: file.filename,
          bytes: data,
        });
      });
    } catch (error) {
      await removeAttachmentFiles(config.UPLOAD_DIR, written);
      throw error;
    }
  });

  app.delete('/api/attachments/:id', async (request) => {
    const { id } = z.object({ id: uuid }).parse(request.params);
    await withBackupLock(db, async (run) => {
      await run(async (client) => {
        const attachment = await client.query(
          'SELECT id FROM attachments WHERE id=$1 AND user_id=$2 FOR UPDATE',
          [id, request.userId],
        );
        if (!attachment.rowCount) throw new HttpError(404, 'notFound');
        const used = await client.query(
          'SELECT 1 FROM notes WHERE user_id=$1 AND position($2 in content) > 0 LIMIT 1',
          [request.userId, attachmentPath(id)],
        );
        if (used.rowCount) throw new HttpError(409, 'attachmentInUse');
        await client.query('DELETE FROM attachments WHERE id=$1', [id]);
      });
      await removeAttachmentFiles(config.UPLOAD_DIR, [id], request.log);
    });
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
    const file = await openAttachment(config.UPLOAD_DIR, id);
    if (!file) throw new HttpError(404, 'notFound');
    const inline = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'].includes(
      attachment.mime,
    );
    reply.header('Content-Type', inline ? attachment.mime : 'application/octet-stream');
    reply.header(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="attachment"; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,
    );
    reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
    return reply.send(file.createReadStream());
  });
}
