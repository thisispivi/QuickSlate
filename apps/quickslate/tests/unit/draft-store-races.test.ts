import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useNoteActions } from '../../src/features/notes/use-note-actions';
import { blankNote } from '../../src/shared/contracts';
import { createDraftStore } from '../../src/features/sync/draft-store';

const db = vi.hoisted(() => {
  const put = vi.fn();
  const get = vi.fn();
  const remove = vi.fn();
  const store = { put, get, delete: remove };
  return {
    ...store,
    getAllKeys: () => Promise.resolve([]),
    getAll: vi.fn(),
    transaction: () => ({ store, objectStore: () => store, done: Promise.resolve() }),
  };
});
vi.mock('idb', () => ({ openDB: () => Promise.resolve(db) }));

const request = vi.fn<typeof fetch>();
let store: ReturnType<typeof createDraftStore>;
const network = { onLine: true };
beforeEach(() => {
  vi.resetAllMocks();
  network.onLine = true;
  vi.stubGlobal('navigator', network);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('PerformanceNavigationTiming', class {});
  vi.stubGlobal('sessionStorage', { setItem: vi.fn() });
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal('fetch', request);
  store = createDraftStore('test');
});
afterEach(() => {
  store.dispose();
  vi.unstubAllGlobals();
});

it.each(['refresh', 'accept', 'remove'] as const)(
  'keeps edits during the %s write',
  async (operation) => {
    const note = blankNote();
    if (operation === 'refresh') request.mockResolvedValueOnce(Response.json(note));
    const writing = operation === 'remove' ? db.delete : db.put;
    writing.mockImplementationOnce(() => {
      store.edit(note, { title: 'first' });
    });
    if (operation === 'accept') await store.accept(note);
    else await store[operation](note.id);
    expect(store.getSnapshot().notes.get(note.id)?.title).toBe('first');
    const next = store.edit(note, { content: 'second' });
    expect(next.title).toBe('first');
    request.mockResolvedValueOnce(Response.json({ note: next, conflict: null }));
    await store.sync();
    expect(db.put).toHaveBeenCalledWith(next);
    expect(request.mock.calls.at(-1)?.[1]?.body).toContain('"title":"first"');
    expect(store.getSnapshot().pending).toBe(0);
  },
);

it('refreshes, accepts and removes a clean cached note', async () => {
  const note = blankNote();
  request.mockResolvedValueOnce(Response.json(note));
  await store.refresh(note.id);
  expect(store.getSnapshot().notes.get(note.id)).toEqual(note);
  await store.accept({ ...note, version: 2 });
  expect(store.getSnapshot().notes.get(note.id)?.version).toBe(2);
  await store.remove(note.id);
  expect(store.getSnapshot().notes.has(note.id)).toBe(false);
  expect(db.delete).toHaveBeenCalledWith('notes', note.id);
});

it('skips refresh and refuses removal while rebasing pending edits', async () => {
  const note = store.create({ title: 'mine' });
  await store.refresh(note.id);
  await expect(store.remove(note.id)).rejects.toThrow('pendingChanges');
  expect(request).not.toHaveBeenCalled();
  await store.accept({ ...note, title: 'theirs', version: 4 });
  expect(store.getSnapshot().notes.get(note.id)).toMatchObject({ title: 'mine', version: 4 });
});

it('keeps edits made during the refresh request', async () => {
  const note = blankNote();
  request.mockImplementationOnce(() => {
    store.edit(note, { title: 'mine' });
    return Promise.resolve(Response.json(note));
  });
  await store.refresh(note.id);
  expect(store.getSnapshot().notes.get(note.id)?.title).toBe('mine');
  expect(db.put).not.toHaveBeenCalledWith('notes', note);
});

function failure(status: number, error = 'failure') {
  return Response.json({ error }, { status });
}

it.each([401, 500])('handles refresh status %i without dropping cached content', async (status) => {
  const note = blankNote();
  await store.accept(note);
  request.mockResolvedValueOnce(failure(status));
  await store.refresh(note.id);
  expect(store.getSnapshot().notes.get(note.id)).toEqual(note);
  expect(store.getSnapshot().status).toBe(status === 401 ? 'sessionExpired' : 'saved');
});

it.each([401, 429, 500, 422])('keeps unsent edits after status %i', async (status) => {
  const note = store.create({ title: 'draft' });
  request.mockResolvedValueOnce(failure(status));
  await store.sync();
  const state = store.getSnapshot();
  expect(state.status).toBe(status === 401 ? 'sessionExpired' : 'syncError');
  expect(state.queued.has(note.id)).toBe(true);
  expect(state.rejected.has(note.id)).toBe(status === 422);
});

it('continues after a timeout but stops after a network failure', async () => {
  const first = store.create({ title: 'first' });
  const second = store.create({ title: 'second' });
  request.mockRejectedValueOnce(new TypeError('offline'));
  await store.sync();
  expect(request).toHaveBeenCalledTimes(1);
  request
    .mockRejectedValueOnce(new DOMException('late', 'TimeoutError'))
    .mockResolvedValueOnce(Response.json({ note: second, conflict: null }));
  await store.sync();
  expect(store.getSnapshot().queued).toEqual(new Set([first.id]));
});

it.each([408, 409, 422, 500, 502])('sends the next change after status %i', async (status) => {
  const first = store.create({ title: 'first' });
  const note = store.create({ title: 'second' });
  request
    .mockResolvedValueOnce(failure(status))
    .mockResolvedValueOnce(Response.json({ note, conflict: null }));
  await store.sync();
  expect(store.getSnapshot().queued).toEqual(new Set([first.id]));
});

