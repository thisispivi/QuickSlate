import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  CaretRightIcon,
  DotsThreeIcon,
  HashIcon,
  PaletteIcon,
  PencilSimpleIcon,
  SlidersHorizontalIcon,
  SortAscendingIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { limits, tagColourSchema } from '../../shared/contracts';
import type { TagColour } from '../../shared/contracts';
import { useI18n } from '../../i18n/context';
import { moveFocus } from '../../components/roving';
import { ContextMenu } from '../../components/context-menu';
import type { MenuItem } from '../../components/context-menu';
import type { NoteLocation } from './note-location';
import { TagDialog } from './tag-dialog';

interface TagNode {
  path: string;
  label: string;
  isTag: boolean;
  total: number;
  children: TagNode[];
}

/** Builds the nested tag tree from `a/b` names, with each node's count including its children. */
export function tagTree(
  names: string[],
  counts: Record<string, number>,
  sort: 'name' | 'count',
  locale: string,
): TagNode[] {
  const roots: TagNode[] = [];
  const nodes = new Map<string, TagNode>();
  for (const name of names) {
    const parts = name.split('/').filter(Boolean);
    let siblings = roots;
    parts.forEach((part, index) => {
      const path = parts.slice(0, index + 1).join('/');
      let node = nodes.get(path.toLowerCase());
      if (!node) {
        node = { path, label: part, isTag: false, total: 0, children: [] };
        nodes.set(path.toLowerCase(), node);
        siblings.push(node);
      }
      node.total += counts[name] ?? 0;
      if (index === parts.length - 1) node.isTag = true;
      siblings = node.children;
    });
  }
  const order = (list: TagNode[]) => {
    list.sort(
      (a, b) =>
        (sort === 'count' ? b.total - a.total : 0) ||
        a.label.localeCompare(b.label, locale, { sensitivity: 'base' }),
    );
    list.forEach((node) => order(node.children));
  };
  order(roots);
  return roots;
}

const colourIcons = Object.fromEntries(
  [...tagColourSchema.options, 'none'].map((colour) => [
    colour,
    function ColourDot({ className }: { className?: string }) {
      return <span className={`menu-dot tag-colour-${colour} ${className ?? ''}`} aria-hidden />;
    },
  ]),
);

export interface TagTreeProps {
  tags: string[];
  counts: Record<string, number>;
  colours: Record<string, TagColour>;
  collapsed: boolean;
  sort: 'name' | 'count';
  onToggle: () => void;
  onSort: () => void;
  onRename: (name: string, replacement: string) => Promise<void>;
  onDelete: (name: string) => void;
  onColour: (name: string, colour: TagColour | null) => Promise<void>;
}

