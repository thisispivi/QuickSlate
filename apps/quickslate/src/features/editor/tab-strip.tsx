import { useEffect, useRef, useState } from 'react';
import type { ComponentType, KeyboardEvent, MouseEvent } from 'react';
import {
  CaretDownIcon,
  CopyIcon,
  FileTextIcon,
  PlusIcon,
  PushPinIcon,
  PushPinSlashIcon,
  TreeStructureIcon,
  XIcon,
  SquareSplitHorizontalIcon,
} from '@phosphor-icons/react';
import { noteTitle } from '../../shared/contracts';
import type { Note } from '../../shared/contracts';
import { useI18n } from '../../i18n/context';
import { moveFocus } from '../../components/roving';
import { ContextMenu } from '../../components/context-menu';
import type { MenuItem } from '../../components/context-menu';
import { othersOf, rightOf } from './tabs';
import type { Tabs } from './tabs';

export interface TabStripProps {
  tabs: Tabs;
  activeId: string | null;
  notes: ReadonlyMap<string, Note>;
  queued: ReadonlySet<string>;
  onActivate: (id: string) => void;
  onClose: (ids: string[]) => void;
  onPin: (id: string) => void;
  onMove: (id: string, index: number) => void;
  onKeep: (id: string) => void;
  onNew: () => void;
  onCopyLink: (id: string) => void;
  onReveal: (id: string) => void;
  onDragTab: (id: string | null) => void;
  onSplit?: (id: string) => void;
  list?: {
    label: string;
    icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
    active: boolean;
    onShow: () => void;
  };
}

interface Menu {
  label: string;
  items: MenuItem[];
  x: number;
  y: number;
  opener: HTMLElement;
}

function useTabMenu({ tabs, activeId, notes, onActivate }: TabStripProps) {
  const { t } = useI18n();
  const [menu, setMenu] = useState<Menu | null>(null);
  const titleOf = (id: string) => {
    const note = notes.get(id);
    return note ? noteTitle(note, t('untitled')) : t('loading');
  };
  const openList = (opener: HTMLElement) => {
    const rect = opener.getBoundingClientRect();
    setMenu({
      label: t('openTabs'),
      x: rect.right - 220,
      y: rect.bottom + 4,
      opener,
      items: tabs.open.map((id) => ({
        id,
        label: titleOf(id),
        icon: tabs.pinned.includes(id) ? PushPinIcon : FileTextIcon,
        checked: id === activeId,
        run: () => onActivate(id),
      })),
    });
  };
  return { menu, setMenu, titleOf, openList };
}