it.each([200, 422, 503])('retries a missing folder in Inbox, status %i', async (status) => {
  const note = store.create({ folderId: crypto.randomUUID(), title: 'moved' });
  request
    .mockResolvedValueOnce(failure(400, 'folderMissing'))
    .mockResolvedValueOnce(
      status === 200
        ? Response.json({ note: { ...note, folderId: null }, conflict: null })
        : failure(status),
    );
  await store.sync();
  expect(request.mock.calls[1]?.[1]?.body).toContain('"folderId":null');
  expect(store.getSnapshot().pending).toBe(status === 200 ? 0 : 1);
  expect(store.getSnapshot().rejected.has(note.id)).toBe(status === 422);
});

it.each(['read', 'save', 'cleanup'])('preserves new typing during %s', async (phase) => {
  const note = store.create({ title: 'first' });
  const edit = () => store.edit(note, { title: 'second' });
  if (phase === 'read') db.get.mockImplementationOnce(edit);
  if (phase === 'cleanup') db.delete.mockImplementationOnce(edit);
  request.mockImplementationOnce(() => {
    if (phase === 'save') edit();
    return Promise.resolve(Response.json({ note: { ...note, version: 1 }, conflict: null }));
  });
  await store.sync();
  expect(store.getSnapshot().notes.get(note.id)?.title).toBe('second');
  expect(store.getSnapshot().pending).toBe(1);
});

it('keeps typing in a conflict copy and retains the original', async () => {
  const note = store.create({ title: 'first' });
  const conflict = blankNote();
  request.mockImplementationOnce(() => {
    store.edit(note, { title: 'second' });
    return Promise.resolve(Response.json({ note, conflict }));
  });
  await store.sync();
  expect(store.getSnapshot().conflicts).toBe(1);
  expect(store.getSnapshot().notes.get(conflict.id)?.title).toBe('second');
  store.edit(note, { title: 'original' });
  expect(store.getSnapshot().pending).toBe(2);
});

it('skips offline, overlapping and disposed syncs', async () => {
  network.onLine = false;
  const note = store.create({ title: 'offline' });
  await store.sync();
  expect(store.getSnapshot().status).toBe('offline');
  network.onLine = true;
  request.mockResolvedValueOnce(Response.json({ note, conflict: null }));
  await Promise.all([store.sync(), store.sync()]);
  store.dispose();
  await store.sync();
  expect(request).toHaveBeenCalledTimes(1);
});

it.each(['gone', 'changed', 'replaced', 'unchanged'])(
  'checks a recovered foreign draft: %s',
  async (phase) => {
    vi.stubGlobal('IDBKeyRange', { bound: vi.fn() });
    network.onLine = false;
    const note = blankNote();
    const draft = {
      note,
      key: 'another:' + note.id,
      baseVersion: 0,
      mutationId: crypto.randomUUID(),
    };
    const newer = { ...draft, mutationId: crypto.randomUUID() };
    db.getAll.mockResolvedValueOnce([]).mockResolvedValueOnce([draft]);
    await store.initialise();
    await new Promise((resolve) => setTimeout(resolve, 0));
    network.onLine = true;
    db.get
      .mockResolvedValue(phase === 'replaced' ? newer : draft)
      .mockResolvedValueOnce(phase === 'gone' ? undefined : phase === 'changed' ? newer : draft);
    request.mockResolvedValueOnce(Response.json({ note, conflict: null }));
    await store.sync();
    expect(request).toHaveBeenCalledTimes(phase === 'gone' || phase === 'changed' ? 0 : 1);
    expect(db.delete).toHaveBeenCalledTimes(phase === 'unchanged' ? 2 : 1);
    expect(store.getSnapshot().pending).toBe(0);
  },
);

it('drops missing clean notes but preserves typing during a 404', async () => {
  const note = { ...blankNote(), version: 1 };
  await store.accept(note);
  request.mockResolvedValueOnce(failure(404));
  await store.refresh(note.id);
  expect(store.getSnapshot().notes.has(note.id)).toBe(false);
  expect(db.delete).toHaveBeenCalledWith('notes', note.id);
  await store.accept(note);
  request.mockImplementationOnce(() => {
    store.edit(note, { title: 'keep' });
    return Promise.resolve(failure(404));
  });
  await store.refresh(note.id);
  expect(store.getSnapshot().notes.get(note.id)?.title).toBe('keep');
  expect(store.getSnapshot().queued.has(note.id)).toBe(true);
});

vi.mock('react', () => ({ useState: (value: unknown) => [value, vi.fn()] }));
vi.mock('../../src/i18n/context', () => ({
  useI18n: () => ({ t: (key: string) => key }),
  errorKey: () => 'error',
}));

it('leaves the first note unchanged when opening the second fails', async () => {
  const first = blankNote();
  const second = blankNote();
  const notify = vi.fn();
  const open = vi
    .spyOn(store, 'open')
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new Error('offline'));
  const edit = vi.spyOn(store, 'edit');
  const actions = useNoteActions({
    store,
    notify,
    openNote: vi.fn(),
    selectedId: null,
    selected: new Set([first.id, second.id]),
    setSelected: vi.fn(),
  });
  actions.onBulk('trash');
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith('error', undefined, 'error'));
  expect(open).toHaveBeenCalledTimes(2);
  expect(edit).not.toHaveBeenCalled();
  expect(store.getSnapshot().pending).toBe(0);
});
