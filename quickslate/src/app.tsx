import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';
import {
  PlusIcon,
  TrayIcon,
  NotePencilIcon,
  MagnifyingGlassIcon,
  XIcon,
  SidebarSimpleIcon,
  FolderIcon,
} from '@phosphor-icons/react';
import {
  bootstrapSchema,
  folderSchema,
  listSchema,
  noteSchema,
  preferencesSchema,
  summarise,
  noteTitle,
} from './shared/contracts';
import type { NoteFields, NoteSummary, Preferences, Folder } from './shared/contracts';
import { LocaleContext, useI18n, errorKey } from './i18n/context';
import { api, ApiError, okSchema } from './features/sync/api';
import { createDraftStore } from './features/sync/draft-store';
import { Login } from './features/auth/login';
import { Sidebar } from './features/notes/sidebar';
import type { Location } from './features/notes/sidebar';
import { NoteList } from './features/notes/note-list';
import { FolderDialog, TagDialog } from './features/notes/organisation-dialogs';
import { NotePanel } from './features/editor/note-panel';
import { SettingsDialog } from './features/settings/settings-dialog';
import { CommandPalette } from './features/notes/command-palette';
import type { Command } from './features/notes/command-palette';
import { Dialog } from './components/dialog';

type Bootstrap = z.infer<typeof bootstrapSchema>;
function loadPreferences(): Preferences {
  try {
    return preferencesSchema.parse(
      JSON.parse(localStorage.getItem('quickslate-preferences') ?? '{}') as unknown,
    );
  } catch {
    return preferencesSchema.parse({
      locale: navigator.language.startsWith('it') ? 'it-IT' : 'en-GB',
    });
  }
}

