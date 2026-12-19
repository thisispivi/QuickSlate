interface FolderLink {
  id: string;
  parentId: string | null;
}

/**
 * The folder `id` followed by its ancestors, nearest first. Stops at a missing parent and at a
 * folder already seen, so a cycle in the data cannot loop. Empty when `id` is not in `folders`.
 */
export function ancestors<T extends FolderLink>(id: string | null | undefined, folders: T[]): T[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const chain: T[] = [];
  const seen = new Set<string>();
  for (let folder = id ? byId.get(id) : undefined; folder && !seen.has(folder.id);) {
    seen.add(folder.id);
    chain.push(folder);
    folder = folder.parentId ? byId.get(folder.parentId) : undefined;
  }
  return chain;
}

/** The ids of folder `id` and every folder below it, at any depth. A cycle cannot loop. */
export function descendants(id: string, folders: FolderLink[]): Set<string> {
  const children = new Map<string, string[]>();
  for (const folder of folders)
    if (folder.parentId)
      children.set(folder.parentId, [...(children.get(folder.parentId) ?? []), folder.id]);
  const ids = new Set([id]);
  for (const current of ids) for (const child of children.get(current) ?? []) ids.add(child);
  return ids;
}