export function TabStrip(props: TabStripProps) {
  const { tabs, activeId, queued, onActivate, onClose, onPin, onMove, onKeep, onNew } = props;
  const { t } = useI18n();
  const list = useRef<HTMLDivElement>(null);
  const dragged = useRef<string | null>(null);
  const [dropAt, setDropAt] = useState<string | null>(null);
  const { menu, setMenu, titleOf, openList } = useTabMenu(props);
  const tabbable = activeId && tabs.open.includes(activeId) ? activeId : tabs.open[0];
  useEffect(() => {
    if (activeId)
      list.current
        ?.querySelector(`[data-tab="${activeId}"]`)
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);
  if (!tabs.open.length) return null;
  const focusTab = (id: string) =>
    requestAnimationFrame(() =>
      list.current?.querySelector<HTMLElement>(`[data-tab="${id}"]`)?.focus(),
    );
  const tabMenu = (id: string, x: number, y: number, opener: HTMLElement) =>
    setMenu({
      label: titleOf(id),
      x,
      y,
      opener,
      items: [
        { id: 'close', label: t('closeTab'), icon: XIcon, run: () => onClose([id]) },
        {
          id: 'others',
          label: t('closeOtherTabs'),
          icon: XIcon,
          run: () => onClose(othersOf(tabs, id)),
        },
        {
          id: 'right',
          label: t('closeTabsToRight'),
          icon: XIcon,
          run: () => onClose(rightOf(tabs, id)),
        },
        {
          id: 'pin',
          label: t(tabs.pinned.includes(id) ? 'unpinTab' : 'pinTab'),
          icon: tabs.pinned.includes(id) ? PushPinSlashIcon : PushPinIcon,
          run: () => onPin(id),
        },
        { id: 'link', label: t('copyLink'), icon: CopyIcon, run: () => props.onCopyLink(id) },
        ...(props.onSplit
          ? [
              {
                id: 'side',
                label: t('openToSide'),
                icon: SquareSplitHorizontalIcon,
                run: () => props.onSplit?.(id),
              },
            ]
          : []),
        {
          id: 'reveal',
          label: t('revealInTree'),
          icon: TreeStructureIcon,
          run: () => props.onReveal(id),
        },
      ],
    });
  const keyDown = (event: KeyboardEvent<HTMLDivElement>, id: string) => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
    const index = tabs.open.indexOf(id);
    if (event.altKey && event.shiftKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      onMove(id, index + (event.key === 'ArrowLeft' ? -1 : 1));
      focusTab(id);
      return;
    }
    if (moveFocus(event, items, 'horizontal')) return;
    if (event.key === 'Enter' || event.key === ' ') onActivate(id);
    else if (event.key === 'Delete') {
      const next = tabs.open[index + 1] ?? tabs.open[index - 1];
      onClose([id]);
      if (next) focusTab(next);
    } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      const rect = event.currentTarget.getBoundingClientRect();
      tabMenu(id, rect.left + 12, rect.bottom + 4, event.currentTarget);
    } else return;
    event.preventDefault();
  };
  const close = (event: MouseEvent, id: string) => {
    event.stopPropagation();
    onClose([id]);
  };
  const Icon = props.list?.icon;
  return (
    <div className="tab-strip">
      {props.list && Icon && (
        <button className="list-tab" aria-pressed={props.list.active} onClick={props.list.onShow}>
          <Icon aria-hidden />
          <span data-tooltip={props.list.label} data-tooltip-overflow>
            {props.list.label}
          </span>
        </button>
      )}
      <div
        ref={list}
        className="tab-list"
        role="tablist"
        aria-label={t('openTabs')}
        onWheel={(event) => {
          if (event.deltaY && !event.deltaX) event.currentTarget.scrollLeft += event.deltaY;
        }}
      >
        {tabs.open.map((id, index) => {
          const pinned = tabs.pinned.includes(id);
          const unsaved = queued.has(id);
          const title = titleOf(id);
          return (
            <div
              key={id}
              role="tab"
              data-tab={id}
              data-tooltip={pinned ? title : undefined}
              aria-selected={id === activeId}
              aria-label={pinned ? title : undefined}
              aria-description={unsaved ? t('unsavedChanges') : undefined}
              aria-keyshortcuts="Delete Shift+F10 Alt+Shift+ArrowLeft Alt+Shift+ArrowRight"
              tabIndex={id === tabbable ? 0 : -1}
              className={[
                'tab',
                pinned && 'pinned',
                tabs.preview === id && 'preview',
                unsaved && 'unsaved',
                dropAt === id && 'drop-before',
              ]
                .filter(Boolean)
                .join(' ')}
              draggable
              onClick={() => onActivate(id)}
              onDoubleClick={() => onKeep(id)}
              onMouseDown={(event) => {
                if (event.button !== 1) return;
                event.preventDefault();
                event.currentTarget.focus();
              }}
              onAuxClick={(event) => {
                if (event.button === 1) close(event, id);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                tabMenu(id, event.clientX, event.clientY, event.currentTarget);
              }}
              onKeyDown={(event) => keyDown(event, id)}
              onDragStart={(event) => {
                dragged.current = id;
                props.onDragTab(id);
                event.dataTransfer.setData('application/quickslate-tab', id);
                event.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => {
                dragged.current = null;
                setDropAt(null);
                props.onDragTab(null);
              }}
              onDragOver={(event) => {
                if (!dragged.current) return;
                event.preventDefault();
                if (dropAt !== id) setDropAt(id);
              }}
              onDrop={(event) => {
                const source = dragged.current;
                if (!source) return;
                event.preventDefault();
                setDropAt(null);
                const from = tabs.open.indexOf(source);
                onMove(source, from < index ? index - 1 : index);
              }}
            >
              <FileTextIcon className="tab-icon" aria-hidden />
              {!pinned && (
                <span className="tab-title" data-tooltip={title} data-tooltip-overflow>
                  {title}
                </span>
              )}
              {!pinned && (
                <span className="tab-close" aria-hidden onClick={(event) => close(event, id)}>
                  <XIcon />
                </span>
              )}
            </div>
          );
        })}
      </div>
      <button className="icon-button tab-new" aria-label={t('newTab')} onClick={onNew}>
        <PlusIcon />
      </button>
      <button
        className="icon-button tab-overflow"
        aria-label={t('openTabs')}
        aria-haspopup="menu"
        onClick={(event) => openList(event.currentTarget)}
      >
        <CaretDownIcon />
      </button>
      {menu && (
        <ContextMenu
          label={menu.label}
          x={menu.x}
          y={menu.y}
          items={menu.items}
          returnFocus={menu.opener}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

export function OpenTabsButton(props: TabStripProps) {
  const { t, locale } = useI18n();
  const { menu, setMenu, openList } = useTabMenu(props);
  if (props.tabs.open.length < 2) return null;
  return (
    <>
      <button
        className="icon-button open-tabs-button"
        aria-label={t('openTabs')}
        aria-haspopup="menu"
        onClick={(event) => openList(event.currentTarget)}
      >
        <span aria-hidden>{new Intl.NumberFormat(locale).format(props.tabs.open.length)}</span>
      </button>
      {menu && (
        <ContextMenu
          label={menu.label}
          x={menu.x}
          y={menu.y}
          items={menu.items}
          returnFocus={menu.opener}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}

/** Shown over the editor while a tab is dragged at wide widths; dropping opens it to the side. */
export function SplitDrop({ onDrop }: { onDrop: () => void }) {
  const { t } = useI18n();
  return (
    <div
      className="split-drop"
      onDragOver={(event) => event.preventDefault()}
      onDragEnter={(event) => event.currentTarget.classList.add('over')}
      onDragLeave={(event) => event.currentTarget.classList.remove('over')}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
    >
      {t('dropToSide')}
    </div>
  );
}
