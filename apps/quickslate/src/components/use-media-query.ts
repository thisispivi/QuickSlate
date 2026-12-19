import { useSyncExternalStore } from 'react';

const queries = new Map<
  string,
  { matches: () => boolean; subscribe: (change: () => void) => () => void }
>();

export function useMediaQuery(query: string) {
  let entry = queries.get(query);
  if (!entry) {
    const list = matchMedia(query);
    entry = {
      matches: () => list.matches,
      subscribe: (change) => {
        list.addEventListener('change', change);
        return () => list.removeEventListener('change', change);
      },
    };
    queries.set(query, entry);
  }
  return useSyncExternalStore(entry.subscribe, entry.matches);
}
