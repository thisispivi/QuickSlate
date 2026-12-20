import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/context';
import { sidebarWidths } from '../../shared/contracts';

const step = 16;
const workspaceOf = (element: Element | null) =>
  element?.closest<HTMLElement>('.workspace') ?? null;
const showWidth = (element: Element | null, width: number | null) => {
  const workspace = workspaceOf(element);
  if (width === null) workspace?.style.removeProperty('--sidebar-width');
  else workspace?.style.setProperty('--sidebar-width', `${width}px`);
};
const clamp = (width: number) =>
  Math.round(Math.min(sidebarWidths.max, Math.max(sidebarWidths.min, width)));

export function SidebarResizer({
  width,
  onChange,
}: {
  width: number | null;
  onChange: (width: number | null) => void;
}) {
  const { t } = useI18n();
  const handle = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<number>(sidebarWidths.min);
  const [dragging, setDragging] = useState(false);

  const workspace = () => workspaceOf(handle.current);
  const apply = (value: number | null) => showWidth(handle.current, value);

  useEffect(() => {
    const element = handle.current;
    showWidth(element, width);
    return () => showWidth(element, null);
  }, [width]);

  useEffect(() => {
    const aside = handle.current?.parentElement;
    if (!aside) return;
    const observer = new ResizeObserver(([entry]) => {
      const size = entry?.borderBoxSize[0]?.inlineSize;
      if (size) setMeasured(Math.round(size));
    });
    observer.observe(aside);
    return () => observer.disconnect();
  }, []);

  const pointerWidth = (event: React.PointerEvent) =>
    clamp(event.clientX - (handle.current?.parentElement?.getBoundingClientRect().left ?? 0));
  const finish = (event: React.PointerEvent, commit: boolean) => {
    if (!dragging) return;
    setDragging(false);
    workspace()?.classList.remove('is-resizing');
    if (commit) onChange(pointerWidth(event));
    else apply(width);
  };
  const keys: Record<string, () => number | null> = {
    ArrowLeft: () => clamp(measured - step),
    ArrowRight: () => clamp(measured + step),
    Home: () => sidebarWidths.min,
    End: () => sidebarWidths.max,
    Enter: () => null,
  };

  return (
    <div
      ref={handle}
      role="separator"
      aria-orientation="vertical"
      aria-label={t('resizeSidebar')}
      aria-valuemin={sidebarWidths.min}
      aria-valuemax={sidebarWidths.max}
      aria-valuenow={measured}
      data-tooltip={t('resizeSidebarHint')}
      tabIndex={0}
      className={`sidebar-resizer ${dragging ? 'is-dragging' : ''}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        workspace()?.classList.add('is-resizing');
        setDragging(true);
      }}
      onPointerMove={(event) => {
        if (dragging) apply(pointerWidth(event));
      }}
      onPointerUp={(event) => finish(event, true)}
      onPointerCancel={(event) => finish(event, false)}
      onDoubleClick={() => onChange(null)}
      onKeyDown={(event) => {
        const next = keys[event.key];
        if (!next) return;
        event.preventDefault();
        onChange(next());
      }}
    />
  );
}
