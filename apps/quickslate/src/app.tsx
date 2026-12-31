import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { z } from 'zod';
import { SidebarSimpleIcon } from '@phosphor-icons/react';
import { bootstrapSchema, noteTitle } from './shared/contracts';
import type { Preferences, Folder } from './shared/contracts';
import { LocaleContext, useI18n, errorKey } from './i18n/context';
import { api, ApiError } from './features/sync/api';
import { createDraftStore } from './features/sync/draft-store';
import { Login } from './features/auth/login';
import { ConnectionScreen } from './features/auth/connection-screen';
import { Sidebar } from './features/notes/sidebar';
import { SidebarResizer } from './features/notes/sidebar-resizer';
import type { NoteLocation } from './features/notes/note-location';
import { NoteList } from './features/notes/note-list';
import { MoveFolderDialog } from './features/notes/organisation-dialogs';
import { NotePanel } from './features/editor/note-panel';

import { usePreferences } from './features/settings/use-preferences';
import type { PreferenceChange } from './features/settings/use-preferences';
import { CommandPalette } from './features/workspace/command-palette';
import { BulkDialog } from './features/notes/bulk-dialog';
import { ShortcutsDialog } from './features/workspace/shortcuts-dialog';
import { useGlobalShortcuts } from './features/workspace/use-global-shortcuts';
import { ShortcutContext, resolveBindings } from './features/workspace/shortcuts';
import { useNoteList } from './features/notes/use-note-list';
import { visibleNotes } from './features/notes/visible-notes';
import { Tooltip } from './components/tooltip';
import { ToastRegion, useToast } from './components/toast';
import { useMediaQuery } from './components/use-media-query';
import { OpenTabsButton, SplitDrop, TabStrip } from './features/editor/tab-strip';
import { signOut } from './features/auth/sign-out';
import { viewHeading } from './features/notes/view-heading';
import { useOpenNote } from './features/editor/use-open-note';
import { useWorkspaceTabs } from './features/editor/use-workspace-tabs';
import {
  bootstrapKey,
  loadCachedBootstrap,
  useOrganisation,
} from './features/notes/use-organisation';
import { useNoteActions } from './features/notes/use-note-actions';
import { useDrawer } from './features/workspace/use-drawer';
import { useMobileViewport } from './features/workspace/use-mobile-viewport';
import { useStartup, useUrlSync } from './features/workspace/use-url-sync';
import {
  searchNotes,
  switcherItems,
  workspaceCommands,
} from './features/workspace/workspace-commands';
import { WorkspaceDialogs } from './features/workspace/workspace-dialogs';
import { MobileBottomNav, SkipLinks, SyncBanner } from './features/workspace/workspace-chrome';

type Bootstrap = z.infer<typeof bootstrapSchema>;

const SettingsDialog = lazy(() =>
  import('./features/settings/settings-dialog').then((module) => ({
    default: module.SettingsDialog,
  })),
);

export default function App() {
  const [preferences, onPreferences] = usePreferences();
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [auth, setAuth] = useState<'loading' | 'setup' | 'login' | 'offline'>('loading');
  const load = useCallback(async () => {
    try {
      const data = await api('/bootstrap', bootstrapSchema);
      localStorage.setItem(bootstrapKey, JSON.stringify(data));
      setBootstrap(data);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        const status = await api('/auth/status', z.object({ setupRequired: z.boolean() }));
        setAuth(status.setupRequired ? 'setup' : 'login');
        return;
      }
      const cached = loadCachedBootstrap();
      if (cached) setBootstrap(cached);
      else setAuth('offline');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)');
  const theme =
    preferences.theme === 'system' ? (systemDark ? 'dark' : 'light') : preferences.theme;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = preferences.locale;
    const colour = getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colour);
  }, [theme, preferences.locale]);
  const bindings = useMemo(() => resolveBindings(preferences.shortcuts), [preferences.shortcuts]);
  return (
    <LocaleContext.Provider value={preferences.locale}>
      <ShortcutContext.Provider value={bindings}>
        <Tooltip />
        {bootstrap ? (
          <Workspace
            key={bootstrap.user.id}
            initial={bootstrap}
            preferences={preferences}
            dark={theme === 'dark'}
            onPreferences={onPreferences}
            onLoggedOut={() => {
              setBootstrap(null);
              setAuth('login');
            }}
          />
        ) : auth === 'setup' || auth === 'login' ? (
          <Login
            setup={auth === 'setup'}
            onLogin={() => {
              void load();
            }}
          />
        ) : (
          <ConnectionScreen
            offline={auth === 'offline'}
            retry={() => {
              void load();
            }}
          />
        )}
      </ShortcutContext.Provider>
    </LocaleContext.Provider>
  );
}

