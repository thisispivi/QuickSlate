import { deleteDB, openDB } from 'idb';
import type { DBSchema } from 'idb';
import { z } from 'zod';
import { noteSchema, saveResultSchema, blankNote } from '../../shared/contracts';
import type { Note, NoteFields, SaveResult } from '../../shared/contracts';
import { api, ApiError, isPermanent } from './api';
import { syncInlineTags } from '../../shared/inline-tags';

const draftSchema = z.object({
  key: z.string(),
  note: noteSchema,
  mutationId: z.uuid(),
  baseVersion: z.number().int().nonnegative(),
  checkpoint: z.boolean().optional(),
});
type Draft = z.infer<typeof draftSchema>;
interface LocalDatabase extends DBSchema {
  notes: { key: string; value: Note };
  drafts: { key: string; value: Draft };
  metadata: { key: string; value: unknown };
}
export type SyncStatus =
  'saved' | 'saving' | 'offline' | 'syncing' | 'syncError' | 'sessionExpired' | 'storageError';
interface DraftSnapshot {
  notes: ReadonlyMap<string, Note>;
  status: SyncStatus;
  conflicts: number;
  pending: number;
  queued: ReadonlySet<string>;
  rejected: ReadonlySet<string>;
  unreadable: number;
}

/**
 * Reads cached records one at a time. Invalid notes are reported by key so they can be dropped
 * and fetched again; invalid drafts are only counted, since they stay in storage untouched.
 */
export function parseCache(notes: [IDBValidKey, unknown][], drafts: unknown[]) {
  const valid: Note[] = [];
  const stale: IDBValidKey[] = [];
  for (const [key, value] of notes) {
    const parsed = noteSchema.safeParse(value);
    if (parsed.success) valid.push(parsed.data);
    else stale.push(key);
  }
  const queued: Draft[] = [];
  let unreadable = 0;
  for (const value of drafts) {
    const parsed = draftSchema.safeParse(value);
    if (parsed.success) queued.push(parsed.data);
    else unreadable += 1;
  }
  return { notes: valid, stale, drafts: queued, unreadable };
}

/** The draft to send again after the server reports that its folder no longer exists. */
export function moveToInbox(draft: Draft): Draft {
  return { ...draft, note: { ...draft.note, folderId: null }, mutationId: crypto.randomUUID() };
}

/** Reconciles a save without discarding typing performed while the request was in flight. */
export function acknowledgeDraft(
  current: Draft,
  sent: Draft,
  result: SaveResult,
): { note: Note; draft: Draft | null } {
  const saved = result.conflict ?? result.note;
  if (current.mutationId === sent.mutationId) return { note: saved, draft: null };
  const note = {
    ...current.note,
    id: saved.id,
    version: saved.version,
    createdAt: saved.createdAt,
  };
  return {
    note,
    draft: {
      ...current,
      note,
      baseVersion: saved.version,
      mutationId: crypto.randomUUID(),
      checkpoint: current.checkpoint && !sent.checkpoint ? true : undefined,
    },
  };
}

/**
 * Applies changed fields to the store's newest copy of a note. Callers may hold an older copy,
 * such as an editor firing before React re-renders, and must not undo fields they did not change.
 */
export function applyEdit(
  notes: ReadonlyMap<string, Note>,
  note: Note,
  fields: Partial<NoteFields>,
): Note {
  const latest = notes.get(note.id) ?? note;
  const tags =
    fields.content === undefined
      ? fields.tags
      : syncInlineTags(latest.content, fields.content, fields.tags ?? latest.tags);
  return {
    ...latest,
    ...fields,
    ...(tags ? { tags } : {}),
    updatedAt: new Date().toISOString(),
  };
}