export function TagTree({
  tags,
  counts,
  colours,
  location,
  collapsed,
  sort,
  onToggle,
  onSort,
  onNavigate,
  onRename,
  onDelete,
  onColour,
  onFilter,
}: TagTreeProps & {
  location: NoteLocation;
  onNavigate: (location: NoteLocation) => void;
  onFilter: (tags: string[]) => void;
}) {
  const { t, locale } = useI18n();
  const list = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [dialog, setDialog] = useState<TagNode | null>(null);
  const [error, setError] = useState('');
  const settled = useRef(false);
  const [menu, setMenu] = useState<{
    label: string;
    items: MenuItem[];
    x: number;
    y: number;
    opener: HTMLElement;
  } | null>(null);
  const shown = tags.filter((name) => (counts[name] ?? 0) > 0 || location.tags?.includes(name));
  const rows: { node: TagNode; depth: number }[] = [];
  const walk = (nodes: TagNode[], depth: number) =>
    nodes.forEach((node) => {
      rows.push({ node, depth });
      walk(node.children, depth + 1);
    });
  walk(tagTree(shown, counts, sort, locale), 0);
  const tabbable =
    rows.find(({ node }) => location.tags?.includes(node.path))?.node.path ?? rows[0]?.node.path;
  const [focusRequest, setFocusRequest] = useState<{ path: string } | null>(null);
  const focusTag = (path: string) => setFocusRequest({ path });
  useLayoutEffect(() => {
    if (!focusRequest) return;
    list.current
      ?.querySelector<HTMLElement>(`[data-tag="${CSS.escape(focusRequest.path)}"]`)
      ?.focus();
  }, [focusRequest]);
  const toggle = (path: string) => {
    const current = location.tags ?? [];
    onFilter(current.includes(path) ? current.filter((tag) => tag !== path) : [...current, path]);
  };
  const startRename = (path: string) => {
    settled.current = false;
    setError('');
    setEditing(path);
  };
  const commit = (value: string, cancelIfEmpty: boolean) => {
    if (!editing || settled.current) return;
    const name = value.trim().replace(/^#+/, '').trim();
    if ((cancelIfEmpty && !name) || name === editing) {
      settled.current = true;
      setEditing(null);
      focusTag(editing);
      return;
    }
    if (!name || /\s/.test(name)) {
      setError(t(name ? 'tagNameSpaces' : 'tagNameRequired'));
      return;
    }
    settled.current = true;
    const from = editing;
    setEditing(null);
    onRename(from, name)
      .then(() => focusTag(name))
      .catch(() => {
        settled.current = false;
        setEditing(from);
      });
  };
  const items = (node: TagNode, opener: HTMLElement, x: number, y: number): MenuItem[] => [
    {
      id: 'edit',
      label: t('editTagMenu'),
      icon: SlidersHorizontalIcon,
      run: () => setDialog(node),
    },
    { id: 'rename', label: t('rename'), icon: PencilSimpleIcon, run: () => startRename(node.path) },
    {
      id: 'colour',
      label: t('changeColour'),
      icon: PaletteIcon,
      run: () =>
        setMenu({
          label: `${t('changeColour')}: ${node.path}`,
          x,
          y,
          opener,
          items: [null, ...tagColourSchema.options].map((colour) => ({
            id: colour ?? 'none',
            label: t(colour ? `colour_${colour}` : 'colourNone'),
            icon: colourIcons[colour ?? 'none'] ?? HashIcon,
            checked: (colours[node.path] ?? null) === colour,
            run: () => void onColour(node.path, colour).catch(() => undefined),
          })),
        }),
    },
    ...(node.isTag
      ? [
          {
            id: 'delete',
            label: t('deleteTag'),
            icon: TrashIcon,
            danger: true,
            run: () => onDelete(node.path),
          },
        ]
      : []),
  ];
  const openMenu = (node: TagNode, x: number, y: number, opener: HTMLElement) =>
    setMenu({
      label: `${t('tagActions')}: ${node.path}`,
      x,
      y,
      opener,
      items: items(node, opener, x, y),
    });
  const keyDown = (event: KeyboardEvent<HTMLButtonElement>, node: TagNode) => {
    const buttons = [...(list.current?.querySelectorAll<HTMLElement>('.nav-item') ?? [])];
    if (moveFocus(event, buttons, 'vertical')) return;
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      const rect = event.currentTarget.getBoundingClientRect();
      openMenu(node, rect.left + 24, rect.top + 30, event.currentTarget);
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) toggle(node.path);
    else if (event.key === 'F2') startRename(node.path);
    else if (event.key === 'Delete' && node.isTag) onDelete(node.path);
    else return;
    event.preventDefault();
  };
  return (
    <>
      <div className="section-label">
        <button
          className="section-toggle"
          aria-expanded={!collapsed}
          aria-controls="tag-navigation"
          onClick={onToggle}
        >
          <CaretRightIcon className={collapsed ? '' : 'expanded'} aria-hidden />
          {t('tags')}
        </button>
        <button
          className="icon-button"
          aria-label={t(sort === 'count' ? 'sortTagsByName' : 'sortTagsByUse')}
          onClick={onSort}
        >
          <SortAscendingIcon />
        </button>
      </div>
      {!collapsed && (
        <div className="tag-navigation" id="tag-navigation" ref={list}>
          {!rows.length && <p className="tag-empty">{t('tagsEmpty')}</p>}
          {rows.map(({ node, depth }) => {
            const colour = colours[node.path];
            const active = location.tags?.includes(node.path) ?? false;
            return (
              <div className="tag-row" key={node.path} style={{ paddingLeft: depth * 14 }}>
                {editing === node.path ? (
                  <div className="folder-edit tag-edit">
                    <input
                      autoFocus
                      defaultValue={node.path}
                      maxLength={limits.tag}
                      aria-label={t('tagName')}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? 'tag-edit-error' : undefined}
                      onFocus={(event) => event.currentTarget.select()}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          commit(event.currentTarget.value, false);
                        }
                        if (event.key === 'Escape') {
                          event.preventDefault();
                          settled.current = true;
                          setEditing(null);
                          focusTag(node.path);
                        }
                      }}
                      onBlur={(event) => commit(event.currentTarget.value, true)}
                    />
                    {error && (
                      <p className="folder-edit-error" id="tag-edit-error" role="alert">
                        {error}
                      </p>
                    )}
                  </div>
                ) : (
                  <button
                    className={`nav-item ${active ? 'active' : ''}`}
                    data-tag={node.path}
                    aria-current={active ? 'page' : undefined}
                    aria-description={[
                      ...(node.path === node.label ? [] : [node.path]),
                      t('notes_other', { count: node.total }),
                      t('tagKeys'),
                    ].join('. ')}
                    aria-keyshortcuts="Shift+F10 F2 Delete"
                    tabIndex={node.path === tabbable ? 0 : -1}
                    onClick={(event) =>
                      event.ctrlKey || event.metaKey
                        ? toggle(node.path)
                        : onNavigate({ view: 'all', tags: [node.path] })
                    }
                    onKeyDown={(event) => keyDown(event, node)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      openMenu(node, event.clientX, event.clientY, event.currentTarget);
                    }}
                  >
                    {colour ? (
                      <span className={`tag-dot tag-colour-${colour}`} aria-hidden />
                    ) : (
                      <HashIcon />
                    )}
                    <span className="tag-label" data-tooltip={node.path} data-tooltip-overflow>
                      {node.label}
                    </span>
                    <span className="tag-count" aria-hidden>
                      {new Intl.NumberFormat(locale).format(node.total)}
                    </span>
                  </button>
                )}
                {editing !== node.path && (
                  <button
                    className="icon-button row-action"
                    aria-label={`${t('tagActions')}: ${node.path}`}
                    tabIndex={-1}
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      openMenu(node, rect.left, rect.bottom + 4, event.currentTarget);
                    }}
                  >
                    <DotsThreeIcon />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {dialog && (
        <TagDialog
          name={dialog.path}
          count={dialog.total}
          colour={colours[dialog.path] ?? null}
          canDelete={dialog.isTag}
          onRename={onRename}
          onColour={onColour}
          onDelete={onDelete}
          onClose={() => {
            focusTag(dialog.path);
            setDialog(null);
          }}
        />
      )}
      {menu && (
        <ContextMenu
          label={menu.label}
          x={menu.x}
          y={menu.y}
          items={menu.items}
          returnFocus={
            menu.opener.closest('.tag-row')?.querySelector<HTMLElement>('.nav-item') ?? menu.opener
          }
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}
