import { FolderIcon, HashIcon } from '@phosphor-icons/react';
import type { Folder } from '../../shared/contracts';
import type { translator } from '../../i18n/context';
import { viewIcons } from './sidebar';
import type { NoteLocation } from './note-location';

/** The list page's title and icon for a view, folder or tag filter, and the folder's ancestors and live subfolders. */
export function viewHeading(
  location: NoteLocation,
  folders: Folder[],
  t: ReturnType<typeof translator>,
) {
  const trail: Folder[] = [];
  for (
    let folder = folders.find((item) => item.id === location.folder);
    folder && !trail.includes(folder);
    folder = folders.find((item) => item.id === folder?.parentId)
  )
    trail.unshift(folder);
  const title = location.folder
    ? (folders.find((folder) => folder.id === location.folder)?.name ?? t('folders'))
    : location.tags?.length
      ? location.tags.map((tag) => `# ${tag}`).join(', ')
      : t(location.view);
  const icon = location.folder
    ? FolderIcon
    : location.tags?.length
      ? HashIcon
      : viewIcons[location.view];
  const subfolders = location.folder
    ? folders.filter((folder) => folder.parentId === location.folder && !folder.deletedAt)
    : [];
  return { trail, title, icon, subfolders };
}
