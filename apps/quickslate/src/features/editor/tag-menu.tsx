import { createPortal } from 'react-dom';
import { HashIcon, PlusIcon } from '@phosphor-icons/react';
import { useI18n } from '../../i18n/context';

export interface TagOption {
  name: string;
  count: number;
  create?: boolean;
}

/** The partial tag being typed right before the caret (`#wor` gives `wor`), if any. */
export function tagQuery(before: string): string | null {
  const match = /(?:^|[\s(])#([\p{L}\p{N}_/-]*)$/u.exec(before);
  return match ? (match[1] ?? '') : null;
}

export function rankTags(
  query: string,
  counts: Record<string, number>,
  exclude: string[] = [],
  limit = 8,
): TagOption[] {
  const needle = query.trim().replace(/^#/, '').toLowerCase();
  const skip = new Set(exclude.map((name) => name.toLowerCase()));
  const starts = (name: string) => Number(name.toLowerCase().startsWith(needle));
  return Object.entries(counts)
    .filter(([name]) => !skip.has(name.toLowerCase()) && name.toLowerCase().includes(needle))
    .sort(
      ([a, aCount], [b, bCount]) => starts(b) - starts(a) || bCount - aCount || a.localeCompare(b),
    )
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));
}

/** Where the caret at `index` sits in a textarea, in viewport coordinates, below its line. */
export function caretPoint(area: HTMLTextAreaElement, index: number) {
  const style = getComputedStyle(area);
  const mirror = document.createElement('div');
  for (const property of [
    'box-sizing',
    'width',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'border-top-width',
    'border-right-width',
    'border-bottom-width',
    'border-left-width',
    'font-family',
    'font-size',
    'font-weight',
    'font-style',
    'letter-spacing',
    'line-height',
    'text-transform',
    'word-spacing',
    'tab-size',
    'text-indent',
  ])
    mirror.style.setProperty(property, style.getPropertyValue(property));
  Object.assign(mirror.style, {
    position: 'absolute',
    visibility: 'hidden',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    top: '0',
    left: '-9999px',
  });
  mirror.textContent = area.value.slice(0, index);
  const marker = document.createElement('span');
  marker.textContent = '​';
  mirror.append(marker);
  document.body.append(mirror);
  const rect = area.getBoundingClientRect();
  const point = {
    x: rect.left + marker.offsetLeft - area.scrollLeft,
    y: rect.top + marker.offsetTop - area.scrollTop + marker.offsetHeight + 4,
  };
  mirror.remove();
  return point;
}

export function TagMenu({
  id,
  options,
  active,
  x,
  y,
  onPick,
  onActive,
}: {
  id: string;
  options: TagOption[];
  active: number;
  x: number;
  y: number;
  onPick: (option: TagOption) => void;
  onActive: (index: number) => void;
}) {
  const { t, locale } = useI18n();
  return createPortal(
    <ul
      className="tag-menu"
      role="listbox"
      id={id}
      aria-label={t('tagSuggestions')}
      style={{
        left: Math.max(8, Math.min(x, window.innerWidth - 248)),
        top: Math.min(y, window.innerHeight - 40 * options.length - 16),
      }}
    >
      {options.map((option, index) => (
        <li
          key={option.create ? '\u0000create' : option.name}
          id={`${id}-${index}`}
          role="option"
          aria-selected={index === active}
          aria-label={
            option.create
              ? t('createTag', { name: option.name })
              : `${option.name}, ${t('notes_other', { count: option.count })}`
          }
          onPointerDown={(event) => {
            event.preventDefault();
            onPick(option);
          }}
          onPointerEnter={() => onActive(index)}
        >
          {option.create ? <PlusIcon aria-hidden /> : <HashIcon aria-hidden />}
          <span className="tag-menu-name">
            {option.create ? t('createTag', { name: option.name }) : option.name}
          </span>
          {!option.create && (
            <span className="tag-menu-count" aria-hidden>
              {new Intl.NumberFormat(locale).format(option.count)}
            </span>
          )}
        </li>
      ))}
    </ul>,
    document.body,
  );
}
