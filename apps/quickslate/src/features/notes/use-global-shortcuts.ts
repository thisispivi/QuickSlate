import { useEffect, useRef } from 'react';
import { shortcutFor } from './shortcuts';
import type { Bindings, ShortcutId } from './shortcuts';

/**
 * Runs the handler for each global keyboard shortcut under the given bindings. Only the command
 * palette shortcut works while a dialog is open, and none while a shortcut is being recorded.
 * Handlers and bindings may change on every render.
 */
export function useGlobalShortcuts(
  bindings: Bindings,
  handlers: Record<ShortcutId, (event: KeyboardEvent) => void>,
) {
  const current = useRef({ bindings, handlers });
  current.current = { bindings, handlers };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-recording]')) return;
      const shortcut = shortcutFor(event, current.current.bindings);
      if (!shortcut) return;
      if (shortcut !== 'commands' && document.querySelector('dialog[open]')) return;
      event.preventDefault();
      event.stopPropagation();
      current.current.handlers[shortcut](event);
    };
    window.addEventListener('keydown', listener, { capture: true });
    return () => window.removeEventListener('keydown', listener, { capture: true });
  }, []);
}
