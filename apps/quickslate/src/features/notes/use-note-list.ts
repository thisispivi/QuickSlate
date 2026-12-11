import { useCallback, useEffect, useRef, useState } from 'react';
import { listSchema } from '../../shared/contracts';
import type { NoteSummary, Preferences } from '../../shared/contracts';
import { api } from '../sync/api';
import type { DraftStore } from '../sync/draft-store';
import type { Location } from './sidebar';

interface ListScope {
  location: Location;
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
 * calls `onPoll`. Results are cached in the offline store's metadata.
 */
export function useNoteList({
  ready,
  store,
  onPoll,
  location,
  query,
  scoped,
  sort,
}: ListScope & { ready: boolean; store: DraftStore; onPoll: () => void }) {
  const [rows, setRows] = useState<NoteSummary[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const refresh = useCallback(() => setRefreshCount((value) => value + 1), []);
  const reset = useCallback(() => {
    setRows([]);
    setNext(null);
  }, []);
  const listed = useRef('');
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const params = listParams({ location, query, scoped, sort });
    const changed = listed.current !== String(params);
    listed.current = String(params);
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
  }, [ready, location, query, scoped, sort, refreshCount, store]);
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
    setRows((previous) => [...previous, ...result.notes]);
    setNext(result.next);
  };
  return { rows, next, loading, refreshCount, refresh, reset, loadMore };
}
