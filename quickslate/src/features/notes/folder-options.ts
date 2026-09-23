import type { Folder } from '../../shared/contracts';

/**
 * Orders folders depth-first with their nesting depth, matching the sidebar tree.
 * Folders whose parent is not included are listed at the top level.
 */
export function folderOptions(folders: Folder[], include: (folder: Folder) => boolean) {
  const shown = folders.filter(include);
  const ids = new Set(shown.map((folder) => folder.id));
  const result: { folder: Folder; depth: number }[] = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const folder of shown)
      if ((folder.parentId && ids.has(folder.parentId) ? folder.parentId : null) === parentId) {
        result.push({ folder, depth });
        visit(folder.id, depth + 1);
      }
  };
  visit(null, 0);
  return result;
}
