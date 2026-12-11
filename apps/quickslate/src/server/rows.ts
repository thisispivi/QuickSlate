import { limits } from '../shared/contracts.js';
export const noteColumns = `id, title, content, folder_id AS "folderId", tags,
  pinned_at AS "pinnedAt", archived_at AS "archivedAt", deleted_at AS "deletedAt",
  version, created_at AS "createdAt", updated_at AS "updatedAt"`;
export const summaryColumns = noteColumns.replace(
  'content,',
  `left(content, ${limits.excerpt}) AS excerpt,`,
);
export const folderColumns = `id, name, parent_id AS "parentId", position, deleted_at AS "deletedAt"`;
export const attachmentColumns = `id, note_id AS "noteId", name, mime, size, checksum, created_at AS "createdAt"`;

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
  ) {
    super(code);
  }
}
