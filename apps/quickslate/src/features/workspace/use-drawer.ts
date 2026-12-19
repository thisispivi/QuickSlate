import { useEffect } from 'react';

/**
 * In compact mode, closes the revealed sidebar once the pointer leaves it or on Escape. On
 * phones, while the navigation drawer is open, makes everything behind it inert, focuses its
 * first item, closes it on Escape and returns focus to the menu button.
 */
export function useDrawer({
  compact,
  peek,
  setPeek,
  mobileNav,
  setMobileNav,
}: {
  compact: boolean;
  peek: boolean;
  setPeek: (peek: boolean) => void;
  mobileNav: boolean;
  setMobileNav: (open: boolean) => void;
}) {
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
  }, [compact, peek, setPeek]);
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
  }, [mobileNav, setMobileNav]);
}
