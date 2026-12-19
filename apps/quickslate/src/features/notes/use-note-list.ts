import { useCallback, useEffect, useRef, useState } from 'react';
import { listSchema } from '../../shared/contracts';
import type { NoteSummary, Preferences } from '../../shared/contracts';
import { api } from '../sync/api';
import type { NoteLocation } from './note-location';

interface ListScope {
  location: NoteLocation;
  query: string;
  scoped: boolean;
  sort: Preferences['sort'];
}

export function listParams({ location, query, scoped, sort }: ListScope, offset = 0) {
  const params = new URLSearchParams({
    view: location.view,
    q: query,
    scope: scoped ? 'view' : 'all',
    sort,
  });
  if (offset) params.set('offset', String(offset));
  if (location.folder) params.set('folder', location.folder);
  for (const tag of location.tags ?? []) params.append('tag', tag);
  return params;
}

/**
 * The server's note list for a location and search: reloads when either changes (debounced
 * while typing), on `refresh()`, and every 20 seconds while the page is visible, when it also
 * calls `onPoll`.
 */
export function useNoteList({
  ready,
  onPoll,
  location,
  query,
  scoped,
  sort,
}: ListScope & { ready: boolean; onPoll: () => void }) {
  const [rows, setRows] = useState<NoteSummary[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const refresh = useCallback(() => setRefreshCount((value) => value + 1), []);
  const reset = useCallback(() => {
    loaded.current = 0;
    setRows([]);
    setNext(null);
  }, []);
  const listed = useRef('');
  const loaded = useRef(0);
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const scope = { location, query, scoped, sort };
    const params = listParams(scope);
    const changed = listed.current !== String(params);
    listed.current = String(params);
    if (changed) setLoading(true);
    const wanted = changed ? 0 : loaded.current;
    const load = async () => {
      const notes: NoteSummary[] = [];
      let offset: number | null = 0;
      do {
        const result: { notes: NoteSummary[]; next: number | null } = await api(
          `/notes?${listParams(scope, offset)}`,
          listSchema,
        );
        notes.push(...result.notes);
        offset = result.next;
      } while (offset !== null && notes.length < wanted);
      return { notes, next: offset };
    };
    const timeout = setTimeout(
      () => {
        void load()
          .then((result) => {
            if (!cancelled) {
              loaded.current = result.notes.length;
              setRows(result.notes);
              setNext(result.next);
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
  }, [ready, location, query, scoped, sort, refreshCount]);
  const poll = useRef(onPoll);
  poll.current = onPoll;
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      refresh();
      poll.current();
    }, 20_000);
    return () => clearInterval(timer);
  }, [refresh]);
  const loadMore = async () => {
    const result = await api(
      `/notes?${listParams({ location, query, scoped, sort }, next ?? 0)}`,
      listSchema,
    );
    setRows((previous) => {
      loaded.current = previous.length + result.notes.length;
      return [...previous, ...result.notes];
    });
    setNext(result.next);
  };
  return { rows, next, loading, refreshCount, refresh, reset, loadMore };
}
