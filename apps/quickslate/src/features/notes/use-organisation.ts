import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { z } from 'zod';
import {
  bootstrapSchema,
  folderSchema,
  jsonBodyLimit,
  limits,
  listSchema,
  idsSchema,
  treeBatch,
  treeListSchema,
  tagRemovalSchema,
} from '../../shared/contracts';
import type { Folder, Preferences, TagColour } from '../../shared/contracts';
import { hasTag } from '../../shared/inline-tags';
import { errorKey, useI18n } from '../../i18n/context';
import { api, ApiError, okSchema } from '../sync/api';
import type { DraftStore } from '../sync/draft-store';
import type { Notify } from '../../components/toast';
import type { NoteLocation } from './note-location';

export const bootstrapKey = 'quickslate-bootstrap';

type Bootstrap = z.infer<typeof bootstrapSchema>;
type ListResult = z.infer<typeof listSchema>;

/** The bootstrap saved by the last successful load; an unreadable entry is removed. */
export function loadCachedBootstrap(): Bootstrap | null {
  try {
    return bootstrapSchema.parse(
      JSON.parse(localStorage.getItem(bootstrapKey) ?? 'null') as unknown,
    );
  } catch {
    localStorage.removeItem(bootstrapKey);
    return null;
  }
}

/**
 * Folders, tags and counts from the bootstrap, the folder-tree note cache, and the folder and
 * tag actions that change them. Every change reloads the bootstrap and refreshes the list.
 */
