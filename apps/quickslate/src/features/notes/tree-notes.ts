import { summarise } from '../../shared/contracts';
import type { Note, NoteSummary } from '../../shared/contracts';

/**
 * The notes to show under a folder, or under Inbox when `folderId` is null, in the sidebar tree: the rows loaded from the server, with
 * local drafts layered on top unless the server copy is newer. A draft moved to another folder,
 * archived or trashed leaves the folder. Sorted by `title`, ignoring case.
 */
export function folderNotes(
  loaded: NoteSummary[],
  drafts: Iterable<Note>,
  folderId: string | null,
  title: (note: NoteSummary) => string,
  locale: string,
): NoteSummary[] {
  const notes = new Map(loaded.map((note) => [note.id, note]));
  for (const draft of drafts) {
    const server = notes.get(draft.id);
    if (server && server.updatedAt > draft.updatedAt) continue;
    if (draft.folderId === folderId && !draft.deletedAt && !draft.archivedAt)
      notes.set(draft.id, summarise(draft));
    else notes.delete(draft.id);
  }
  return [...notes.values()].sort((a, b) =>
    title(a).localeCompare(title(b), locale, { sensitivity: 'base' }),
  );
}
