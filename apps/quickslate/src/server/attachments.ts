import { createHash } from 'node:crypto';
import { open, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import { HttpError } from './http-error.js';
import type { FastifyRequest, FastifyBaseLogger } from 'fastify';
import type { PoolClient } from 'pg';
import type { Attachment } from '../shared/contracts.js';
import { attachmentColumns } from './sql-columns.js';

export async function readUpload(request: FastifyRequest) {
  let upload;
  for await (const file of request.files()) {
    const data = await file.toBuffer();
    if (file.file.truncated) throw new HttpError(413, 'fileTooLarge');
    upload = { filename: file.filename, data };
  }
  if (!upload) throw new HttpError(400, 'fileMissing');
  return upload;
}

/** Drops C0 controls and DEL, strips any directory part and keeps at most 200 characters. */
export function attachmentName(raw: string) {
  return (
    [...(raw.split(/[\\/]/).pop() ?? '')]
      .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
      .join('')
      .slice(0, 200) || 'attachment'
  );
}

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/**
 * Writes the file exclusively (`wx`), adds its id to `written` so the caller can remove it if
 * the transaction fails, inserts the row with the detected MIME type and SHA-256 checksum, and
 * links it to every note in `links`.
 */
export async function storeAttachment(
  client: PoolClient,
  uploadDir: string,
  written: string[],
  file: {
    id: string;
    userId: string;
    noteId: string | null;
    links: string[];
    name: string;
    bytes: Uint8Array;
    createdAt?: string;
  },
) {
  await writeFile(join(uploadDir, file.id), file.bytes, { flag: 'wx' });
  written.push(file.id);
  const mime = (await fileTypeFromBuffer(file.bytes))?.mime ?? 'application/octet-stream';
  const result = await client.query<Attachment>(
    `INSERT INTO attachments(id,user_id,note_id,name,mime,size,checksum,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,coalesce($8::timestamptz,now())) RETURNING ${attachmentColumns}`,
    [
      file.id,
      file.userId,
      file.noteId,
      attachmentName(file.name),
      mime,
      file.bytes.length,
      sha256(file.bytes),
      file.createdAt ?? null,
    ],
  );
  for (const noteId of file.links)
    await client.query('INSERT INTO attachment_links(note_id,attachment_id) VALUES($1,$2)', [
      noteId,
      file.id,
    ]);
  return result.rows[0];
}

/** Deletes the given attachments that no note links to any more and returns their ids. */
export async function deleteUnlinkedAttachments(client: PoolClient, userId: string, ids: string[]) {
  if (!ids.length) return [];
  await client.query(
    'SELECT id FROM attachments WHERE user_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE',
    [userId, ids],
  );
  const removed = await client.query<{ id: string }>(
    'DELETE FROM attachments WHERE user_id=$1 AND id=ANY($2::uuid[]) AND NOT EXISTS(SELECT 1 FROM attachment_links WHERE attachment_id=attachments.id) RETURNING id',
    [userId, ids],
  );
  return removed.rows.map((row) => row.id);
}

/**
 * Deletes stored upload files. A missing file is ignored; any other failure is logged as
 * `upload_unlink_failed` with the attachment id and error code when `log` is given, and
 * never thrown, so callers can run it after their transaction has committed.
 */
export const removeAttachmentFiles = (uploadDir: string, ids: string[], log?: FastifyBaseLogger) =>
  Promise.all(
    ids.map((id) =>
      unlink(join(uploadDir, id)).catch((error: unknown) => {
        const code =
          error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
        if (code !== 'ENOENT') log?.warn({ event: 'upload_unlink_failed', attachmentId: id, code });
      }),
    ),
  );

export async function openAttachment(directory: string, id: string) {
  try {
    return await open(join(directory, id), 'r');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}