export function useOrganisation({
  initial,
  store,
  notify,
  refresh,
  editors,
  location,
  setLocation,
  saved,
}: {
  initial: Bootstrap;
  store: DraftStore;
  notify: Notify;
  refresh: () => void;
  editors: () => (string | null | undefined)[];
  location: NoteLocation;
  setLocation: Dispatch<SetStateAction<NoteLocation>>;
  saved: boolean;
}) {
  const { t } = useI18n();
  const [data, setData] = useState(initial);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const fail = (error: unknown) => notify(t(errorKey(error)), undefined, 'error');

  const loadOrganisation = useCallback(
    () =>
      api('/bootstrap', bootstrapSchema).then((value) => {
        setData(value);
        localStorage.setItem(bootstrapKey, JSON.stringify(value));
      }),
    [],
  );
  const saveFolder = useCallback(
    (folder: Folder) =>
      api(`/folders/${folder.id}`, folderSchema, { method: 'PUT', body: JSON.stringify(folder) })
        .then(loadOrganisation)
        .then(() => refreshRef.current()),
    [loadOrganisation],
  );
  const loadFolderNotes = useCallback(
    async (folderId: string | null, offset: number) => {
      const key = `tree:${folderId ?? 'inbox'}`;
      const scope: Record<string, string> = folderId
        ? { view: 'all', folder: folderId }
        : { view: 'inbox' };
      try {
        const result = await api(
          `/notes?${new URLSearchParams({ ...scope, sort: 'name', offset: String(offset) })}`,
          listSchema,
        );
        if (!offset) void store.setMetadata(key, result);
        return result;
      } catch (error) {
        const cached = listSchema.safeParse(offset ? null : await store.metadata(key));
        if (cached.success) return cached.data;
        throw error;
      }
    },
    [store],
  );
  const loadTreeNotes = useCallback(
    async (ids: string[]) => {
      const lists: Record<string, ListResult> = {};
      for (let start = 0; start < ids.length; start += treeBatch) {
        const chunk = ids.slice(start, start + treeBatch);
        const query = new URLSearchParams();
        for (const id of chunk) if (id !== 'inbox') query.append('folder', id);
        if (chunk.includes('inbox')) query.set('inbox', 'true');
        try {
          const result = await api(`/notes/tree?${query}`, treeListSchema);
          for (const [id, list] of Object.entries(result)) {
            lists[id] = list;
            void store.setMetadata(`tree:${id}`, list);
          }
        } catch {
          for (const id of chunk) {
            const cached = listSchema.safeParse(await store.metadata(`tree:${id}`));
            if (cached.success) lists[id] = cached.data;
          }
        }
      }
      return lists;
    },
    [store],
  );
  useEffect(() => {
    if (saved) void loadOrganisation().catch(() => undefined);
  }, [saved, loadOrganisation]);
  const reloadOrganisation = useCallback(() => {
    void loadOrganisation()
      .then(() => refreshRef.current())
      .catch(() => undefined);
  }, [loadOrganisation]);
  const afterTagChange = async (ids: string[]) => {
    const visible = new Set(editors());
    await Promise.all(ids.filter((id) => visible.has(id)).map((id) => store.refresh(id)));
    await loadOrganisation().catch(() => undefined);
    refresh();
  };
  const renameTag = async (name: string, replacement: string) => {
    await store.flush();
    try {
      const result = await api('/tags', idsSchema, {
        method: 'PATCH',
        body: JSON.stringify({ name, replacement }),
      });
      await afterTagChange(result.ids);
      if (location.tags)
        setLocation({
          ...location,
          tags: location.tags.map((tag) =>
            hasTag([tag], name) ? `${replacement}${tag.slice(name.length)}` : tag,
          ),
        });
      notify(t('tagRenamed_other', { count: result.ids.length }));
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'tagTooLong')) fail(error);
      throw error;
    }
  };
  const deleteTag = (name: string) => {
    void (async () => {
      await store.flush();
      const removed = await api('/tags', tagRemovalSchema, {
        method: 'DELETE',
        body: JSON.stringify({ name }),
      });
      await afterTagChange(removed.notes.map((note) => note.id));
      if (location.tags?.includes(name))
        setLocation({ ...location, tags: location.tags.filter((tag) => tag !== name) });
      const body = JSON.stringify(removed);
      if (removed.notes.length > limits.tagRestoreNotes || new Blob([body]).size > jsonBodyLimit) {
        notify(t('undoTagTooLarge'), undefined, 'error');
        return;
      }
      notify(t('tagDeleted', { name }), () => {
        void api('/tags/restore', idsSchema, {
          method: 'POST',
          body,
        })
          .then((result) => afterTagChange(result.ids))
          .catch((error: unknown) => {
            if (error instanceof ApiError && error.status === 413)
              notify(t('undoTagTooLarge'), undefined, 'error');
            else fail(error);
          });
      });
    })().catch(fail);
  };
  const colourTag = (name: string, colour: TagColour | null) =>
    api('/tags/colour', okSchema, { method: 'PUT', body: JSON.stringify({ name, colour }) })
      .then(reloadOrganisation)
      .catch((error: unknown) => {
        fail(error);
        throw error;
      });
  const restoreFolder = (id: string) =>
    api(`/folders/${id}/restore`, okSchema, { method: 'POST', body: '{}' });
  const trashFolder = (folder: Folder) => {
    void saveFolder({ ...folder, deletedAt: new Date().toISOString() })
      .then(() =>
        notify(t('folderTrashed'), () => {
          void restoreFolder(folder.id).then(reloadOrganisation).catch(fail);
        }),
      )
      .catch(fail);
  };
  const restoreTrashedFolder = (id: string) => {
    void restoreFolder(id)
      .then(() => {
        reloadOrganisation();
        notify(t('folderRestored'));
      })
      .catch(fail);
  };
  const reorderFolder = (id: string, parentId: string | null, index: number) =>
    api(`/folders/${id}/move`, okSchema, {
      method: 'POST',
      body: JSON.stringify({ parentId, index }),
    })
      .then(loadOrganisation)
      .then(() => refreshRef.current())
      .catch(fail);
  const dropFolder = (id: string, parentId: string | null) => {
    const folder = data.folders.find((folder) => folder.id === id);
    if (folder)
      void api(`/folders/${id}`, folderSchema, {
        method: 'PUT',
        body: JSON.stringify({ ...folder, parentId }),
      })
        .then(reloadOrganisation)
        .catch(fail);
  };
  const tagCounts = {
    ...Object.fromEntries(data.tags.map((tag) => [tag, 0])),
    ...data.tagCounts,
  };
  const tagTree = (
    preferences: Preferences,
    onPreferences: (changes: Partial<Preferences>) => void,
  ) => ({
    tags: Object.keys(tagCounts),
    counts: tagCounts,
    colours: data.tagColours,
    collapsed: preferences.tagsCollapsed,
    sort: preferences.tagSort,
    onToggle: () => onPreferences({ tagsCollapsed: !preferences.tagsCollapsed }),
    onSort: () => onPreferences({ tagSort: preferences.tagSort === 'count' ? 'name' : 'count' }),
    onRename: renameTag,
    onDelete: deleteTag,
    onColour: colourTag,
  });
  return {
    data,
    tagCounts,
    tagTree,
    loadOrganisation,
    reloadOrganisation,
    saveFolder,
    loadFolderNotes,
    loadTreeNotes,
    renameTag,
    deleteTag,
    colourTag,
    trashFolder,
    restoreTrashedFolder,
    reorderFolder,
    dropFolder,
  };
}
