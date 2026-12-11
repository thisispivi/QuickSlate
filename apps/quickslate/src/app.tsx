import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';
import {
  PlusIcon,
  TrayIcon,
  MagnifyingGlassIcon,
  XIcon,
  SidebarSimpleIcon,
  ArrowUUpLeftIcon,
  CheckCircleIcon,
  WarningCircleIcon,
  PencilSimpleIcon,
  SunIcon,
  MoonIcon,
  GearSixIcon,
  KeyboardIcon,
  PushPinIcon,
  ArchiveIcon,
  TrashIcon,
  FolderIcon,
  HashIcon,
} from '@phosphor-icons/react';
import {
  bootstrapSchema,
  folderSchema,
  listSchema,
  noteTitle,
  preferencesSchema,
  tagChangeSchema,
  tagRemovalSchema,
} from './shared/contracts';
import type { NoteFields, NoteSummary, Preferences, Folder, TagColour } from './shared/contracts';
import { LocaleContext, useI18n, errorKey } from './i18n/context';
import { api, ApiError, okSchema } from './features/sync/api';
import { createDraftStore } from './features/sync/draft-store';
import { Login } from './features/auth/login';
import { Sidebar, viewIcons } from './features/notes/sidebar';
import type { Location } from './features/notes/sidebar';
import { NoteList } from './features/notes/note-list';
import { MoveFolderDialog } from './features/notes/organisation-dialogs';
import { NotePanel } from './features/editor/note-panel';
import type { NoteAction } from './features/editor/note-panel';
import { SettingsDialog } from './features/settings/settings-dialog';
import { CommandPalette } from './features/notes/command-palette';
import { folderPath } from './features/notes/switcher';
import type { SwitcherItem } from './features/notes/switcher';
import { BulkDialog } from './features/notes/bulk-dialog';
import { DeleteForeverDialog } from './features/notes/delete-forever-dialog';
import { Dialog } from './components/dialog';
import { ShortcutsDialog } from './features/notes/shortcuts-dialog';
import { shortcutFor } from './features/notes/shortcuts';
import { visibleNotes } from './features/notes/visible-notes';
import { hasTag } from './shared/inline-tags';
import { readUrl, urlFor } from './features/notes/url-state';
import { Tooltip } from './components/tooltip';
import { OpenTabsButton, TabStrip } from './features/editor/tab-strip';
import type { TabStripProps } from './features/editor/tab-strip';
import { closeTabs, keepTab, moveTab, openTab, togglePin } from './features/editor/tabs';
import type { Tabs } from './features/editor/tabs';

type Bootstrap = z.infer<typeof bootstrapSchema>;
const bootstrapKey = 'quickslate-bootstrap';
const preferencesKey = 'quickslate-preferences';
const colourScheme = matchMedia('(prefers-color-scheme: dark)');
const narrowScreen = matchMedia('(max-width: 768px)');
const isNarrow = () => narrowScreen.matches;
const wideScreen = matchMedia('(min-width: 1280px)');
const isWide = () => wideScreen.matches;
function subscribeToWideScreen(onChange: () => void) {
  wideScreen.addEventListener('change', onChange);
  return () => wideScreen.removeEventListener('change', onChange);
}
function subscribeToNarrowScreen(onChange: () => void) {
  narrowScreen.addEventListener('change', onChange);
  return () => narrowScreen.removeEventListener('change', onChange);
}
const prefersDark = () => colourScheme.matches;
function subscribeToColourScheme(onChange: () => void) {
  colourScheme.addEventListener('change', onChange);
  return () => colourScheme.removeEventListener('change', onChange);
}
function loadPreferences(): Preferences {
  try {
    return preferencesSchema.parse(
      JSON.parse(localStorage.getItem(preferencesKey) ?? '{}') as unknown,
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
    (changes: Partial<Preferences> | ((previous: Preferences) => Partial<Preferences>)) =>
      setPreferences((previous) => {
        const next = {
          ...previous,
          ...(typeof changes === 'function' ? changes(previous) : changes),
        };
        localStorage.setItem(preferencesKey, JSON.stringify(next));
        return next;
      }),
    [],
  );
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
      const cached = bootstrapSchema.safeParse(
        JSON.parse(localStorage.getItem(bootstrapKey) ?? 'null') as unknown,
      );
      if (cached.success) setBootstrap(cached.data);
      else setAuth('offline');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const systemDark = useSyncExternalStore(subscribeToColourScheme, prefersDark);
  const theme =
    preferences.theme === 'system' ? (systemDark ? 'dark' : 'light') : preferences.theme;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = preferences.locale;
  }, [theme, preferences.locale]);
  return (
    <LocaleContext.Provider value={preferences.locale}>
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
    </LocaleContext.Provider>
  );
}

