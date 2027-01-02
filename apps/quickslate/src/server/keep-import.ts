import { randomUUID } from 'node:crypto';
import { HttpError } from './http-error.js';
import { limits, attachmentPath, attachmentIds } from '../shared/contracts.js';
import { attachmentName, storeAttachment } from './attachments.js';
import type { ImportRun } from './transfer-routes.js';
import { ensureTags, linkAttachments } from './note-service.js';
import { syncInlineTags } from '../shared/inline-tags.js';

import { keepNotes } from '../shared/keep-notes.js';
export { keepNotes } from '../shared/keep-notes.js';

export function prepareKeep(files: ImportRun['files'], limit: number) {
  let total = 0;
  return keepNotes(files).map((note) => {
    const stored = note.attachments.flatMap((path) => {
      const bytes = files[path];
      return bytes ? [{ id: randomUUID(), name: attachmentName(path), bytes }] : [];
    });
    const content = stored.reduce(
      (value, file) => `${value}\n\n![${file.name}](${attachmentPath(file.id)})\n`,
      note.content,
    );
    total += Buffer.byteLength(content) + stored.reduce((sum, file) => sum + file.bytes.length, 0);
    if (content.length > limits.content || total > limit) throw new HttpError(413, 'fileTooLarge');
    return { note, content, stored };
  });
}

/** Stores the notes of a Google Keep Takeout archive; a count of 0 means it was not one. */
export async function importKeep(
  { client, userId, files, written, uploadDir }: ImportRun,
  limit: number,
) {
  const notes = prepareKeep(files, limit);
  for (const { note, content, stored } of notes) {
    const id = randomUUID();
    const tags = syncInlineTags('', content, note.tags);
    await client.query(
      'INSERT INTO notes(id,user_id,title,content,tags,pinned_at,archived_at,deleted_at,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [
        id,
        userId,
        note.title,
        content,
        tags,
        note.pinnedAt,
        note.archivedAt,
        note.deletedAt,
        note.createdAt,
        note.updatedAt,
      ],
    );
    await linkAttachments(client, userId, id, attachmentIds(content));
    await ensureTags(client, userId, tags);
    for (const file of stored)
      await storeAttachment(client, uploadDir, written, {
        ...file,
        userId,
        noteId: id,
        links: [id],
      });
  }
  return { count: notes.length };
}