function Workspace({
  initial,
  preferences,
  dark,
  onPreferences,
  onLoggedOut,
}: {
  initial: Bootstrap;
  preferences: Preferences;
  dark: boolean;
  onPreferences: (changes: PreferenceChange) => void;
  onLoggedOut: () => void;
}) {
  const { t } = useI18n();
  const bindings = useContext(ShortcutContext);
  const [store] = useState(() => createDraftStore(initial.user.id));
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [ready, setReady] = useState(false);
  const [location, setLocation] = useState<NoteLocation>({ view: 'inbox' });
  const [query, setQuery] = useState('');
  const [scopedTo, setScopedTo] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [movingFolder, setMovingFolder] = useState<Folder | null>(null);
  const [shared, setShared] = useState<string | null>(null);
  const [clearingTrash, setClearingTrash] = useState(false);
  const [selected, setSelected] = useState(new Set<string>());
  const { toast, notify, dismiss } = useToast();
  const fail = (error: unknown) => notify(t(errorKey(error)), undefined, 'error');
  const historyMode = useRef<'push' | 'replace'>('replace');
  const { selectedId, selectedRef, editing, setEditing, openCount, setTabs, ...opening } =
    useOpenNote({
      store,
      notify,
      onPreferences,
      historyMode,
      onCreate: (folderId) => {
        if (!folderId) setLocation({ view: 'inbox' });
        setQuery('');
        setMobileNav(false);
      },
    });
  const { openNote, createIn, closeNote } = opening;
  const organisation = useOrganisation({
    initial,
    store,
    notify,
    refresh: () => refresh(),
    editors: () => [selectedId, tabs.splitNote?.id],
    location,
    setLocation,
    saved: snapshot.status === 'saved',
  });
  const { data, loadOrganisation, reloadOrganisation, tagCounts } = organisation;
  const locationKey = `${location.view}:${location.folder ?? ''}`;
  const scopeName = location.folder
    ? data.folders.find((folder) => folder.id === location.folder)?.name
    : undefined;
  const scoped = Boolean(scopeName) && scopedTo === locationKey;
  const { rows, next, loading, retry, refreshCount, refresh, reset, loadMore } = useNoteList({
    ready,
    location,
    query,
    scoped,
    sort: preferences.sort,
    onPoll: () => {
      void loadOrganisation().catch(() => undefined);
      if (selectedId) void store.refresh(selectedId);
    },
  });
  const selectedNote = selectedId ? (snapshot.notes.get(selectedId) ?? null) : null;
  const narrow = useMediaQuery('(max-width: 768px)');
  useMobileViewport(narrow);
  const wide = useMediaQuery('(min-width: 1280px)');
  const compact = preferences.sidebarHidden && !narrow;
  const [peek, setPeek] = useState(false);
  useDrawer({ compact, peek, setPeek, mobileNav, setMobileNav });
  const create = useCallback(() => createIn(location.folder), [createIn, location.folder]);
  const search = useCallback(
    (text: string) => searchNotes(text, t, (id) => void openNote(id)),
    [openNote, t],
  );
  const filterTags = useCallback((tags: string[]) => {
    historyMode.current = 'push';
    setLocation((current) => {
      const next = { ...current };
      delete next.tags;
      return tags.length ? { ...next, tags } : next;
    });
    setSelected(new Set());
  }, []);
  const navigate = useCallback(
    (value: NoteLocation) => {
      historyMode.current = 'push';
      setLocation(value);
      setQuery('');
      setSelected(new Set());
      setMobileNav(false);
      setEditing(false);
    },
    [setEditing],
  );
  const restored = useStartup({
    store,
    lastNote: preferences.lastNote,
    openNote,
    notify,
    onReady: () => setReady(true),
    onShared: setShared,
    onLocation: setLocation,
  });
  useUrlSync({
    ready,
    location,
    selectedId,
    historyMode,
    onPopState: (next, note) => {
      setLocation(next);
      setQuery('');
      setSelected(new Set());
      setMobileNav(false);
      if (note) void openNote(note, false);
      else closeNote();
    },
  });
  const lastConflict = useRef(0);
  useEffect(() => {
    if (snapshot.conflicts > lastConflict.current) {
      notify(t('conflictNotice'), undefined, 'error');
      lastConflict.current = snapshot.conflicts;
      refresh();
    }
  }, [snapshot.conflicts, notify, refresh, t]);
  const previousPending = useRef(snapshot.pending);
  useEffect(() => {
    if (snapshot.pending < previousPending.current) refresh();
    previousPending.current = snapshot.pending;
  }, [snapshot.pending, refresh]);
  const overlay = snapshot.status === 'offline' || retry ? undefined : snapshot.queued;
  const visible = useMemo(
    () =>
      visibleNotes(
        rows,
        snapshot.notes.values(),
        location,
        query,
        data.folders,
        scoped,
        preferences.sort,
        overlay,
      ),
    [rows, overlay, snapshot.notes, location, query, data.folders, scoped, preferences.sort],
  );
  const actions = useNoteActions({
    store,
    notify,
    openNote,
    selectedId,
    selected,
    setSelected,
  });
  const { perform } = actions;
  const tabs = useWorkspaceTabs({
    tabs: preferences.tabs,
    setTabs,
    store,
    snapshot,
    ready,
    selectedId,
    selectedRef,
    openNote,
    onCloseLast: () => {
      historyMode.current = 'push';
      closeNote();
    },
    wide,
    narrow,
    notify,
    create,
    perform,
    onPreferences,
  });
  const commands = workspaceCommands({
    t,
    dark,
    mode: preferences.mode,
    selectedNote,
    onPreferences,
    create,
    openSettings: () => setSettings(true),
    openShortcuts: () => setShortcuts(true),
    perform: (action) => perform(action),
    organise: actions.organise,
  });
  const command = (id: string) => () => commands.find((item) => item.id === id)?.run();
  useGlobalShortcuts(bindings, {
    commands: () => setCommandsOpen((open) => !open),
    newNote: () => create(),
    search: () => setCommandsOpen(true),
    closeTab: () => tabs.tabShortcut('closeTab'),
    nextTab: () => tabs.tabShortcut('nextTab'),
    previousTab: () => tabs.tabShortcut('previousTab'),
    jumpTab: (event) => tabs.tabShortcut(Number(event.code.slice(5))),
    shortcuts: () => setShortcuts(true),
    toggleEditor: command('mode'),
    pinNote: command('pin'),
    settings: command('settings'),
    compact: () => onPreferences({ sidebarHidden: !preferences.sidebarHidden }),
  });
  const heading = viewHeading(location, data.folders, t);
  const pageName = editing && selectedNote ? noteTitle(selectedNote, t('untitled')) : heading.title;
  useEffect(() => {
    document.title = pageName + ' – QuickSlate';
    return () => {
      document.title = 'QuickSlate';
    };
  }, [pageName]);
  const keyboardRow = useRef<string | null>(null);
  useEffect(() => {
    const id = keyboardRow.current;
    if (!id) return;
    if (editing && id === selectedId) {
      document.querySelector<HTMLElement>('.editor-panel .note-title')?.focus();
    } else {
      keyboardRow.current = null;
      if (!editing) document.querySelector<HTMLElement>(`.note-list [data-note="${id}"]`)?.focus();
    }
  }, [editing, selectedId]);
  const listTab = { label: heading.title, icon: heading.icon, onShow: () => setEditing(false) };
  const panelProps = {
    store,
    status: snapshot.status,
    folders: data.folders,
    tagCounts,
    tagColours: data.tagColours,
    preferences,
    dark,
    onPreferences,
    onNew: create,
    notify,
  };
  return (
    <div
      className={`workspace ${mobileNav ? 'nav-open' : ''} ${editing ? 'editing-note' : ''} ${preferences.sidebarHidden ? 'sidebar-hidden' : ''} ${compact && peek ? 'peek' : ''}`}
    >
      <SkipLinks
        editorTarget={!restored ? null : selectedId ? 'note' : 'search'}
        onShowList={() => setEditing(false)}
        onShowEditor={() => {
          if (selectedId) setEditing(true);
        }}
      />
      {mobileNav && (
        <button
          className="nav-backdrop"
          aria-label={t('close')}
          tabIndex={-1}
          onClick={() => setMobileNav(false)}
        />
      )}
      <Sidebar
        inert={narrow && !mobileNav}
        resizer={
          !narrow &&
          !preferences.sidebarHidden && (
            <SidebarResizer
              width={preferences.sidebarWidth}
              onChange={(sidebarWidth) => onPreferences({ sidebarWidth })}
            />
          )
        }
        location={location}
        folders={data.folders}
        noteCounts={data.noteCounts}
        tagTree={organisation.tagTree(preferences, onPreferences)}
        collapsed={preferences.collapsedFolders}
        onCollapse={(id) =>
          onPreferences({
            collapsedFolders: preferences.collapsedFolders.includes(id)
              ? preferences.collapsedFolders.filter((value) => value !== id)
              : [...preferences.collapsedFolders, id],
          })
        }
        onNavigate={navigate}
        onNew={create}
        onSaveFolder={organisation.saveFolder}
        onTrashFolder={organisation.trashFolder}
        onMoveFolder={(folder) => {
          setMobileNav(false);
          setMovingFolder(folder);
        }}
        onNewNoteIn={createIn}
        noteTree={{
          showNotes: preferences.treeNotes,
          onToggleNotes: () => onPreferences({ treeNotes: !preferences.treeNotes }),
          drafts: snapshot.notes,
          selectedNoteId: selectedId,
          openCount,
          refreshKey: refreshCount,
          loadNotes: organisation.loadFolderNotes,
          loadTree: organisation.loadTreeNotes,
          onOpenNote: (id, permanent) => void openNote(id, true, permanent ?? false),
          onNoteAction: (action, id) => {
            if (action === 'move') actions.organise('move', id);
            else void perform(action, id);
          },
          onRenameNote: actions.rename,
        }}
        onReorderFolder={organisation.reorderFolder}
        onSettings={() => {
          setMobileNav(false);
          setSettings(true);
        }}
        onCommands={() => {
          setMobileNav(false);
          setCommandsOpen(true);
        }}
        onFilter={filterTags}
        onHide={() => {
          setMobileNav(false);
          onPreferences({ sidebarHidden: true });
        }}
        onClose={() => setMobileNav(false)}
        onDrop={(kind, id, folderId) => {
          if (kind === 'note') actions.moveTo(id, folderId);
          if (kind === 'folder') organisation.dropFolder(id, folderId);
        }}
      />
      {compact && <div className="edge-reveal" aria-hidden onPointerEnter={() => setPeek(true)} />}
      {preferences.sidebarHidden && (
        <button
          className="show-sidebar icon-button"
          aria-label={t('showNavigation')}
          onClick={() => {
            setPeek(false);
            onPreferences({ sidebarHidden: false });
          }}
        >
          <SidebarSimpleIcon />
        </button>
      )}
      <main id="main" className="workspace-main">
        {editing && selectedNote && <h1 className="visually-hidden">{pageName}</h1>}
        <NoteList
          queued={snapshot.queued}
          title={heading.title}
          tagColours={data.tagColours}
          view={location.view}
          notes={visible}
          selectedId={selectedId}
          query={query}
          onQuery={setQuery}
          tags={location.tags ?? []}
          onTags={filterTags}
          scope={
            scopeName && query.trim()
              ? {
                  name: scopeName,
                  active: scoped,
                  onChange: (active) => setScopedTo(active ? locationKey : null),
                }
              : undefined
          }
          onOpen={(id, permanent, keyboard) => {
            keyboardRow.current = keyboard ? id : null;
            void openNote(id, true, permanent ?? false);
          }}
          onTrash={actions.trash}
          onNew={create}
          onMenu={() => setMobileNav(true)}
          loading={loading}
          more={next !== null}
          onMore={() => void loadMore()}
          onRetry={retry ? () => void retry() : null}
          selected={selected}
          onSelectAll={(ids) => setSelected(new Set(ids))}
          onSelect={actions.toggle}
          onBulk={actions.onBulk}
          offline={snapshot.status === 'offline'}
          folders={data.folders}
          onRestoreFolder={organisation.restoreTrashedFolder}
          onClearTrash={() => setClearingTrash(true)}
          layout={preferences.listLayout}
          sort={preferences.sort}
          onLayout={(listLayout) => onPreferences({ listLayout })}
          onSort={(sort) => onPreferences({ sort })}
          trail={heading.trail}
          subfolders={heading.subfolders}
          noteCounts={data.noteCounts}
          onNavigate={navigate}
          tabStrip={
            <TabStrip {...tabs.tabProps} activeId={null} list={{ ...listTab, active: true }} />
          }
        />
        <div className={`editor-split ${tabs.splitNote ? 'split' : ''}`}>
          <NotePanel
            {...panelProps}
            note={selectedNote}
            tabStrip={<TabStrip {...tabs.tabProps} list={{ ...listTab, active: false }} />}
            tabsButton={<OpenTabsButton {...tabs.tabProps} />}
            overlay={tabs.draggingTab ? <SplitDrop onDrop={tabs.dropTab} /> : undefined}
            onBack={() => setEditing(false)}
            onAction={(action) => void perform(action)}
          />
          {tabs.splitNote && (
            <NotePanel
              {...panelProps}
              key={tabs.splitNote.id}
              note={tabs.splitNote}
              onBack={tabs.closeSplit}
              onAction={(action) => void perform(action, tabs.splitNote?.id)}
              onClose={tabs.closeSplit}
            />
          )}
        </div>
      </main>
      <MobileBottomNav
        inbox={location.view === 'inbox'}
        onInbox={() => navigate({ view: 'inbox' })}
        onFolders={() => setMobileNav(true)}
        onSearch={() => setCommandsOpen(true)}
        onNew={create}
      />
      <ToastRegion toast={toast} onDismiss={dismiss} />
      <SyncBanner
        status={snapshot.status}
        onLogin={onLoggedOut}
        onRetry={() => void store.sync()}
      />
      {settings && (
        <Suspense fallback={null}>
          <SettingsDialog
            preferences={preferences}
            onPreferences={onPreferences}
            onClose={() => setSettings(false)}
            notify={notify}
            onImported={reloadOrganisation}
            onLogout={() => {
              void signOut(store)
                .then((done) =>
                  done ? onLoggedOut() : notify(t('pendingLogout'), undefined, 'error'),
                )
                .catch(fail);
            }}
          />
        </Suspense>
      )}
      {commandsOpen && (
        <CommandPalette
          items={switcherItems({
            t,
            notes: snapshot.notes.values(),
            recentNotes: preferences.recentNotes,
            folders: data.folders,
            tags: data.tags,
            commands,
            openNote: (id) => void openNote(id),
            navigate,
          })}
          search={search}
          onClose={() => setCommandsOpen(false)}
        />
      )}
      {movingFolder && (
        <MoveFolderDialog
          folder={movingFolder}
          folders={data.folders}
          onClose={() => setMovingFolder(null)}
          onMove={organisation.saveFolder}
        />
      )}
      <WorkspaceDialogs
        store={store}
        notify={notify}
        shared={shared}
        onSharedClose={() => setShared(null)}
        onSharedCreate={(content) => {
          setShared(null);
          opening.showNote(store.create({ content }).id);
        }}
        deleting={actions.deleting ? selectedNote : null}
        onDeleteCancel={() => actions.setDeleting(false)}
        onDeleted={() => {
          actions.setDeleting(false);
          closeNote();
          refresh();
        }}
        clearingTrash={clearingTrash}
        onClearCancel={() => setClearingTrash(false)}
        onCleared={(ids) => {
          if (selectedId && ids.includes(selectedId)) closeNote();
          setSelected(new Set());
          reset();
          reloadOrganisation();
          refresh();
        }}
      />
      {actions.bulkDialog && (
        <BulkDialog
          kind={actions.bulkDialog}
          folders={data.folders}
          tags={data.tags}
          onClose={() => actions.setBulkDialog(null)}
          onSubmit={actions.bulk}
        />
      )}
      {shortcuts && (
        <ShortcutsDialog
          custom={preferences.shortcuts}
          onChange={(custom) => onPreferences({ shortcuts: custom })}
          onClose={() => setShortcuts(false)}
        />
      )}
    </div>
  );
}
