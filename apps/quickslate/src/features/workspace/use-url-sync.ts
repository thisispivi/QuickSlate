import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { z } from 'zod';
import { useI18n } from '../../i18n/context';
import type { DraftStore } from '../sync/draft-store';
import type { Notify } from '../../components/toast';
import type { NoteLocation } from '../notes/note-location';
import { readUrl, urlFor } from '../notes/url-state';

/**
 * Writes the location and open note to the address bar, pushing a history entry when
 * `historyMode` asks for one and replacing it otherwise, and restores them on Back and Forward.
 */
export function useUrlSync({
  ready,
  location,
  selectedId,
  historyMode,
  onPopState,
}: {
  ready: boolean;
  location: NoteLocation;
  selectedId: string | null;
  historyMode: RefObject<'push' | 'replace'>;
  onPopState: (location: NoteLocation, note: string | null) => void;
}) {
  const popState = useRef(onPopState);
  popState.current = onPopState;
  useEffect(() => {
    if (!ready) return;
    const url = urlFor(location, selectedId);
    const mode = historyMode.current;
    historyMode.current = 'replace';
    if (url === `${window.location.pathname}${window.location.search}`) return;
    if (mode === 'push') history.pushState(null, '', url);
    else history.replaceState(null, '', url);
  }, [ready, location, selectedId, historyMode]);
  useEffect(() => {
    const restore = () => {
      const { location: next, note } = readUrl(window.location.search);
      historyMode.current = 'replace';
      popState.current(next, note);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [historyMode]);
}

/**
 * Opens the offline store once, then either offers text shared to the app as a new note or
 * restores the location and note from the address, falling back to the last open note.
 */
export function useStartup({
  store,
  lastNote,
  openNote,
  notify,
  onReady,
  onShared,
  onLocation,
}: {
  store: DraftStore;
  lastNote: string | null;
  openNote: (id: string, record: boolean) => Promise<void>;
  notify: Notify;
  onReady: () => void;
  onShared: (content: string) => void;
  onLocation: (location: NoteLocation) => void;
}) {
  const { t } = useI18n();
  const [restored, setRestored] = useState(false);
  const startup = useRef({ lastNote, openNote, notify, t, onReady, onShared, onLocation });
  useEffect(() => {
    const { lastNote, openNote, notify, t, onReady, onShared, onLocation } = startup.current;
    let alive = true;
    void store
      .initialise()
      .then(async () => {
        if (!alive) return;
        onReady();
        if (store.getSnapshot().unreadable) notify(t('storageUnreadable'), undefined, 'error');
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
          if (content) onShared(content);
          return;
        }
        const fromUrl = readUrl(url.search);
        onLocation(fromUrl.location);
        const listed = ['view', 'folder', 'tag'].some((key) => url.searchParams.has(key));
        if (fromUrl.note) await openNote(fromUrl.note, false);
        else if (!listed && lastNote && z.uuid().safeParse(lastNote).success)
          await store.open(lastNote).then(
            () => openNote(lastNote, false),
            () => undefined,
          );
      })
      .catch(() => notify(t('storageError'), undefined, 'error'))
      .finally(() => {
        if (alive) setRestored(true);
      });
    return () => {
      alive = false;
      store.dispose();
    };
  }, [store]);
  return restored;
}
