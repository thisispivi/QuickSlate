import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { blankNote } from '../../src/shared/contracts';
import { createDraftStore } from '../../src/features/sync/draft-store';

const db = vi.hoisted(() => {
  const put = vi.fn();
  const get = vi.fn();
  const remove = vi.fn();
  const store = { put, get, delete: remove };
  return {
    ...store,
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