export default function App() {
  const [preferences, setPreferences] = useState(loadPreferences);
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [auth, setAuth] = useState<'loading' | 'setup' | 'login' | 'offline'>('loading');
  const onPreferences = useCallback(
    (changes: Partial<Preferences>) =>
      setPreferences((previous) => {
        const next = { ...previous, ...changes };
        localStorage.setItem('quickslate-preferences', JSON.stringify(next));
        return next;
      }),
    [],
  );
  const load = useCallback(async () => {
    try {
      const data = await api('/bootstrap', bootstrapSchema);
      localStorage.setItem('quickslate-bootstrap', JSON.stringify(data));
      setBootstrap(data);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        const status = await api('/auth/status', z.object({ setupRequired: z.boolean() }));
        setAuth(status.setupRequired ? 'setup' : 'login');
        return;
      }
      const cached = bootstrapSchema.safeParse(
        JSON.parse(localStorage.getItem('quickslate-bootstrap') ?? 'null') as unknown,
      );
      if (cached.success) setBootstrap(cached.data);
      else setAuth('offline');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const update = () => {
      document.documentElement.dataset.theme =
        preferences.theme === 'system' ? (media.matches ? 'dark' : 'light') : preferences.theme;
      document.documentElement.lang = preferences.locale;
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [preferences.theme, preferences.locale]);
  return (
    <LocaleContext.Provider value={preferences.locale}>
      {bootstrap ? (
        <Workspace
          key={bootstrap.user.id}
          initial={bootstrap}
          preferences={preferences}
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
    </LocaleContext.Provider>
  );
}

function ConnectionScreen({ offline, retry }: { offline: boolean; retry: () => void }) {
  const { t } = useI18n();
  return (
    <main className="connection-screen">
      <NotePencilIcon />
      <h1>{t('appName')}</h1>
      <p role="status">{t(offline ? 'onlineRequired' : 'loading')}</p>
      {offline && <button onClick={retry}>{t('retry')}</button>}
    </main>
  );
}

function Workspace({
  initial,
  preferences,
  onPreferences,
  onLoggedOut,
}: {
  initial: Bootstrap;
  preferences: Preferences;
  onPreferences: (changes: Partial<Preferences>) => void;
  onLoggedOut: () => void;
}) {
  const { t } = useI18n();
  const [store] = useState(() => createDraftStore(initial.user.id));
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [data, setData] = useState(initial);
  const [ready, setReady] = useState(false);
  const [location, setLocation] = useState<Location>({ view: 'inbox' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rows, setRows] = useState<NoteSummary[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [settings, setSettings] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [mobileEditor, setMobileEditor] = useState(false);
  const [folderDialog, setFolderDialog] = useState<Folder | null | undefined>(undefined);
  const [tagDialog, setTagDialog] = useState<string | null | undefined>(undefined);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState(new Set<string>());
  const [bulkDialog, setBulkDialog] = useState<'move' | 'tag' | null>(null);
  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null);
  const refresh = useCallback(() => setRefreshCount((value) => value + 1), []);
  const notify = useCallback(
    (message: string, undo?: () => void) => setToast({ message, undo }),
    [],
  );
  const selectedNote = selectedId ? (snapshot.notes.get(selectedId) ?? null) : null;

  const reloadOrganisation = useCallback(() => {
    void api('/bootstrap', bootstrapSchema)
      .then((value) => {
        setData(value);
        localStorage.setItem('quickslate-bootstrap', JSON.stringify(value));
        refresh();
      })
      .catch(() => undefined);
  }, [refresh]);
  const openNote = useCallback(
    async (id: string) => {
      try {
        await store.open(id);
        setSelectedId(id);
        setMobileEditor(true);
        onPreferences({ lastNote: id });
        history.replaceState(null, '', `/?note=${id}`);
        void store.refresh(id);
      } catch (error) {
        notify(t(errorKey(error)));
      }
    },
    [store, onPreferences, notify, t],
  );
  const create = useCallback(() => {
    const note = store.create();
    setLocation({ view: 'inbox' });
    setQuery('');
    setSelectedId(note.id);
    setMobileEditor(true);
    setMobileNav(false);
    onPreferences({ lastNote: note.id });
    history.replaceState(null, '', `/?note=${note.id}`);
  }, [store, onPreferences]);
  const navigate = useCallback(
    (value: Location) => {
      setLocation(value);
      setQuery('');
      setSelected(new Set());
      setMobileNav(false);
      setMobileEditor(false);
      if (value.view === 'scratchpad') void openNote(initial.user.scratchpadId);
    },
    [openNote, initial.user.scratchpadId],
  );
  const startup = useRef({ lastNote: preferences.lastNote, openNote, notify, t });
  useEffect(() => {
    const { lastNote, openNote, notify, t } = startup.current;
    let alive = true;
    void store
      .initialise()
      .then(async () => {
        if (!alive) return;
        setReady(true);
        const url = new URL(window.location.href);
        if (url.pathname === '/share') {
          const note = store.create();
          store.edit(note, {
            content: [
              url.searchParams.get('title'),
              url.searchParams.get('text'),
              url.searchParams.get('url'),
            ]
              .filter(Boolean)
              .join('\n\n'),
          });
          setSelectedId(note.id);
          setMobileEditor(true);
          history.replaceState(null, '', `/?note=${note.id}`);
          return;
        }
        const id = url.searchParams.get('note') ?? lastNote;
        if (id && z.uuid().safeParse(id).success) await openNote(id);
      })
      .catch(() => notify(t('storageError')));
    return () => {
      alive = false;
      store.dispose();
    };
  }, [store]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(timer);
  }, [toast]);
  const lastConflict = useRef(0);
  useEffect(() => {
    if (snapshot.conflicts > lastConflict.current) {
      notify(t('conflictNotice'));
      lastConflict.current = snapshot.conflicts;
      refresh();
    }
  }, [snapshot.conflicts, notify, refresh, t]);
  useEffect(() => {
    if (!ready || location.view === 'scratchpad') return;
    let cancelled = false;
    setLoading(true);
    const timeout = setTimeout(
      () => {
        const params = new URLSearchParams({ view: location.view, q: query });
        if (location.folder) params.set('folder', location.folder);
        if (location.tag) params.set('tag', location.tag);
        void api(`/notes?${params}`, listSchema)
          .then((result) => {
            if (!cancelled) {
              setRows(result.notes);
              setNext(result.next);
              void store.setMetadata(`list:${params}`, result);
            }
          })
          .catch(() => {
            if (!cancelled) {
              setRows([]);
              setNext(null);
            }
          })
          .finally(() => {
            if (!cancelled) setLoading(false);
          });
      },
      query ? 200 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [ready, location, query, refreshCount, store]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refresh();
        if (selectedId) void store.refresh(selectedId);
      }
    }, 20_000);
    return () => clearInterval(timer);
  }, [refresh, selectedId, store]);
  const visibleNotes = useMemo(() => {
    const notes = new Map(rows.map((note) => [note.id, note]));
    const matches = (note: NoteSummary) =>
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
      (!location.tag || note.tags.includes(location.tag));
    for (const note of snapshot.notes.values()) {
      const server = notes.get(note.id);
      if (server && server.updatedAt > note.updatedAt) continue;
      const summary = summarise(note);
      const queryMatch =
        !query ||
        `${note.title} ${note.content} ${note.tags.join(' ')} ${data.folders.find((folder) => folder.id === note.folderId)?.name ?? ''}`
          .toLocaleLowerCase()
          .includes(query.toLocaleLowerCase());
      if (matches(summary) && (server || queryMatch)) notes.set(note.id, summary);
      else notes.delete(note.id);
    }
    return [...notes.values()]
      .filter(matches)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [rows, snapshot.notes, location, query, data.folders]);

  async function perform(action: string) {
    const note = selectedId ? store.getSnapshot().notes.get(selectedId) : null;
    if (!note) return;
    const now = new Date().toISOString();
    try {
      if (action === 'deleteNote') {
        store.edit(note, { deletedAt: now });
        notify(t('movedToTrash'), () => {
          const current = store.getSnapshot().notes.get(note.id);
          if (current) store.edit(current, { deletedAt: null });
        });
      }
      if (action === 'restore') {
        store.edit(note, { deletedAt: null });
        notify(t('restored'));
      }
      if (action === 'archiveNote' || action === 'unarchive')
        store.edit(note, { archivedAt: action === 'archiveNote' ? now : null });
      if (action === 'pin') store.edit(note, { pinnedAt: note.pinnedAt ? null : now });
      if (action === 'duplicate') {
        const copy = store.create();
        store.edit(copy, {
          title: note.title,
          content: note.content,
          folderId: note.folderId,
          tags: note.tags,
        });
        await openNote(copy.id);
        notify(t('duplicated'));
      }
      if (action === 'copyLink') {
        await navigator.clipboard.writeText(`${window.location.origin}/?note=${note.id}`);
        notify(t('copied'));
      }
      if (action === 'exportNote') {
        const blob = new Blob([note.content], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${noteTitle(note, t('untitled')).replace(/[<>:"/\\|?*]/g, '_')}.md`;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      if (action === 'deleteForever') setDeleting(true);
      if (action === 'convert') {
        if (!(await store.flush())) {
          notify(t('onlineRequired'));
          return;
        }
        const current = store.getSnapshot().notes.get(note.id);
        if (!current) return;
        const converted = await api(
          `/notes/${note.id}/convert`,
          z.object({ note: noteSchema, scratchpad: noteSchema }),
          {
            method: 'POST',
            body: JSON.stringify({ version: current.version, mutationId: crypto.randomUUID() }),
          },
        );
        await store.accept(converted.scratchpad);
        await store.accept(converted.note);
        setLocation({ view: 'inbox' });
        await openNote(converted.note.id);
        refresh();
      }
    } catch (error) {
      notify(t(errorKey(error)));
    }
  }

  async function bulk(fields: Partial<NoteFields>) {
    for (const id of selected) {
      const note = await store.open(id);
      store.edit(
        note,
        fields.tags ? { tags: [...new Set([...note.tags, ...fields.tags])] } : fields,
      );
    }
    setSelected(new Set());
    setBulkDialog(null);
  }
  const onBulk = (action: 'move' | 'tag' | 'archive' | 'trash') => {
    if (action === 'move' || action === 'tag') setBulkDialog(action);
    else
      void bulk(
        action === 'archive'
          ? { archivedAt: new Date().toISOString() }
          : { deletedAt: new Date().toISOString() },
      ).catch((error: unknown) => notify(t(errorKey(error))));
  };
  const commandList: Command[] = [
    { id: 'new', label: t('newNote'), shortcut: 'Ctrl N', run: create },
    {
      id: 'scratchpad',
      label: t('scratchpad'),
      shortcut: 'Ctrl /',
      run: () => navigate({ view: 'scratchpad' }),
    },
    { id: 'inbox', label: t('inbox'), run: () => navigate({ view: 'inbox' }) },
    {
      id: 'search',
      label: t('search'),
      shortcut: 'Ctrl Shift F',
      run: () => {
        setMobileEditor(false);
        setTimeout(() => document.getElementById('note-search')?.focus(), 0);
      },
    },
    {
      id: 'mode',
      label: t('toggleEditor'),
      run: () => onPreferences({ mode: preferences.mode === 'visual' ? 'markdown' : 'visual' }),
    },
    {
      id: 'theme',
      label: t('toggleTheme'),
      run: () =>
        onPreferences({
          theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark',
        }),
    },
    { id: 'settings', label: t('settings'), run: () => setSettings(true) },
    { id: 'shortcuts', label: t('shortcuts'), run: () => setShortcuts(true) },
    ...(selectedNote?.kind === 'note'
      ? [
          {
            id: 'pin',
            label: t(selectedNote.pinnedAt ? 'unpin' : 'pin'),
            run: () => {
              void perform('pin');
            },
          },
          {
            id: 'archive',
            label: t('archiveNote'),
            run: () => {
              void perform('archiveNote');
            },
          },
          {
            id: 'trash',
            label: t('deleteNote'),
            run: () => {
              void perform('deleteNote');
            },
          },
          {
            id: 'move',
            label: t('moveTo'),
            run: () => {
              setSelected(new Set([selectedNote.id]));
              setBulkDialog('move');
            },
          },
          {
            id: 'tag',
            label: t('addTag'),
            run: () => {
              setSelected(new Set([selectedNote.id]));
              setBulkDialog('tag');
            },
          },
        ]
      : []),
  ];
  const shortcutsRef = useRef({ create, navigate, perform });
  shortcutsRef.current = { create, navigate, perform };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'k') {
        event.preventDefault();
        setCommandsOpen((open) => !open);
      }
      if (document.querySelector('dialog[open]')) return;
      if (key === 'n') {
        event.preventDefault();
        shortcutsRef.current.create();
      }
      if (key === '/') {
        event.preventDefault();
        shortcutsRef.current.navigate({ view: 'scratchpad' });
      }
      if (key === 'f' && event.shiftKey) {
        event.preventDefault();
        setMobileEditor(false);
        setTimeout(() => document.getElementById('note-search')?.focus(), 0);
      }
      if (key === 'p' && event.shiftKey) {
        event.preventDefault();
        void shortcutsRef.current.perform('pin');
      }
      if (key === 'a' && event.shiftKey) {
        event.preventDefault();
        void shortcutsRef.current.perform('archiveNote');
      }
      if (key === 'd' && event.shiftKey) {
        event.preventDefault();
        void shortcutsRef.current.perform('deleteNote');
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
  const viewTitle = location.folder
    ? (data.folders.find((folder) => folder.id === location.folder)?.name ?? t('folders'))
    : location.tag
      ? `# ${location.tag}`
      : t(location.view);
  return (
    <div
      className={`workspace ${mobileNav ? 'nav-open' : ''} ${mobileEditor ? 'editing-mobile' : ''} ${preferences.sidebarHidden ? 'sidebar-hidden' : ''} ${location.view === 'scratchpad' ? 'scratchpad-view' : ''}`}
    >
      {mobileNav && (
        <button
          className="nav-backdrop"
          aria-label={t('close')}
          onClick={() => setMobileNav(false)}
        />
      )}
      <Sidebar
        location={location}
        folders={data.folders}
        tags={data.tags}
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
        onFolder={setFolderDialog}
        onTag={setTagDialog}
        onSettings={() => setSettings(true)}
        onCommands={() => setCommandsOpen(true)}
        onHide={() => {
          setMobileNav(false);
          onPreferences({ sidebarHidden: true });
        }}
        onDrop={(kind, id, folderId) => {
          if (kind === 'note')
            void store
              .open(id)
              .then((note) => store.edit(note, { folderId }))
              .catch((error: unknown) => notify(t(errorKey(error))));
          if (kind === 'folder') {
            const folder = data.folders.find((folder) => folder.id === id);
            if (folder)
              void api(`/folders/${id}`, folderSchema, {
                method: 'PUT',
                body: JSON.stringify({ ...folder, parentId: folderId }),
              })
                .then(reloadOrganisation)
                .catch((error: unknown) => notify(t(errorKey(error))));
          }
        }}
      />
      {preferences.sidebarHidden && (
        <button
          className="show-sidebar icon-button"
          aria-label={t('showNavigation')}
          onClick={() => onPreferences({ sidebarHidden: false })}
        >
          <SidebarSimpleIcon />
        </button>
      )}
      <NoteList
        title={viewTitle}
        view={location.view}
        notes={visibleNotes}
        selectedId={selectedId}
        query={query}
        onQuery={setQuery}
        onOpen={(id) => {
          void openNote(id);
        }}
        onNew={create}
        onMenu={() => setMobileNav(true)}
        loading={loading}
        more={next !== null}
        onMore={() => {
          const params = new URLSearchParams({
            view: location.view,
            q: query,
            offset: String(next ?? 0),
          });
          if (location.folder) params.set('folder', location.folder);
          if (location.tag) params.set('tag', location.tag);
          void api(`/notes?${params}`, listSchema)
            .then((result) => {
              setRows([...rows, ...result.notes]);
              setNext(result.next);
            })
            .catch((error: unknown) => notify(t(errorKey(error))));
        }}
        selected={selected}
        onSelect={(id) =>
          setSelected((previous) => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })
        }
        onBulk={onBulk}
        offline={snapshot.status === 'offline'}
      />
      <NotePanel
        note={selectedNote}
        store={store}
        status={snapshot.status}
        folders={data.folders}
        tags={data.tags}
        preferences={preferences}
        onPreferences={onPreferences}
        onBack={() => setMobileEditor(false)}
        onAction={(action) => {
          void perform(action);
        }}
        onNew={create}
        notify={notify}
      />
      <nav className="mobile-bottom">
        <button
          className={location.view === 'inbox' ? 'active' : ''}
          onClick={() => navigate({ view: 'inbox' })}
        >
          <TrayIcon />
          {t('inbox')}
        </button>
        <button onClick={() => navigate({ view: 'scratchpad' })}>
          <NotePencilIcon />
          {t('scratchpad')}
        </button>
        <button
          onClick={() => {
            setMobileEditor(false);
            document.getElementById('note-search')?.focus();
          }}
        >
          <MagnifyingGlassIcon />
          {t('search')}
        </button>
        <button className="mobile-capture" aria-label={t('newNote')} onClick={create}>
          <PlusIcon />
        </button>
      </nav>
      {location.view === 'trash' && data.folders.some((folder) => folder.deletedAt) && (
        <div className="trashed-folders">
          {data.folders
            .filter(
              (folder) =>
                folder.deletedAt &&
                (!folder.parentId ||
                  !data.folders.find((parent) => parent.id === folder.parentId)?.deletedAt),
            )
            .map((folder) => (
              <div key={folder.id}>
                <FolderIcon />
                <span>{folder.name}</span>
                <button
                  onClick={() => {
                    void api(`/folders/${folder.id}/restore`, okSchema, {
                      method: 'POST',
                      body: '{}',
                    })
                      .then(() => {
                        reloadOrganisation();
                        notify(t('folderRestored'));
                      })
                      .catch((error: unknown) => notify(t(errorKey(error))));
                  }}
                >
                  {t('restore')}
                </button>
              </div>
            ))}
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          {toast.undo && (
            <button
              onClick={() => {
                toast.undo?.();
                setToast(null);
              }}
            >
              {t('undo')}
            </button>
          )}
          <button className="icon-button" aria-label={t('close')} onClick={() => setToast(null)}>
            <XIcon />
          </button>
        </div>
      )}
      {['syncError', 'sessionExpired', 'storageError'].includes(snapshot.status) && (
        <div className="sync-banner" role="alert">
          {t(snapshot.status)}
          <button
            onClick={() =>
              snapshot.status === 'sessionExpired' ? onLoggedOut() : void store.sync()
            }
          >
            {t(snapshot.status === 'sessionExpired' ? 'login' : 'retry')}
          </button>
        </div>
      )}
      {settings && (
        <SettingsDialog
          preferences={preferences}
          onPreferences={onPreferences}
          onClose={() => setSettings(false)}
          notify={notify}
          onImported={reloadOrganisation}
          onLogout={() => {
            void store
              .flush()
              .then(async (saved) => {
                if (!saved) {
                  notify(t('pendingLogout'));
                  return;
                }
                await api('/auth/logout', okSchema, { method: 'POST', body: '{}' });
                localStorage.removeItem('quickslate-bootstrap');
                onLoggedOut();
              })
              .catch((error: unknown) => notify(t(errorKey(error))));
          }}
        />
      )}
      {commandsOpen && (
        <CommandPalette commands={commandList} onClose={() => setCommandsOpen(false)} />
      )}
      {folderDialog !== undefined && (
        <FolderDialog
          folder={folderDialog}
          folders={data.folders}
          onClose={() => setFolderDialog(undefined)}
          onChanged={reloadOrganisation}
        />
      )}
      {tagDialog !== undefined && (
        <TagDialog
          tag={tagDialog}
          onClose={() => setTagDialog(undefined)}
          onChanged={reloadOrganisation}
        />
      )}
      {deleting && selectedNote && (
        <Dialog title={t('confirmDelete')} onClose={() => setDeleting(false)}>
          <p>{t('confirmDeleteBody')}</p>
          <div className="dialog-actions">
            <button autoFocus onClick={() => setDeleting(false)}>
              {t('cancel')}
            </button>
            <button
              className="danger-button"
              onClick={() => {
                void store
                  .flush()
                  .then(async (saved) => {
                    if (!saved) throw new Error('pendingChanges');
                    const note = store.getSnapshot().notes.get(selectedNote.id);
                    if (!note) return;
                    await api(`/notes/${note.id}`, okSchema, {
                      method: 'DELETE',
                      body: JSON.stringify({ confirmation: 'DELETE', version: note.version }),
                    });
                    await store.remove(note.id);
                    setSelectedId(null);
                    setDeleting(false);
                    setMobileEditor(false);
                    refresh();
                  })
                  .catch((error: unknown) => notify(t(errorKey(error))));
              }}
            >
              {t('deleteForever')}
            </button>
          </div>
        </Dialog>
      )}
      {bulkDialog && (
        <Dialog
          title={t(bulkDialog === 'move' ? 'bulkMove' : 'bulkTag')}
          onClose={() => setBulkDialog(null)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const value = String(new FormData(event.currentTarget).get('value'));
              void bulk(
                bulkDialog === 'move' ? { folderId: value || null } : { tags: [value] },
              ).catch((error: unknown) => notify(t(errorKey(error))));
            }}
          >
            <label>
              {t(bulkDialog === 'move' ? 'moveTo' : 'tagName')}
              {bulkDialog === 'move' ? (
                <select name="value" aria-label={t('moveTo')}>
                  <option value="">{t('inbox')}</option>
                  {data.folders
                    .filter((folder) => !folder.deletedAt)
                    .map((folder) => (
                      <option key={folder.id} value={folder.id}>
                        {folder.name}
                      </option>
                    ))}
                </select>
              ) : (
                <input name="value" required maxLength={60} list="bulk-tags" />
              )}
            </label>
            <datalist id="bulk-tags">
              {data.tags.map((tag) => (
                <option key={tag} value={tag} />
              ))}
            </datalist>
            <div className="dialog-actions">
              <button type="button" onClick={() => setBulkDialog(null)}>
                {t('cancel')}
              </button>
              <button className="primary">{t('saveChanges')}</button>
            </div>
          </form>
        </Dialog>
      )}
      {shortcuts && (
        <Dialog title={t('shortcuts')} onClose={() => setShortcuts(false)}>
          <p>{t('shortcutHint')}</p>
          <dl className="shortcut-list">
            {[
              ['newNote', 'Ctrl N'],
              ['commandPalette', 'Ctrl K'],
              ['search', 'Ctrl Shift F'],
              ['scratchpad', 'Ctrl /'],
              ['pin', 'Ctrl Shift P'],
              ['archiveNote', 'Ctrl Shift A'],
              ['deleteNote', 'Ctrl Shift D'],
            ].map(([label, key]) => (
              <div key={label}>
                <dt>{t(label as 'newNote')}</dt>
                <dd>
                  <kbd>{key}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </Dialog>
      )}
    </div>
  );
}
