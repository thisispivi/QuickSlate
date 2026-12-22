import { useEffect } from 'react';
import { caretPoint } from '../editor/tag-menu';

function scrollDelta(top: number, bottom: number, bounds: DOMRect) {
  const padding = 8;
  if (bottom > bounds.bottom - padding) return bottom - bounds.bottom + padding;
  if (top < bounds.top + padding) return top - bounds.top - padding;
  return 0;
}

function keepCaretVisible() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return;
  const container = active.closest<HTMLElement>('.editor-scroll');
  if (!container) return;
  const bounds = container.getBoundingClientRect();
  if (!bounds.height) return;
  if (active instanceof HTMLTextAreaElement) {
    const rect = active.getBoundingClientRect();
    if (rect.top >= bounds.top && rect.bottom <= bounds.bottom) return;
    const index =
      active.selectionDirection === 'backward' ? active.selectionStart : active.selectionEnd;
    const bottom = caretPoint(active, index).y - 4;
    const top = bottom - parseFloat(getComputedStyle(active).lineHeight);
    const previous = active.scrollTop;
    active.scrollTop += scrollDelta(top, bottom, rect);
    const moved = active.scrollTop - previous;
    container.scrollTop += scrollDelta(top - moved, bottom - moved, bounds);
    return;
  }
  if (active instanceof HTMLInputElement) {
    const rect = active.getBoundingClientRect();
    container.scrollTop += scrollDelta(rect.top, rect.bottom, bounds);
    return;
  }
  if (!active.isContentEditable) return;
  const selection = document.getSelection();
  if (!selection?.focusNode || !active.contains(selection.focusNode)) return;
  const range = document.createRange();
  range.setStart(selection.focusNode, selection.focusOffset);
  range.collapse(true);
  const caret = range.getBoundingClientRect();
  const element =
    selection.focusNode instanceof Element
      ? selection.focusNode
      : selection.focusNode.parentElement;
  const rect = caret.height ? caret : element?.getBoundingClientRect();
  if (rect?.height && rect.height <= bounds.height)
    container.scrollTop += scrollDelta(rect.top, rect.bottom, bounds);
}

export function useMobileViewport(narrow: boolean) {
  useEffect(() => {
    if (!narrow) return;
    const viewport = window.visualViewport;
    const style = document.documentElement.style;
    let frame = 0;
    const clearLayout = () => {
      style.removeProperty('--workspace-height');
      style.removeProperty('--workspace-top');
    };
    const scheduleCaret = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!viewport || viewport.scale === 1) keepCaretVisible();
      });
    };
    const resize = () => {
      if (viewport?.scale === 1 && viewport.height > 0) {
        style.setProperty('--workspace-height', `${viewport.height}px`);
        style.setProperty('--workspace-top', `${viewport.offsetTop}px`);
      } else clearLayout();
      scheduleCaret();
    };
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    window.addEventListener('resize', resize);
    document.addEventListener('selectionchange', scheduleCaret);
    document.addEventListener('focusin', scheduleCaret);
    document.addEventListener('input', scheduleCaret);
    resize();
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', resize);
      window.removeEventListener('resize', resize);
      document.removeEventListener('selectionchange', scheduleCaret);
      document.removeEventListener('focusin', scheduleCaret);
      document.removeEventListener('input', scheduleCaret);
      clearLayout();
    };
  }, [narrow]);
}
