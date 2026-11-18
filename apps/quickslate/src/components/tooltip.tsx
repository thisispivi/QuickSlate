import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface ActiveTooltip {
  target: HTMLElement;
  container: HTMLElement;
  label: string;
  x: number;
  y: number;
  above: boolean;
}

const selector =
  '[data-tooltip], button[title], button.icon-button[aria-label], button.folder-toggle[aria-label], button.mobile-capture[aria-label]';

export function Tooltip() {
  const [active, setActive] = useState<ActiveTooltip | null>(null);

  useEffect(() => {
    const show = (event: Event) => {
      const target =
        event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null;
      if (!target || target.matches(':disabled')) return;
      const label =
        target.dataset.tooltip ?? target.getAttribute('title') ?? target.getAttribute('aria-label');
      if (!label) return;
      if (target.hasAttribute('title')) {
        target.setAttribute('aria-label', label);
        target.removeAttribute('title');
      }
      const rect = target.getBoundingClientRect();
      const halfWidth = Math.min(130, (window.innerWidth - 24) / 2);
      setActive({
        target,
        container: target.closest('dialog') ?? document.body,
        label,
        x: Math.max(
          halfWidth + 12,
          Math.min(window.innerWidth - halfWidth - 12, rect.left + rect.width / 2),
        ),
        y: rect.top >= 56 ? rect.top - 8 : rect.bottom + 8,
        above: rect.top >= 56,
      });
    };
    const hide = (event: Event) => {
      setActive((previous) => {
        if (!previous) return null;
        if (
          event instanceof PointerEvent &&
          event.relatedTarget instanceof Node &&
          previous.target.contains(event.relatedTarget)
        )
          return previous;
        return null;
      });
    };
    document.addEventListener('pointerover', show);
    document.addEventListener('focusin', show);
    document.addEventListener('pointerout', hide);
    document.addEventListener('focusout', hide);
    document.addEventListener('click', hide);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      document.removeEventListener('pointerover', show);
      document.removeEventListener('focusin', show);
      document.removeEventListener('pointerout', hide);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('click', hide);
      document.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, []);

  if (!active) return null;
  return createPortal(
    <span
      className="tooltip"
      role="tooltip"
      style={{
        left: active.x,
        top: active.y,
        transform: `translate(-50%, ${active.above ? '-100%' : '0'})`,
      }}
    >
      {active.label}
    </span>,
    active.container,
  );
}
