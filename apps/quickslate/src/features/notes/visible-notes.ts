import { summarise } from '../../shared/contracts';
import type { Folder, Note, NoteSummary } from '../../shared/contracts';
import type { Location } from './sidebar';

function belongsTo(location: Location, query: string, note: NoteSummary) {
  return (
    note.kind === 'note' &&
    (location.view === 'trash' ? Boolean(note.deletedAt) : !note.deletedAt) &&
    (location.view === 'archive'
      ? Boolean(note.archivedAt)
      : query || location.view === 'trash'
        ? true
        : !note.archivedAt) &&
    (location.view !== 'inbox' || !note.folderId) &&
    (location.view !== 'pinned' || Boolean(note.pinnedAt)) &&
    (!location.folder || note.folderId === location.folder) &&
    (!location.tag || note.tags.includes(location.tag))
  );
}

/**
 * Overlays locally held drafts on a page of server results for the current view.
 * A draft replaces its server row unless the server copy is newer; drafts absent from
 * the server results appear only when they match the view and the plain-text query.
 */
export function visibleNotes(
  rows: NoteSummary[],
  drafts: Iterable<Note>,
  location: Location,
  query: string,
  folders: Folder[],
): NoteSummary[] {
  const notes = new Map(rows.map((note) => [note.id, note]));
  const needle = query.toLocaleLowerCase();
  for (const note of drafts) {
    const server = notes.get(note.id);
    if (server && server.updatedAt > note.updatedAt) continue;
    const summary = summarise(note);
    const folderName = folders.find((folder) => folder.id === note.folderId)?.name ?? '';
    const queryMatch =
      !query ||
      `${note.title} ${note.content} ${note.tags.join(' ')} ${folderName}`
        .toLocaleLowerCase()
        .includes(needle);
    if (belongsTo(location, query, summary) && (server || queryMatch)) notes.set(note.id, summary);
    else notes.delete(note.id);
  }
  return [...notes.values()]
    .filter((note) => belongsTo(location, query, note))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
