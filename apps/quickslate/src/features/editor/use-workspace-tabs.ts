import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { Preferences } from '../../shared/contracts';
import { errorKey, useI18n } from '../../i18n/context';
import type { DraftStore } from '../sync/draft-store';
import type { Notify } from '../../components/toast';
import type { NoteAction } from './note-panel';
import type { TabStripProps } from './tab-strip';
import { closeTabs, keepTab, moveTab, togglePin } from './tabs';
import type { Tabs } from './tabs';

type Snapshot = ReturnType<DraftStore['getSnapshot']>;

/**
 * The open-note tabs and the side note: tab commands and shortcuts, dropping tabs whose notes
 * are gone or trashed, keeping a preview tab once it is edited, the transient split view, and
 * removing never-saved blank notes that no tab or panel shows any more.
 */
export function useWorkspaceTabs({
  tabs,
  setTabs,
  store,
  snapshot,
  ready,
  selectedId,
  selectedRef,
  openNote,
  onCloseLast,
  wide,
  narrow,
  notify,
  create,
  perform,
  onPreferences,
}: {
  tabs: Tabs;
  setTabs: (change: (tabs: Tabs) => Tabs) => void;
  store: DraftStore;
  snapshot: Snapshot;
  ready: boolean;
  selectedId: string | null;
  selectedRef: RefObject<string | null>;
  openNote: (id: string) => Promise<void>;
  onCloseLast: () => void;
  wide: boolean;
  narrow: boolean;
  notify: Notify;
  create: () => void;
  perform: (action: NoteAction, id?: string | null) => Promise<void>;
  onPreferences: (changes: Partial<Preferences>) => void;
}) {
  const { t } = useI18n();
  const [splitId, setSplitId] = useState<string | null>(null);
  const [draggingTab, setDraggingTab] = useState<string | null>(null);

  const closeTab = (ids: string[]) => {
    const result = closeTabs(tabs, ids, selectedRef.current);
    setTabs(() => result.tabs);
    if (result.next === selectedRef.current) return;
    if (result.next) void openNote(result.next);
    else onCloseLast();
  };
  const tabShortcut = (command: 'closeTab' | 'nextTab' | 'previousTab' | number) => {
    const active = selectedRef.current;
    const index = active ? tabs.open.indexOf(active) : -1;
    if (command === 'closeTab') {
      if (active && index >= 0) closeTab([active]);
      return;
    }
    const count = tabs.open.length;
    if (!count) return;
    const target =
      typeof command === 'number'
        ? tabs.open[command === 9 ? count - 1 : command - 1]
        : tabs.open[(index + (command === 'nextTab' ? 1 : -1) + count) % count];
    if (target) void openNote(target);
  };
  useEffect(() => {
    if (!ready) return;
    const missing = tabs.open.filter((id) => !snapshot.notes.has(id));
    if (missing.length)
      void Promise.all(
        missing.map((id) =>
          store.open(id).then(
            () => null,
            () => id,
          ),
        ),
      ).then((failed) => {
        const gone = failed.filter((id): id is string => id !== null);
        if (gone.length) setTabs((current) => closeTabs(current, gone, null).tabs);
      });
  }, [ready, tabs.open, snapshot.notes, store, setTabs]);
  useEffect(() => {
    const trashed = tabs.open.filter(
      (id) => id !== selectedId && snapshot.notes.get(id)?.deletedAt,
    );
    if (trashed.length) setTabs((current) => closeTabs(current, trashed, null).tabs);
    if (tabs.preview && snapshot.queued.has(tabs.preview)) {
      const preview = tabs.preview;
      setTabs((current) => keepTab(current, preview));
    }
  }, [tabs, selectedId, snapshot.notes, snapshot.queued, setTabs]);
  useEffect(() => {
    for (const note of snapshot.notes.values()) {
      if (note.version !== 0 || snapshot.queued.has(note.id)) continue;
      if (note.id === selectedId || note.id === splitId) continue;
      if (!narrow && tabs.open.includes(note.id)) continue;
      void store.remove(note.id).catch(() => undefined);
    }
  }, [snapshot, selectedId, splitId, tabs.open, narrow, store]);

  const splitNote = wide && splitId ? (snapshot.notes.get(splitId) ?? null) : null;
  function openSplit(id: string) {
    void store
      .open(id)
      .then(() => {
        setSplitId(id);
        if (id === selectedRef.current) {
          const other = tabs.open.find((tab) => tab !== id);
          if (other) void openNote(other);
        }
      })
      .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
  }
  useEffect(() => {
    if (splitNote?.deletedAt) setSplitId(null);
  }, [splitNote?.deletedAt]);
  const dropTab = () => {
    const id = draggingTab;
    setDraggingTab(null);
    if (id) openSplit(id);
  };

  const tabProps: TabStripProps = {
    tabs,
    activeId: selectedId,
    notes: snapshot.notes,
    queued: snapshot.queued,
    onActivate: (id) => void openNote(id),
    onClose: closeTab,
    onPin: (id) => setTabs((current) => togglePin(current, id)),
    onMove: (id, index) => setTabs((current) => moveTab(current, id, index)),
    onKeep: (id) => setTabs((current) => keepTab(current, id)),
    onNew: create,
    onCopyLink: (id) => void perform('copyLink', id),
    onReveal: (id) => {
      onPreferences({ treeNotes: true, sidebarHidden: false });
      void openNote(id);
    },
    onDragTab: setDraggingTab,
    onSplit: wide ? (id) => openSplit(id) : undefined,
  };
  return {
    tabProps,
    tabShortcut,
    splitNote,
    closeSplit: () => setSplitId(null),
    draggingTab: wide ? draggingTab : null,
    dropTab,
  };
}
