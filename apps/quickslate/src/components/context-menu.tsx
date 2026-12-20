import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import { CheckIcon } from '@phosphor-icons/react';
import { moveFocus } from './roving';

export interface MenuItem {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  danger?: boolean;
  checked?: boolean;
  run: () => void;
}

/**
 * A menu opened at a point, for right-click, long-press and Shift F10. It focuses its first item,
 * moves with the arrow keys, and closes on Escape, Tab, an outside press, wheel or touch scrolling
 * and resizing,
 * then returns focus to `returnFocus` unless an item moved focus elsewhere.
 */
export function ContextMenu({
  label,
  x,
  y,
  items,
  returnFocus,
  onClose,
}: {
  label: string;
  x: number;
  y: number;
  items: MenuItem[];
  returnFocus: HTMLElement | null;
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const rect = menu.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition({
      left: Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)),
    });
    (
      menu.current?.querySelector<HTMLElement>('[aria-checked="true"]') ??
      menu.current?.querySelector<HTMLElement>('[role^="menuitem"]')
    )?.focus();
  }, [x, y, label]);
  useEffect(() => {
    const close = (event: Event) => {
      if (event.target instanceof Node && menu.current?.contains(event.target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('wheel', close, true);
    document.addEventListener('touchmove', close, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('wheel', close, true);
      document.removeEventListener('touchmove', close, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);
  const dismiss = () => {
    onClose();
    returnFocus?.focus();
  };
  return (
    <div
      ref={menu}
      className="dropdown context-menu"
      role="menu"
      aria-label={label}
      style={position}
      onKeyDown={(event) => {
        const entries = [
          ...event.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]'),
        ];
        if (moveFocus(event, entries, 'vertical')) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          dismiss();
        }
        if (event.key === 'Tab') dismiss();
      }}
    >
      {items.map(({ id, label: text, icon: Icon, danger, checked, run }) => (
        <button
          key={id}
          role={checked === undefined ? 'menuitem' : 'menuitemradio'}
          aria-checked={checked}
          tabIndex={-1}
          className={danger ? 'danger' : ''}
          onClick={() => {
            dismiss();
            run();
          }}
        >
          <Icon aria-hidden />
          {text}
          {checked && <CheckIcon className="menu-check" aria-hidden />}
        </button>
      ))}
    </div>
  );
}
