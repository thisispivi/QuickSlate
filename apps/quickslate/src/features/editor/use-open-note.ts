import { useCallback, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Preferences } from '../../shared/contracts';
import { errorKey, useI18n } from '../../i18n/context';
import type { DraftStore } from '../sync/draft-store';
import type { Notify } from '../../components/toast';
import type { PreferenceChange } from '../settings/use-preferences';
import { openTab } from './tabs';
import type { Tabs } from './tabs';

/**
 * Which note is open and whether the editor is showing: opening or creating a note adds its
 * tab, records it among the recent notes and shows the editor; `openCount` counts openings so
 * the folder tree can reveal the note each time.
 */
export function useOpenNote({
  store,
  notify,
  onPreferences,
  historyMode,
  onCreate,
}: {
  store: DraftStore;
  notify: Notify;
  onPreferences: (changes: PreferenceChange) => void;
  historyMode: RefObject<'push' | 'replace'>;
  onCreate: (folderId: string | undefined) => void;
}) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [openCount, setOpenCount] = useState(0);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const created = useRef(onCreate);
  created.current = onCreate;
  const remember = useCallback(
    (id: string) =>
      onPreferences((previous: Preferences) => ({
        lastNote: id,
        recentNotes: [id, ...previous.recentNotes.filter((recent) => recent !== id)].slice(0, 8),
      })),
    [onPreferences],
  );
  const setTabs = useCallback(
    (change: (tabs: Tabs) => Tabs) =>
      onPreferences((previous: Preferences) => ({ tabs: change(previous.tabs) })),
    [onPreferences],
  );
  const openNote = useCallback(
    async (id: string, record = true, permanent = true) => {
      try {
        await store.open(id);
        if (record) historyMode.current = 'push';
        setTabs((tabs) => openTab(tabs, id, permanent, selectedRef.current));
        setSelectedId(id);
        setOpenCount((count) => count + 1);
        setEditing(true);
        remember(id);
        void store.refresh(id);
      } catch (error) {
        notify(t(errorKey(error)), undefined, 'error');
      }
    },
    [store, remember, notify, t, setTabs, historyMode],
  );
  const createIn = useCallback(
    (folderId?: string) => {
      const note = store.create(folderId ? { folderId } : {});
      created.current(folderId);
      setTabs((tabs) => openTab(tabs, note.id, true, selectedRef.current));
      setSelectedId(note.id);
      setEditing(true);
      remember(note.id);
      historyMode.current = 'push';
    },
    [store, remember, setTabs, historyMode],
  );
  const showNote = (id: string) => {
    historyMode.current = 'push';
    setSelectedId(id);
    setEditing(true);
  };
  const closeNote = () => {
    setSelectedId(null);
    setEditing(false);
  };
  return {
    selectedId,
    selectedRef,
    editing,
    setEditing,
    openCount,
    setTabs,
    openNote,
    createIn,
    showNote,
    closeNote,
  };
}
