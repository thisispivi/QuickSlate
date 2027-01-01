import { randomUUID } from 'node:crypto';
import { attachmentPath } from '../shared/contracts.js';
import { attachmentName, storeAttachment } from './attachments.js';
import type { ImportRun } from './transfer-routes.js';
import { ensureTags, linkAttachments } from './note-service.js';
import { syncInlineTags } from '../shared/inline-tags.js';

import { keepNotes } from '../shared/keep-notes.js';
export { keepNotes } from '../shared/keep-notes.js';

/** Stores the notes of a Google Keep Takeout archive; a count of 0 means it was not one. */
export async function importKeep({ client, userId, files, written, uploadDir }: ImportRun) {
  const notes = keepNotes(files);
  for (const note of notes) {
    const id = randomUUID();
    const stored = note.attachments.flatMap((path) => {
      const bytes = files[path];
      return bytes ? [{ id: randomUUID(), name: attachmentName(path), bytes }] : [];
    });
    const content = stored.reduce(
      (value, file) => `${value}\n\n![${file.name}](${attachmentPath(file.id)})\n`,
      note.content,
    );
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
    await linkAttachments(client, userId, id, content);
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
