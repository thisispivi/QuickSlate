import type { KeyboardEvent } from 'react';

type Orientation = 'vertical' | 'horizontal' | 'both';

/**
 * Roving tabindex for a composite widget with one Tab stop: moves focus among `items` with
 * the arrow keys of `orientation`, Home and End. The caller renders `tabIndex` 0 on one item
 * only. Returns the item it focused, or null when the key is not a navigation key.
 */
export function moveFocus(
  event: KeyboardEvent,
  items: HTMLElement[],
  orientation: Orientation,
): HTMLElement | null {
  const current = items.findIndex((item) => item === document.activeElement);
  if (current < 0 || event.altKey || event.ctrlKey || event.metaKey) return null;
  const forward =
    (orientation !== 'horizontal' && event.key === 'ArrowDown') ||
    (orientation !== 'vertical' && event.key === 'ArrowRight');
  const backward =
    (orientation !== 'horizontal' && event.key === 'ArrowUp') ||
    (orientation !== 'vertical' && event.key === 'ArrowLeft');
  const index =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : forward
          ? Math.min(current + 1, items.length - 1)
          : backward
            ? Math.max(current - 1, 0)
            : null;
  const target = index === null ? undefined : items[index];
  if (!target) return null;
  event.preventDefault();
  target.focus();
  return target;
}
