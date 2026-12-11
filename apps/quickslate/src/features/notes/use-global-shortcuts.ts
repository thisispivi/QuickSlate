import { useEffect, useRef } from 'react';
import { shortcutFor } from './shortcuts';
import type { ShortcutId } from './shortcuts';

/**
 * Runs the handler for each global keyboard shortcut. Only the command palette shortcut works
 * while a dialog is open. Handlers may change on every render.
 */
export function useGlobalShortcuts(handlers: Record<ShortcutId, (event: KeyboardEvent) => void>) {
  const current = useRef(handlers);
  current.current = handlers;
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const shortcut = shortcutFor(event);
      if (!shortcut) return;
      if (shortcut !== 'commands' && document.querySelector('dialog[open]')) return;
      event.preventDefault();
      event.stopPropagation();
      current.current[shortcut](event);
    };
    window.addEventListener('keydown', listener, { capture: true });
    return () => window.removeEventListener('keydown', listener, { capture: true });
  }, []);
}
