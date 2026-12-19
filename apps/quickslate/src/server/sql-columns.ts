import { limits } from '../shared/contracts.js';
export const noteColumns = `id, title, content, folder_id AS "folderId", tags,
  pinned_at AS "pinnedAt", archived_at AS "archivedAt", deleted_at AS "deletedAt",
  version, created_at AS "createdAt", updated_at AS "updatedAt"`;
export const summaryColumns = noteColumns.replace(
  'content,',
  `left(content, ${limits.excerpt}) AS excerpt,`,
);
export const folderColumns = `id, name, parent_id AS "parentId", position, deleted_at AS "deletedAt"`;
/** Matches tag `param` and the tags nested under it (`work` matches `work` and `work/x`), ignoring case. */
export const nestedTagMatch = (column: string, param: string) =>
  `(lower(${column})=lower(${param}) OR left(lower(${column}),length(${param})+1)=lower(${param})||'/')`;
export const attachmentColumns = `id, note_id AS "noteId", name, mime, size, checksum, created_at AS "createdAt"`;
