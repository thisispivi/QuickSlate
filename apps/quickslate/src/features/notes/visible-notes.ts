import { summarise } from '../../shared/contracts';
import type { Folder, Note, NoteSort, NoteSummary } from '../../shared/contracts';
import type { NoteLocation } from './note-location';
import { hasTag } from '../../shared/inline-tags';

/**
 * The name the list sorts by, the same rule as the server's `sort=name`: the trimmed title,
 * otherwise the first 200 characters of the content without leading `#`, `>`, `*`, `-` and
 * whitespace, compared case-insensitively, with the note id breaking ties.
 */
export const sortName = (note: Pick<NoteSummary, 'title' | 'excerpt'>) =>
  (note.title.trim() || note.excerpt.slice(0, 200).replace(/^[#>*\s-]+/, '')).toLowerCase();
const comparators: Record<NoteSort, (a: NoteSummary, b: NoteSummary) => number> = {
  modified: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  created: (a, b) => b.createdAt.localeCompare(a.createdAt),
  name: (a, b) => sortName(a).localeCompare(sortName(b)) || a.id.localeCompare(b.id),
};

function descendants(folderId: string, folders: Folder[]) {
  const ids = new Set([folderId]);
  for (let added = true; added;) {
    added = false;
    for (const folder of folders)
      if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id);
        added = true;
      }
  }
  return ids;
}

function belongsTo(
  location: NoteLocation,
  query: string,
  scoped: boolean,
  folders: Folder[],
  note: NoteSummary,
) {
  const searching = Boolean(query.trim());
  const limited = !searching || scoped;
  const trash = location.view === 'trash' || query.includes('is:trash');
  const archived = location.view === 'archive' || query.includes('is:archived');
  const pinned = (limited && location.view === 'pinned') || query.includes('is:pinned');
  const folderMatch =
    !limited ||
    !location.folder ||
    (searching
      ? descendants(location.folder, folders).has(note.folderId ?? '')
      : note.folderId === location.folder);
  return (
    (trash ? Boolean(note.deletedAt) : !note.deletedAt) &&
    (archived ? Boolean(note.archivedAt) : location.view === 'trash' || !note.archivedAt) &&
    (!limited || location.view !== 'inbox' || !note.folderId) &&
    (!pinned || Boolean(note.pinnedAt)) &&
    folderMatch &&
    (location.tags ?? []).every((tag) => hasTag(note.tags, tag))
  );
}

/**
 * Overlays locally held drafts on a page of server results for the current view.
 * A draft replaces its server row unless the server copy is newer; drafts absent from
 * the server results appear only when they match the view and the plain-text query.
 * A query searches every note unless `scoped` limits it to the current folder, with its
 * subfolders, or tag; the Archive and Trash stay separate places.
 */
export function visibleNotes(
  rows: NoteSummary[],
  drafts: Iterable<Note>,
  location: NoteLocation,
  query: string,
  folders: Folder[],
  scoped = false,
  sort: NoteSort = 'modified',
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
    if (belongsTo(location, query, scoped, folders, summary) && (server || queryMatch))
      notes.set(note.id, summary);
    else notes.delete(note.id);
  }
  return [...notes.values()]
    .filter((note) => belongsTo(location, query, scoped, folders, note))
    .sort(comparators[sort]);
}