function ConnectionScreen({ offline, retry }: { offline: boolean; retry: () => void }) {
  const { t } = useI18n();
  return (
    <main className="connection-screen">
      <img className="connection-logo" src="/icon.svg" alt="" />
      <h1>{t('appName')}</h1>
      <p role="status">{t(offline ? 'onlineRequired' : 'loading')}</p>
      {offline && <button onClick={retry}>{t('retry')}</button>}
    </main>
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
  onPreferences: (
    changes: Partial<Preferences> | ((previous: Preferences) => Partial<Preferences>),
  ) => void;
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
  const [scopedTo, setScopedTo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [settings, setSettings] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [mobileEditor, setMobileEditor] = useState(false);
  const [movingFolder, setMovingFolder] = useState<Folder | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [shared, setShared] = useState<string | null>(null);
  const [clearingTrash, setClearingTrash] = useState(false);
  const [selected, setSelected] = useState(new Set<string>());
  const [bulkDialog, setBulkDialog] = useState<'move' | 'tag' | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    undo?: () => void;
    tone: 'success' | 'error';
  } | null>(null);
  const [toastHeld, setToastHeld] = useState(false);
  const historyMode = useRef<'push' | 'replace'>('replace');
  const refresh = useCallback(() => setRefreshCount((value) => value + 1), []);
  const notify = useCallback(
    (message: string, undo?: () => void, tone: 'success' | 'error' = 'success') => {
      setToastHeld(false);
      setToast({ message, undo, tone });
    },
    [],
  );
  const selectedNote = selectedId ? (snapshot.notes.get(selectedId) ?? null) : null;
  const narrow = useSyncExternalStore(subscribeToNarrowScreen, isNarrow);
  const wide = useSyncExternalStore(subscribeToWideScreen, isWide);
  const [peek, setPeek] = useState(false);
  const [splitId, setSplitId] = useState<string | null>(null);
  const [draggingTab, setDraggingTab] = useState<string | null>(null);
  const compact = preferences.sidebarHidden && !narrow;
  useEffect(() => {
    if (!compact || !peek) return;
    const leave = (event: PointerEvent) => {
      const edge = Math.max(
        ...[...document.querySelectorAll('.sidebar, .note-list-panel')].map(
          (element) => element.getBoundingClientRect().right,
        ),
      );
      if (event.clientX > edge + 24) setPeek(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPeek(false);
    };
    document.addEventListener('pointermove', leave);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointermove', leave);
      document.removeEventListener('keydown', escape);
    };
  }, [compact, peek]);
  useEffect(() => {
    if (!mobileNav) return;
    const behind = document.querySelectorAll<HTMLElement>(
      '.note-list-panel, .editor-panel, .mobile-bottom, .show-sidebar',
    );
    for (const element of behind) element.inert = true;
    document.querySelector<HTMLElement>('.sidebar .nav-item')?.focus();
    const listener = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) setMobileNav(false);
    };
    window.addEventListener('keydown', listener);
    return () => {
      window.removeEventListener('keydown', listener);
      for (const element of behind) element.inert = false;
      const focused = document.activeElement;
      if (!focused || focused === document.body || focused.closest('.sidebar'))
        document.querySelector<HTMLElement>('.mobile-menu')?.focus();
    };
  }, [mobileNav]);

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
        .then(refresh),
    [loadOrganisation, refresh],
  );
  const loadFolderNotes = useCallback(
    async (folderId: string, offset: number) => {
      const key = `tree:${folderId}`;
      try {
        const result = await api(
          `/notes?${new URLSearchParams({ view: 'all', folder: folderId, sort: 'name', offset: String(offset) })}`,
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
  const reloadOrganisation = useCallback(() => {
    void loadOrganisation()
      .then(refresh)
      .catch(() => undefined);
  }, [loadOrganisation, refresh]);
  const afterTagChange = async (ids: string[]) => {
    await Promise.all(ids.map((id) => store.refresh(id)));
    await loadOrganisation().catch(() => undefined);
    refresh();
  };
  const renameTag = async (name: string, replacement: string) => {
    await store.flush();
    try {
      const result = await api('/tags', tagChangeSchema, {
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
      notify(t(errorKey(error)), undefined, 'error');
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
      notify(t('tagDeleted', { name }), () => {
        void api('/tags/restore', tagChangeSchema, {
          method: 'POST',
          body: JSON.stringify(removed),
        })
          .then((result) => afterTagChange(result.ids))
          .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
      });
    })().catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
  };
  const colourTag = (name: string, colour: TagColour | null) => {
    void api('/tags/colour', okSchema, { method: 'PUT', body: JSON.stringify({ name, colour }) })
      .then(reloadOrganisation)
      .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
  };
  const remember = useCallback(
    (id: string) =>
      onPreferences((previous) => ({
        lastNote: id,
        recentNotes: [id, ...previous.recentNotes.filter((recent) => recent !== id)].slice(0, 8),
      })),
    [onPreferences],
  );
  const [openCount, setOpenCount] = useState(0);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const setTabs = useCallback(
    (change: (tabs: Tabs) => Tabs) =>
      onPreferences((previous) => ({ tabs: change(previous.tabs) })),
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
        setMobileEditor(true);
        remember(id);
        void store.refresh(id);
      } catch (error) {
        notify(t(errorKey(error)), undefined, 'error');
      }
    },
    [store, remember, notify, t, setTabs],
  );
  const createIn = useCallback(
    (folderId?: string) => {
      const note = store.create(folderId ? { folderId } : {});
      if (!folderId) setLocation({ view: 'inbox' });
      setQuery('');
      setTabs((tabs) => openTab(tabs, note.id, true, selectedRef.current));
      setSelectedId(note.id);
      setMobileEditor(true);
      setMobileNav(false);
      remember(note.id);
      historyMode.current = 'push';
    },
    [store, remember, setTabs],
  );
  const create = useCallback(() => createIn(location.folder), [createIn, location.folder]);
  const searchNotes = useCallback(
    async (text: string): Promise<SwitcherItem[]> => {
      const result = await api(
        `/notes?${new URLSearchParams({ view: 'all', q: text })}`,
        listSchema,
      );
      return result.notes.map((note) => ({
        id: `note-${note.id}`,
        kind: 'note',
        label: noteTitle({ ...note, content: note.excerpt }, t('untitled')),
        matched: true,
        run: () => void openNote(note.id),
      }));
    },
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
  const navigate = useCallback((value: Location) => {
    historyMode.current = 'push';
    setLocation(value);
    setQuery('');
    setSelected(new Set());
    setMobileNav(false);
    setMobileEditor(false);
  }, []);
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
          const content = [
            url.searchParams.get('title'),
            url.searchParams.get('text'),
            url.searchParams.get('url'),
          ]
            .filter(Boolean)
            .join('\n\n');
          history.replaceState(null, '', '/');
          if (content) setShared(content);
          return;
        }
        const fromUrl = readUrl(url.search);
        setLocation(fromUrl.location);
        if (fromUrl.note) await openNote(fromUrl.note, false);
        else if (lastNote && z.uuid().safeParse(lastNote).success)
          await store.open(lastNote).then(
            () => openNote(lastNote, false),
            () => undefined,
          );
      })
      .catch(() => notify(t('storageError'), undefined, 'error'));
    return () => {
      alive = false;
      store.dispose();
    };
  }, [store]);
  useEffect(() => {
    if (!toast || toastHeld) return;
    const timer = setTimeout(() => setToast(null), toast.undo ? 10_000 : 5_000);
    return () => clearTimeout(timer);
  }, [toast, toastHeld]);
  useEffect(() => {
    if (!ready) return;
    const url = urlFor(location, selectedId);
    const mode = historyMode.current;
    historyMode.current = 'replace';
    if (url === `${window.location.pathname}${window.location.search}`) return;
    if (mode === 'push') history.pushState(null, '', url);
    else history.replaceState(null, '', url);
  }, [ready, location, selectedId]);
  useEffect(() => {
    const restore = () => {
      const { location: next, note } = readUrl(window.location.search);
      historyMode.current = 'replace';
      setLocation(next);
      setQuery('');
      setSelected(new Set());
      setMobileNav(false);
      if (note) void openNote(note, false);
      else {
        setSelectedId(null);
        setMobileEditor(false);
      }
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [openNote]);
  const lastConflict = useRef(0);
  useEffect(() => {
    if (snapshot.conflicts > lastConflict.current) {
      notify(t('conflictNotice'), undefined, 'error');
      lastConflict.current = snapshot.conflicts;
      refresh();
    }
  }, [snapshot.conflicts, notify, refresh, t]);
  const locationKey = `${location.view}:${location.folder ?? ''}`;
  const scopeName = location.folder
    ? data.folders.find((folder) => folder.id === location.folder)?.name
    : undefined;
  const scoped = Boolean(scopeName) && scopedTo === locationKey;
  const listedParams = useRef('');
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const params = new URLSearchParams({
      view: location.view,
      q: query,
      scope: scoped ? 'view' : 'all',
      sort: preferences.sort,
    });
    if (location.folder) params.set('folder', location.folder);
    for (const tag of location.tags ?? []) params.append('tag', tag);
    const changed = listedParams.current !== String(params);
    listedParams.current = String(params);
    if (changed) setLoading(true);
    const timeout = setTimeout(
      () => {
        void api(`/notes?${params}`, listSchema)
          .then((result) => {
            if (!cancelled) {
              setRows(result.notes);
              setNext(result.next);
              void store.setMetadata(`list:${params}`, result);
            }
          })
          .catch(() => {
            if (!cancelled && changed) {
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
  }, [ready, location, query, scoped, refreshCount, store, preferences.sort]);
  useEffect(() => {
    if (snapshot.status === 'saved') void loadOrganisation().catch(() => undefined);
  }, [snapshot.status, loadOrganisation]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refresh();
        void loadOrganisation().catch(() => undefined);
        if (selectedId) void store.refresh(selectedId);
      }
    }, 20_000);
    return () => clearInterval(timer);
  }, [refresh, loadOrganisation, selectedId, store]);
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
      ),
    [rows, snapshot.notes, location, query, data.folders, scoped, preferences.sort],
  );

  async function trash(id: string) {
    const note = await store.open(id);
    store.edit(note, { deletedAt: new Date().toISOString() });
    notify(t('movedToTrash'), () => {
      const current = store.getSnapshot().notes.get(note.id);
      if (current) store.edit(current, { deletedAt: null });
    });
  }
  async function perform(action: NoteAction, id = selectedId) {
    const note = id
      ? (store.getSnapshot().notes.get(id) ?? (await store.open(id).catch(() => null)))
      : null;
    if (!note) return;
    const now = new Date().toISOString();
    const handlers: Record<NoteAction, () => Promise<void> | void> = {
      deleteNote: () => trash(note.id),
      restore: () => {
        store.edit(note, { deletedAt: null });
        notify(t('restored'));
      },
      archiveNote: () => {
        store.edit(note, { archivedAt: now });
        notify(t('noteArchived'), () => {
          const current = store.getSnapshot().notes.get(note.id);
          if (current) store.edit(current, { archivedAt: null });
        });
      },
      unarchive: () => {
        store.edit(note, { archivedAt: null });
      },
      pin: () => {
        store.edit(note, { pinnedAt: note.pinnedAt ? null : now });
      },
      duplicate: async () => {
        const copy = store.create();
        store.edit(copy, {
          title: note.title,
          content: note.content,
          folderId: note.folderId,
          tags: note.tags,
        });
        await openNote(copy.id);
        notify(t('duplicated'));
      },
      copyMarkdown: async () => {
        await navigator.clipboard.writeText(note.content);
        notify(t('copied'));
      },
      copyLink: async () => {
        await navigator.clipboard.writeText(`${window.location.origin}/?note=${note.id}`);
        notify(t('copied'));
      },
      deleteForever: () => setDeleting(true),
    };
    try {
      await handlers[action]();
    } catch (error) {
      notify(t(errorKey(error)), undefined, 'error');
    }
  }

  async function bulk(fields: Partial<NoteFields>) {
    const previous: { id: string; fields: Partial<NoteFields> }[] = [];
    for (const id of selected) {
      const note = await store.open(id);
      const changes = fields.tags ? { tags: [...new Set([...note.tags, ...fields.tags])] } : fields;
      const before: Partial<NoteFields> = {};
      for (const key of Object.keys(changes) as (keyof NoteFields)[])
        Object.assign(before, { [key]: note[key] });
      previous.push({ id, fields: before });
      store.edit(note, changes);
    }
    setSelected(new Set());
    setBulkDialog(null);
    const message = fields.deletedAt
      ? 'bulkTrashed_other'
      : fields.archivedAt
        ? 'bulkArchived_other'
        : fields.tags
          ? 'bulkTagged_other'
          : 'bulkMoved_other';
    notify(t(message, { count: previous.length }), () => {
      for (const { id, fields: before } of previous) {
        const current = store.getSnapshot().notes.get(id);
        if (current) store.edit(current, before);
      }
    });
  }
  const onBulk = (action: 'move' | 'tag' | 'archive' | 'trash') => {
    if (action === 'move' || action === 'tag') setBulkDialog(action);
    else
      void bulk(
        action === 'archive'
          ? { archivedAt: new Date().toISOString() }
          : { deletedAt: new Date().toISOString() },
      ).catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
  };
  function focusSearch() {
    setMobileEditor(false);
    setPeek(true);
    setTimeout(() => document.getElementById('note-search')?.focus(), 0);
  }
  const commandList: Omit<SwitcherItem, 'kind'>[] = [
    { id: 'new', label: t('newNote'), icon: PlusIcon, shortcut: 'newNote', run: create },
    {
      id: 'search',
      icon: MagnifyingGlassIcon,
      label: t('search'),
      shortcut: 'search',
      run: focusSearch,
    },
    {
      id: 'mode',
      icon: PencilSimpleIcon,
      label: t('toggleEditor'),
      run: () => onPreferences({ mode: preferences.mode === 'visual' ? 'markdown' : 'visual' }),
    },
    {
      id: 'theme',
      icon: dark ? SunIcon : MoonIcon,
      label: t('toggleTheme'),
      run: () =>
        onPreferences({
          theme: dark ? 'light' : 'dark',
        }),
    },
    { id: 'settings', label: t('settings'), icon: GearSixIcon, run: () => setSettings(true) },
    {
      id: 'shortcuts',
      icon: KeyboardIcon,
      label: t('shortcuts'),
      shortcut: 'shortcuts',
      run: () => setShortcuts(true),
    },
    ...(selectedNote
      ? [
          {
            id: 'pin',
            icon: PushPinIcon,
            label: t(selectedNote.pinnedAt ? 'unpin' : 'pin'),
            run: () => {
              void perform('pin');
            },
          },
          {
            id: 'archive',
            icon: ArchiveIcon,
            label: t('archiveNote'),
            run: () => {
              void perform('archiveNote');
            },
          },
          {
            id: 'trash',
            icon: TrashIcon,
            label: t('deleteNote'),
            run: () => {
              void perform('deleteNote');
            },
          },
          {
            id: 'move',
            icon: FolderIcon,
            label: t('moveTo'),
            run: () => {
              setSelected(new Set([selectedNote.id]));
              setBulkDialog('move');
            },
          },
          {
            id: 'tag',
            icon: HashIcon,
            label: t('addTag'),
            run: () => {
              setSelected(new Set([selectedNote.id]));
              setBulkDialog('tag');
            },
          },
        ]
      : []),
  ];
  const switcherItems = (): SwitcherItem[] => {
    const notes = [...snapshot.notes.values()].filter(
      (note) => !note.deletedAt && !note.archivedAt,
    );
    const noteItem = (note: (typeof notes)[number], kind: 'recent' | 'note'): SwitcherItem => ({
      id: `${kind}-${note.id}`,
      kind,
      label: noteTitle(note, t('untitled')),
      detail: data.folders.find((folder) => folder.id === note.folderId)?.name,
      run: () => void openNote(note.id),
    });
    return [
      ...preferences.recentNotes
        .map((id) => notes.find((note) => note.id === id))
        .filter((note) => note !== undefined)
        .map((note) => noteItem(note, 'recent')),
      ...notes.map((note) => noteItem(note, 'note')),
      ...data.folders
        .filter((folder) => !folder.deletedAt)
        .map((folder) => ({
          id: `folder-${folder.id}`,
          kind: 'folder' as const,
          label: folder.name,
          detail: folderPath(folder, data.folders),
          run: () => navigate({ view: 'all', folder: folder.id }),
        })),
      ...data.tags.map((tag) => ({
        id: `tag-${tag}`,
        kind: 'tag' as const,
        label: `#${tag}`,
        run: () => navigate({ view: 'all', tags: [tag] }),
      })),
      ...(['inbox', 'pinned', 'recent', 'all', 'archive', 'trash'] as const).map((view) => ({
        id: `view-${view}`,
        kind: 'view' as const,
        label: t(view),
        icon: viewIcons[view],
        run: () => navigate({ view }),
      })),
      ...commandList.map((command) => ({ ...command, kind: 'action' as const })),
    ];
  };
  const createRef = useRef(create);
  createRef.current = create;
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const shortcut = shortcutFor(event);
      if (!shortcut) return;
      if (shortcut !== 'commands' && document.querySelector('dialog[open]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (shortcut === 'commands') setCommandsOpen((open) => !open);
      if (shortcut === 'newNote') createRef.current();
      if (shortcut === 'search') focusSearch();
      if (shortcut === 'closeTab' || shortcut === 'nextTab' || shortcut === 'previousTab')
        tabShortcutRef.current(shortcut);
      if (shortcut === 'jumpTab') tabShortcutRef.current(Number(event.code.slice(5)));
      if (shortcut === 'shortcuts') setShortcuts(true);
    };
    window.addEventListener('keydown', listener, { capture: true });
    return () => window.removeEventListener('keydown', listener, { capture: true });
  }, []);
  const tabs = preferences.tabs;
  const closeTab = (ids: string[]) => {
    const result = closeTabs(tabs, ids, selectedRef.current);
    setTabs(() => result.tabs);
    if (result.next === selectedRef.current) return;
    if (result.next) void openNote(result.next);
    else {
      historyMode.current = 'push';
      setSelectedId(null);
      setMobileEditor(false);
    }
  };
  const tabShortcutRef = useRef<(command: 'closeTab' | 'nextTab' | 'previousTab' | number) => void>(
    () => undefined,
  );
  tabShortcutRef.current = (command) => {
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
  const tagCounts = {
    ...Object.fromEntries(data.tags.map((tag) => [tag, 0])),
    ...data.tagCounts,
  };
  const folderTrail: Folder[] = [];
  for (
    let folder = data.folders.find((item) => item.id === location.folder);
    folder && !folderTrail.includes(folder);
    folder = data.folders.find((item) => item.id === folder?.parentId)
  )
    folderTrail.unshift(folder);
  const viewTitle = location.folder
    ? (data.folders.find((folder) => folder.id === location.folder)?.name ?? t('folders'))
    : location.tags?.length
      ? location.tags.map((tag) => `# ${tag}`).join(', ')
      : t(location.view);
  return (
    <div
      className={`workspace ${mobileNav ? 'nav-open' : ''} ${mobileEditor ? 'editing-mobile' : ''} ${preferences.sidebarHidden ? 'sidebar-hidden' : ''} ${compact && peek ? 'peek' : ''}`}
    >
      <div className="skip-links">
        <a
          href="#note-search"
          onClick={(event) => {
            event.preventDefault();
            setMobileEditor(false);
            setTimeout(() =>
              document
                .querySelector<HTMLElement>('[role="option"][tabindex="0"], #note-search')
                ?.focus(),
            );
          }}
        >
          {t('skipToNotes')}
        </a>
        <a
          href="#editor"
          onClick={(event) => {
            event.preventDefault();
            if (selectedId) setMobileEditor(true);
            setTimeout(() =>
              document
                .querySelector<HTMLElement>(
                  '.markdown-editor, .prose-editor, .empty-editor .primary',
                )
                ?.focus(),
            );
          }}
        >
          {t('skipToEditor')}
        </a>
      </div>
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
        location={location}
        folders={data.folders}
        noteCounts={data.noteCounts}
        tagTree={{
          tags: Object.keys(tagCounts),
          counts: tagCounts,
          colours: data.tagColours,
          collapsed: preferences.tagsCollapsed,
          sort: preferences.tagSort,
          onToggle: () => onPreferences({ tagsCollapsed: !preferences.tagsCollapsed }),
          onSort: () =>
            onPreferences({ tagSort: preferences.tagSort === 'count' ? 'name' : 'count' }),
          onRename: renameTag,
          onDelete: deleteTag,
          onColour: colourTag,
        }}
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
        onSaveFolder={saveFolder}
        onTrashFolder={(folder) => {
          void saveFolder({ ...folder, deletedAt: new Date().toISOString() })
            .then(() =>
              notify(t('folderTrashed'), () => {
                void api(`/folders/${folder.id}/restore`, okSchema, {
                  method: 'POST',
                  body: '{}',
                })
                  .then(reloadOrganisation)
                  .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
              }),
            )
            .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
        }}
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
          loadNotes: loadFolderNotes,
          onOpenNote: (id, permanent) => void openNote(id, true, permanent ?? false),
          onNoteAction: (action, id) => {
            if (action === 'move') {
              setSelected(new Set([id]));
              setBulkDialog('move');
            } else void perform(action, id);
          },
          onRenameNote: (id, title) => {
            void store
              .open(id)
              .then((note) => store.edit(note, { title }))
              .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
          },
        }}
        onReorderFolder={(id, parentId, index) =>
          api(`/folders/${id}/move`, okSchema, {
            method: 'POST',
            body: JSON.stringify({ parentId, index }),
          })
            .then(loadOrganisation)
            .then(refresh)
            .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'))
        }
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
        onDrop={(kind, id, folderId) => {
          if (kind === 'note')
            void store
              .open(id)
              .then((note) => store.edit(note, { folderId }))
              .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
          if (kind === 'folder') {
            const folder = data.folders.find((folder) => folder.id === id);
            if (folder)
              void api(`/folders/${id}`, folderSchema, {
                method: 'PUT',
                body: JSON.stringify({ ...folder, parentId: folderId }),
              })
                .then(reloadOrganisation)
                .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
          }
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
      <NoteList
        title={viewTitle}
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
        onOpen={(id, permanent) => {
          void openNote(id, true, permanent ?? false);
        }}
        onTrash={(id) => {
          void trash(id).catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
        }}
        onNew={create}
        onMenu={() => setMobileNav(true)}
        loading={loading}
        more={next !== null}
        onMore={() => {
          const params = new URLSearchParams({
            view: location.view,
            q: query,
            scope: scoped ? 'view' : 'all',
            sort: preferences.sort,
            offset: String(next ?? 0),
          });
          if (location.folder) params.set('folder', location.folder);
          for (const tag of location.tags ?? []) params.append('tag', tag);
          void api(`/notes?${params}`, listSchema)
            .then((result) => {
              setRows([...rows, ...result.notes]);
              setNext(result.next);
            })
            .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
        }}
        selected={selected}
        onSelectAll={(ids) => setSelected(new Set(ids))}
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
        folders={data.folders}
        onRestoreFolder={(id) => {
          void api(`/folders/${id}/restore`, okSchema, { method: 'POST', body: '{}' })
            .then(() => {
              reloadOrganisation();
              notify(t('folderRestored'));
            })
            .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
        }}
        onClearTrash={() => setClearingTrash(true)}
        layout={preferences.listLayout}
        sort={preferences.sort}
        onLayout={(listLayout) => onPreferences({ listLayout })}
        onSort={(sort) => onPreferences({ sort })}
        trail={folderTrail}
        subfolders={
          location.folder
            ? data.folders.filter(
                (folder) => folder.parentId === location.folder && !folder.deletedAt,
              )
            : []
        }
        noteCounts={data.noteCounts}
        onNavigate={navigate}
      />
      <div className={`editor-split ${splitNote ? 'split' : ''}`}>
        <NotePanel
          note={selectedNote}
          store={store}
          status={snapshot.status}
          folders={data.folders}
          tagCounts={tagCounts}
          preferences={preferences}
          dark={dark}
          onPreferences={onPreferences}
          tabStrip={<TabStrip {...tabProps} />}
          tabsButton={<OpenTabsButton {...tabProps} />}
          overlay={
            wide && draggingTab ? (
              <div
                className="split-drop"
                onDragOver={(event) => event.preventDefault()}
                onDragEnter={(event) => event.currentTarget.classList.add('over')}
                onDragLeave={(event) => event.currentTarget.classList.remove('over')}
                onDrop={(event) => {
                  event.preventDefault();
                  const id = draggingTab;
                  setDraggingTab(null);
                  openSplit(id);
                }}
              >
                {t('dropToSide')}
              </div>
            ) : undefined
          }
          onBack={() => setMobileEditor(false)}
          onAction={(action) => {
            void perform(action);
          }}
          onNew={create}
          notify={notify}
        />
        {splitNote && (
          <NotePanel
            key={splitNote.id}
            note={splitNote}
            store={store}
            status={snapshot.status}
            folders={data.folders}
            tagCounts={tagCounts}
            preferences={preferences}
            dark={dark}
            onPreferences={onPreferences}
            onBack={() => setSplitId(null)}
            onAction={(action) => {
              void perform(action, splitNote.id);
            }}
            onNew={create}
            notify={notify}
            onClose={() => setSplitId(null)}
          />
        )}
      </div>
      <nav className="mobile-bottom">
        <button
          className={location.view === 'inbox' ? 'active' : ''}
          aria-current={location.view === 'inbox' ? 'page' : undefined}
          onClick={() => navigate({ view: 'inbox' })}
        >
          <TrayIcon />
          {t('inbox')}
        </button>
        <button
          onClick={() => {
            setMobileNav(true);
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLElement>('.folder-tree [tabindex="0"], .section-label button')
                ?.focus(),
            );
          }}
        >
          <FolderIcon />
          {t('folders')}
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
      <div className="toast-region" role="status">
        {toast && (
          <div
            className="toast"
            onPointerEnter={() => setToastHeld(true)}
            onPointerLeave={() => setToastHeld(false)}
            onFocus={() => setToastHeld(true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setToastHeld(false);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setToast(null);
            }}
          >
            {toast.tone === 'error' ? (
              <WarningCircleIcon className="toast-icon error" aria-hidden />
            ) : (
              <CheckCircleIcon className="toast-icon" aria-hidden />
            )}
            <span>{toast.message}</span>
            {toast.undo && (
              <button
                onClick={() => {
                  toast.undo?.();
                  setToast(null);
                }}
              >
                <ArrowUUpLeftIcon aria-hidden />
                {t('undo')}
              </button>
            )}
            <button className="icon-button" aria-label={t('close')} onClick={() => setToast(null)}>
              <XIcon />
            </button>
          </div>
        )}
      </div>
      {['syncError', 'sessionExpired', 'storageError'].includes(snapshot.status) && (
        <div className="sync-banner" role="alert">
          <WarningCircleIcon aria-hidden />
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
          onShortcuts={() => {
            setSettings(false);
            setShortcuts(true);
          }}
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
                await store.erase();
                localStorage.removeItem(bootstrapKey);
                onLoggedOut();
              })
              .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
          }}
        />
      )}
      {commandsOpen && (
        <CommandPalette
          items={switcherItems()}
          search={searchNotes}
          onClose={() => setCommandsOpen(false)}
        />
      )}
      {movingFolder && (
        <MoveFolderDialog
          folder={movingFolder}
          folders={data.folders}
          onClose={() => setMovingFolder(null)}
          onMove={saveFolder}
        />
      )}
      {shared !== null && (
        <Dialog title={t('sharedTitle')} onClose={() => setShared(null)}>
          <div className="revision-preview">
            <pre>{shared}</pre>
          </div>
          <div className="dialog-actions">
            <button data-dialog-close>{t('cancel')}</button>
            <button
              data-autofocus
              className="primary"
              onClick={() => {
                const note = store.create({ content: shared });
                setShared(null);
                historyMode.current = 'push';
                setSelectedId(note.id);
                setMobileEditor(true);
              }}
            >
              {t('sharedCreate')}
            </button>
          </div>
        </Dialog>
      )}
      {deleting && selectedNote && (
        <DeleteForeverDialog
          onCancel={() => setDeleting(false)}
          onConfirm={() => {
            void store
              .flushOrThrow()
              .then(async () => {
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
              .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
          }}
        />
      )}
      {clearingTrash && (
        <DeleteForeverDialog
          title={t('clearTrashTitle')}
          body={t('clearTrashBody')}
          confirmLabel={t('clearTrash')}
          onCancel={() => setClearingTrash(false)}
          onConfirm={() => {
            void store
              .flushOrThrow()
              .then(async () => {
                const result = await api('/trash', z.object({ ids: z.array(z.string().uuid()) }), {
                  method: 'DELETE',
                  body: JSON.stringify({ confirmation: 'DELETE' }),
                });
                setClearingTrash(false);
                for (const id of result.ids) await store.remove(id);
                if (selectedId && result.ids.includes(selectedId)) {
                  setSelectedId(null);
                  setMobileEditor(false);
                }
                setSelected(new Set());
                setRows([]);
                setNext(null);
                reloadOrganisation();
                refresh();
                notify(t('trashCleared'));
              })
              .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
          }}
        />
      )}
      {bulkDialog && (
        <BulkDialog
          kind={bulkDialog}
          folders={data.folders}
          tags={data.tags}
          onClose={() => setBulkDialog(null)}
          onSubmit={(fields) => {
            void bulk(fields).catch((error: unknown) =>
              notify(t(errorKey(error)), undefined, 'error'),
            );
          }}
        />
      )}
      {shortcuts && <ShortcutsDialog onClose={() => setShortcuts(false)} />}
    </div>
  );
}