export function createDraftStore(userId: string) {
  const name = `quickslate-${userId}`;
  const database = openDB<LocalDatabase>(name, 1, {
    upgrade(db) {
      db.createObjectStore('notes', { keyPath: 'id' });
      db.createObjectStore('drafts', { keyPath: 'key' });
      db.createObjectStore('metadata');
    },
    blocking() {
      void database.then((db) => db.close());
    },
  });
  const tabKey = name + '-tab';
  const navigation = performance.getEntriesByType('navigation')[0];
  const reload = navigation instanceof PerformanceNavigationTiming && navigation.type === 'reload';
  const previous = !navigator.locks && reload ? sessionStorage.getItem(tabKey) : null;
  const tabId = previous ?? crypto.randomUUID();
  if (!navigator.locks) sessionStorage.setItem(tabKey, tabId);
  const lifetime = new AbortController();

  function claim(owner: string) {
    return new Promise<boolean>((resolve, reject) => {
      void navigator.locks
        .request(`${name}-drafts-${owner}`, { ifAvailable: true }, (lock) => {
          resolve(Boolean(lock));
          if (!lock || lifetime.signal.aborted) return;
          return new Promise<void>((release) => {
            lifetime.signal.addEventListener('abort', () => release(), { once: true });
          });
        })
        .catch(reject);
    });
  }

  const prefix = `quickslate-journal:${userId}:`;
  const listeners = new Set<() => void>();
  const drafts = new Map<string, Draft>();
  let snapshot: DraftSnapshot = {
    notes: new Map(),
    status: navigator.onLine ? 'saved' : 'offline',
    conflicts: 0,
    pending: 0,
    queued: new Set(),
    rejected: new Set(),
    unreadable: 0,
  };
  const rejected = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let disposed = false;
  let persistence: Promise<unknown> = Promise.resolve();

  function publish(notes = snapshot.notes, status = snapshot.status) {
    snapshot = {
      ...snapshot,
      notes: new Map(notes),
      status,
      pending: drafts.size,
      queued: new Set([...drafts.values()].map((draft) => draft.note.id)),
      rejected: new Set(rejected),
    };
    listeners.forEach((listener) => listener());
  }

  function queuePersistence(operation: () => Promise<unknown>) {
    persistence = persistence.then(operation).catch(() => {
      publish(snapshot.notes, 'storageError');
    });
    return persistence;
  }

  function journal(draft: Draft) {
    try {
      localStorage.setItem(prefix + draft.key, JSON.stringify(draft));
    } catch {
      publish(snapshot.notes, 'storageError');
    }
    void queuePersistence(async () => {
      const db = await database;
      const tx = db.transaction(['notes', 'drafts'], 'readwrite');
      await tx.objectStore('notes').put(draft.note);
      await tx.objectStore('drafts').put(draft);
      await tx.done;
    });
  }

  async function initialise() {
    if (navigator.locks) await claim(tabId);
    const db = await database;
    await db.delete('metadata', IDBKeyRange.bound('list:', 'list:\uffff'));
    const keys = await db.getAllKeys('notes');
    const values = await db.getAll('notes');
    const cache = parseCache(
      keys.map((key, index) => [key, values[index]]),
      await db.getAll('drafts'),
    );
    if (cache.stale.length) {
      const tx = db.transaction('notes', 'readwrite');
      await Promise.all([...cache.stale.map((key) => tx.store.delete(key as string)), tx.done]);
    }
    const notes = new Map(cache.notes.map((note) => [note.id, note]));
    for (const draft of cache.drafts) drafts.set(draft.key, draft);
    let unreadable = cache.unreadable;
    for (const key of Object.keys(localStorage).filter((key) => key.startsWith(prefix))) {
      try {
        const draft = draftSchema.parse(JSON.parse(localStorage.getItem(key) ?? 'null') as unknown);
        drafts.set(draft.key, draft);
      } catch {
        if (!drafts.has(key.slice(prefix.length))) unreadable += 1;
      }
    }
    const owners = new Map<string, boolean>([[tabId, true]]);
    if (navigator.locks)
      for (const key of drafts.keys()) {
        const owner = key.split(':')[0] ?? '';
        if (!owners.has(owner)) owners.set(owner, await claim(owner));
        if (!owners.get(owner)) drafts.delete(key);
      }
    snapshot = { ...snapshot, unreadable };
    const recovered = [...drafts.values()].sort((a, b) =>
      a.note.updatedAt.localeCompare(b.note.updatedAt),
    );
    for (const draft of recovered) notes.set(draft.note.id, draft.note);
    publish(notes, navigator.onLine ? (drafts.size ? 'saving' : 'saved') : 'offline');
    void sync();
  }

  function pendingDraft(id: string) {
    return [...drafts.values()].find((draft) => draft.note.id === id);
  }

  function edit(note: Note, fields: Partial<NoteFields>, options: { checkpoint?: boolean } = {}) {
    const key = `${tabId}:${note.id}`;
    const current = drafts.get(key);
    const own =
      current?.note.id === note.id
        ? current
        : [...drafts.values()]
            .filter(
              (draft) =>
                draft.note.id === note.id && (navigator.locks || draft.key.startsWith(tabId + ':')),
            )
            .sort((a, b) => b.note.updatedAt.localeCompare(a.note.updatedAt))[0];
    const ownKey = own?.key ?? (current ? `${key}:${crypto.randomUUID()}` : key);
    const next = applyEdit(snapshot.notes, note, fields);
    const draft: Draft = {
      key: ownKey,
      note: next,
      baseVersion: own?.baseVersion ?? next.version,
      mutationId: crypto.randomUUID(),
      checkpoint: options.checkpoint || own?.checkpoint ? true : undefined,
    };
    drafts.set(ownKey, draft);
    const notes = new Map(snapshot.notes).set(next.id, next);
    publish(notes, navigator.onLine ? 'saving' : 'offline');
    journal(draft);
    clearTimeout(timer);
    timer = setTimeout(() => {
      void sync();
    }, 800);
    return next;
  }

  async function syncUnlocked() {
    if (disposed || running) return;
    running = true;
    try {
      await persistence;
      if (!navigator.onLine) {
        publish(snapshot.notes, 'offline');
        return;
      }
      const save = (draft: Draft) =>
        api(`/notes/${draft.note.id}`, saveResultSchema, {
          method: 'PUT',
          body: JSON.stringify({
            ...draft.note,
            baseVersion: draft.baseVersion,
            mutationId: draft.mutationId,
            ...(draft.checkpoint && { checkpoint: true }),
          }),
        });
      const retryLater = (error: unknown) =>
        error instanceof ApiError &&
        ((error.status === 0 && error.code === 'timeout') ||
          error.status === 408 ||
          error.status === 409 ||
          error.status >= 500);
      let serverError = false;
      for (const [key, queued] of [...drafts]) {
        publish(snapshot.notes, 'syncing');
        const db = await database;
        const persisted = await db.get('drafts', key);
        const recovery = localStorage.getItem(prefix + key);
        const foreign = !navigator.locks && !key.startsWith(tabId + ':');
        if (
          (!persisted && !recovery) ||
          (foreign &&
            (recovery
              ? draftSchema.safeParse(JSON.parse(recovery)).data?.mutationId
              : persisted?.mutationId) !== queued.mutationId)
        ) {
          drafts.delete(key);
          continue;
        }
        let sent = queued;
        let result: SaveResult;
        try {
          result = await save(sent);
        } catch (error) {
          if (retryLater(error)) {
            serverError = true;
            continue;
          }
          if (!isPermanent(error)) throw error;
          const latest = drafts.get(key) ?? sent;
          if (!(
            error instanceof ApiError &&
            error.code === 'folderMissing' &&
            latest.note.folderId
          )) {
            rejected.add(sent.note.id);
            continue;
          }
          sent = moveToInbox(latest);
          drafts.set(key, sent);
          journal(sent);
          publish(new Map(snapshot.notes).set(sent.note.id, sent.note), 'syncing');
          try {
            result = await save(sent);
          } catch (again) {
            if (retryLater(again)) {
              serverError = true;
              continue;
            }
            if (!isPermanent(again)) throw again;
            rejected.add(sent.note.id);
            continue;
          }
        }
        rejected.delete(sent.note.id);
        const current = drafts.get(key) ?? sent;
        if (
          foreign &&
          (localStorage.getItem(prefix + key) !== recovery ||
            (await db.get('drafts', key))?.mutationId !== persisted?.mutationId)
        ) {
          drafts.delete(key);
          continue;
        }
        const acknowledged = acknowledgeDraft(current, sent, result);
        const notes = new Map(snapshot.notes);
        notes.set(result.note.id, result.note);
        notes.set(acknowledged.note.id, acknowledged.note);
        for (const pending of drafts.values()) {
          if (pending.key !== key && pending.note === snapshot.notes.get(sent.note.id))
            notes.set(sent.note.id, pending.note);
        }
        if (result.conflict) snapshot = { ...snapshot, conflicts: snapshot.conflicts + 1 };
        drafts.delete(key);
        if (acknowledged.draft) {
          drafts.set(key, acknowledged.draft);
          journal(acknowledged.draft);
        } else {
          localStorage.removeItem(prefix + key);
          void queuePersistence(async () => {
            const tx = db.transaction('drafts', 'readwrite');
            const saved = await tx.store.get(key);
            if (!foreign || saved?.mutationId === persisted?.mutationId) await tx.store.delete(key);
            await tx.done;
          });
        }
        publish(notes, drafts.size ? 'saving' : 'saved');
        await queuePersistence(async () => {
          await db.put('notes', notes.get(result.note.id) ?? result.note);
          if (acknowledged.note.id !== result.note.id) await db.put('notes', acknowledged.note);
        });
      }
      const stuck = [...drafts.values()].every((draft) => rejected.has(draft.note.id));
      publish(
        snapshot.notes,
        !drafts.size ? 'saved' : serverError || stuck ? 'syncError' : 'saving',
      );
    } catch (error) {
      publish(
        snapshot.notes,
        error instanceof ApiError && error.status === 401
          ? 'sessionExpired'
          : navigator.onLine
            ? 'syncError'
            : 'offline',
      );
    } finally {
      running = false;
      if (drafts.size && !disposed) {
        clearTimeout(timer);
        timer = setTimeout(
          () => {
            void sync();
          },
          snapshot.status === 'saving' ? 800 : 10_000,
        );
      }
    }
  }

  async function sync() {
    if (navigator.locks) await navigator.locks.request(`quickslate-sync-${userId}`, syncUnlocked);
    else await syncUnlocked();
  }

  async function open(id: string) {
    const local = snapshot.notes.get(id);
    if (local) return local;
    const note = await api(`/notes/${id}`, noteSchema);
    await (await database).put('notes', note);
    publish(new Map(snapshot.notes).set(id, note));
    return note;
  }

  async function refresh(id: string) {
    if (pendingDraft(id)) return;
    const before = snapshot.notes.get(id);
    try {
      const note = await api(`/notes/${id}`, noteSchema);
      if (snapshot.notes.get(id) !== before) return;
      await (await database).put('notes', note);
      if (snapshot.notes.get(id) === before) publish(new Map(snapshot.notes).set(id, note));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401)
        publish(snapshot.notes, 'sessionExpired');
      if (
        error instanceof ApiError &&
        error.status === 404 &&
        before &&
        before.version > 0 &&
        snapshot.notes.get(id) === before
      )
        await remove(id).catch(() => publish(snapshot.notes, 'storageError'));
    }
  }

  async function accept(note: Note) {
    const before = snapshot.notes.get(note.id);
    if (!pendingDraft(note.id)) await (await database).put('notes', note);
    const pending = pendingDraft(note.id);
    if (pending) {
      const rebased = {
        ...pending,
        baseVersion: note.version,
        note: { ...pending.note, version: note.version },
        mutationId: crypto.randomUUID(),
      };
      drafts.set(pending.key, rebased);
      journal(rebased);
      publish(new Map(snapshot.notes).set(note.id, rebased.note));
      return;
    }
    if (snapshot.notes.get(note.id) === before) publish(new Map(snapshot.notes).set(note.id, note));
  }

  async function remove(id: string) {
    if (pendingDraft(id)) throw new Error('pendingChanges');
    const before = snapshot.notes.get(id);
    await (await database).delete('notes', id);
    if (snapshot.notes.get(id) !== before) return;
    const notes = new Map(snapshot.notes);
    notes.delete(id);
    publish(notes);
  }

  const onOnline = () => {
    void sync();
  };
  const onOffline = () => publish(snapshot.notes, 'offline');
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') void sync();
  };
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisibility);
  const retry = setInterval(() => {
    if (drafts.size) void sync();
  }, 30_000);
  function dispose() {
    disposed = true;
    lifetime.abort();
    clearTimeout(timer);
    clearInterval(retry);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    document.removeEventListener('visibilitychange', onVisibility);
  }
  return {
    initialise,
    edit,
    open,
    refresh,
    accept,
    remove,
    sync,
    /**
     * Starts a note. With nothing but a folder it stays in memory, unsaved, until its first edit,
     * so an abandoned empty note leaves nothing behind; any other field saves it at once.
     */
    create(fields: Partial<NoteFields> = {}) {
      if (Object.keys(fields).some((key) => key !== 'folderId')) return edit(blankNote(), fields);
      const note = { ...blankNote(), ...fields };
      publish(new Map(snapshot.notes).set(note.id, note));
      return note;
    },
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async flush() {
      clearTimeout(timer);
      await sync();
      return (
        drafts.size === 0 &&
        (await (await database).count('drafts')) === 0 &&
        !Object.keys(localStorage).some((key) => key.startsWith(prefix))
      );
    },
    /** Sends every queued draft and throws `pendingChanges` if any is still unsent afterwards. */
    async flushOrThrow() {
      clearTimeout(timer);
      await sync();
      if (drafts.size) throw new Error('pendingChanges');
    },
    async metadata(key: string) {
      return (await database).get('metadata', key);
    },
    async setMetadata(key: string, value: unknown) {
      await (await database).put('metadata', value, key);
    },
    dispose,
    async erase() {
      dispose();
      (await database).close();
      await deleteDB(name);
      for (const key of Object.keys(localStorage).filter((key) => key.startsWith(prefix)))
        localStorage.removeItem(key);
    },
  };
}

export type DraftStore = ReturnType<typeof createDraftStore>;
