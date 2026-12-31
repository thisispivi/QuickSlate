import { flushSync } from 'react-dom';
import {
  MagnifyingGlassIcon,
  PlusIcon,
  PushPinIcon,
  CheckSquareIcon,
  ChecksIcon,
  ArchiveIcon,
  TrashIcon,
  FolderIcon,
  HashIcon,
  ListIcon,
  NotePencilIcon,
  XIcon,
  CaretRightIcon,
  ListBulletsIcon,
  RowsIcon,
  SquaresFourIcon,
  SortAscendingIcon,
  ClockIcon,
  CalendarBlankIcon,
  TextAaIcon,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { NoteSort, NoteSummary, Preferences } from '../../shared/contracts';
import type { Folder } from '../../shared/contracts';
import { noteExcerpt, noteTitle } from '../../shared/contracts';
import { useI18n } from '../../i18n/context';
import { moveFocus } from '../../components/roving';
import type { NoteLocation, View } from './note-location';
import { ContextMenu } from '../../components/context-menu';
import type { MenuItem } from '../../components/context-menu';
import { TrashedFolders } from './trashed-folders';
import { LoadError } from '../../components/load-error';
import { ResultStatus } from '../../components/result-status';

function focusableWhenScrolling(empty: HTMLDivElement | null) {
  const area = empty?.parentElement;
  if (!empty || !area) return;
  const observer = new ResizeObserver(() => {
    if (area.scrollHeight > area.clientHeight && !area.querySelector('button')) area.tabIndex = 0;
    else area.removeAttribute('tabindex');
  });
  observer.observe(area);
  observer.observe(empty);
  return () => {
    observer.disconnect();
    area.removeAttribute('tabindex');
  };
}

export function NoteList({
  title,
  view,
  notes,
  selectedId,
  query,
  onQuery,
  tags,
  onTags,
  scope,
  onOpen,
  onTrash,
  onNew,
  onMenu,
  loading,
  more,
  onMore,
  onRetry,
  selected,
  onSelect,
  onSelectAll,
  onBulk,
  queued,
  offline,
  folders,
  onRestoreFolder,
  onClearTrash,
  layout,
  sort,
  onLayout,
  onSort,
  trail,
  subfolders,
  noteCounts,
  onNavigate,
  tabStrip,
  tagColours,
}: {
  tagColours: Record<string, string>;
  title: string;
  view: View;
  notes: NoteSummary[];
  selectedId: string | null;
  query: string;
  onQuery: (value: string) => void;
  tags: string[];
  onTags: (tags: string[]) => void;
  scope?: { name: string; active: boolean; onChange: (active: boolean) => void };
  onOpen: (id: string, permanent?: boolean, keyboard?: boolean) => void;
  onTrash: (id: string) => void;
  onNew: () => void;
  onMenu: () => void;
  loading: boolean;
  more: boolean;
  onMore: () => void;
  onRetry: (() => void) | null;
  selected: Set<string>;
  onSelect: (id: string) => void;
  onSelectAll: (ids: string[]) => void;
  onBulk: (action: 'move' | 'tag' | 'archive' | 'trash') => void;
  queued: ReadonlySet<string>;
  offline: boolean;
  folders: Folder[];
  onRestoreFolder: (id: string) => void;
  onClearTrash: () => void;
  layout: Preferences['listLayout'];
  sort: NoteSort;
  onLayout: (layout: Preferences['listLayout']) => void;
  onSort: (sort: NoteSort) => void;
  trail: Folder[];
  subfolders: Folder[];
  noteCounts: Record<string, number>;
  onNavigate: (location: NoteLocation) => void;
  tabStrip?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const list = useRef<HTMLDivElement>(null);
  const listKey = `${view}\n${title}\n${query}`;
  const [rows, setRows] = useState(() => ({
    key: listKey,
    known: new Set(notes.map((note) => note.id)),
    fresh: new Set<string>(),
    phase: loading ? 'loading' : 'start',
  }));
  const unknown = notes.filter((note) => !rows.known.has(note.id)).map((note) => note.id);
  const all = () => new Set([...rows.known, ...unknown]);
  if (rows.key !== listKey)
    setRows({
      key: listKey,
      known: new Set(notes.map((note) => note.id)),
      fresh: new Set(),
      phase: loading ? 'loading' : 'start',
    });
  else if (rows.phase !== 'done') {
    const phase = loading ? 'loading' : rows.phase === 'loading' ? 'done' : 'start';
    if (phase !== rows.phase || unknown.length) setRows({ ...rows, known: all(), phase });
  } else if (unknown.length)
    setRows({ ...rows, known: all(), fresh: new Set([...rows.fresh, ...unknown]) });
  const [menu, setMenu] = useState<{
    label: string;
    items: MenuItem[];
    x: number;
    y: number;
    opener: HTMLElement;
  } | null>(null);
  const openMenu = (label: string, items: MenuItem[], opener: HTMLElement) => {
    const rect = opener.getBoundingClientRect();
    setMenu({ label, items, x: rect.left, y: rect.bottom + 4, opener });
  };
  const sortLabels = {
    modified: 'sortModified',
    created: 'sortCreated',
    name: 'sortName',
  } as const;
  const sortIcons = { modified: ClockIcon, created: CalendarBlankIcon, name: TextAaIcon };
  const typed = useRef({ text: '', at: 0 });
  const [selectMode, setSelectMode] = useState(false);
  const hadSelection = useRef(false);
  useEffect(() => {
    if (hadSelection.current && !selected.size) setSelectMode(false);
    hadSelection.current = selected.size > 0;
  }, [selected.size]);
  const selecting = selectMode || selected.size > 0;
  const stopSelecting = () => {
    setSelectMode(false);
    onSelectAll([]);
  };
  const [focused, setFocused] = useState<string | null>(null);
  const tabbable =
    [focused, selectedId].find((id) => notes.some((note) => note.id === id)) ?? notes[0]?.id;
  const options = () => [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
  const keyDown = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    const items = options();
    if (moveFocus(event, items, layout === 'grid' ? 'both' : 'vertical')) return;
    const index = items.indexOf(event.currentTarget);
    if (event.key === 'Delete' && view !== 'trash' && !event.repeat) {
      event.preventDefault();
      const next = (items[index + 1] ?? items[index - 1])?.dataset.note;
      onTrash(id);
      if (next)
        requestAnimationFrame(() => {
          const target = list.current?.querySelector<HTMLElement>(`[data-note="${next}"]`);
          target?.focus();
        });
      return;
    }
    if (event.key === ' ' && selecting) {
      event.preventDefault();
      onSelect(id);
      return;
    }
    if (
      event.key.length !== 1 ||
      event.key === ' ' ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const now = Date.now();
    const text = (now - typed.current.at < 700 ? typed.current.text : '') + event.key;
    typed.current = { text, at: now };
    const from = text.length === 1 ? index + 1 : index;
    const match = [...items.slice(from), ...items.slice(0, from)].find((item) =>
      (item.querySelector('.note-row-title span')?.textContent ?? '')
        .toLocaleLowerCase(locale)
        .startsWith(text.toLocaleLowerCase(locale)),
    );
    if (match) {
      event.preventDefault();
      match.focus();
    }
  };
  return (
    <section className="note-list-panel" aria-label={title}>
      {tabStrip}
      <header className="list-heading">
        <button
          className="icon-button mobile-menu"
          onClick={onMenu}
          aria-label={t('openNavigation')}
        >
          <ListIcon />
        </button>
        {trail.length ? (
          <Breadcrumb trail={trail} folders={folders} onNavigate={onNavigate} openMenu={openMenu} />
        ) : (
          <h1>{title}</h1>
        )}
        <button className="icon-button" onClick={onNew} aria-label={t('newNote')}>
          <PlusIcon />
        </button>
      </header>
      <div className="search-field" data-tooltip={t('searchHint')}>
        <MagnifyingGlassIcon />
        <input
          id="note-search"
          type="search"
          aria-label={t('searchIn', { name: title })}
          placeholder={t('searchIn', { name: title })}
          aria-description={t('searchHint')}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
      </div>
      {tags.length > 0 && (
        <div className="search-scope tag-filters" role="group" aria-label={t('tagFilters')}>
          {tags.map((tag) => (
            <button
              key={tag}
              className="scope-chip"
              aria-label={t('removeTagFilter', { name: tag })}
              onClick={() => onTags(tags.filter((item) => item !== tag))}
            >
              <HashIcon
                aria-hidden
                className={tagColours[tag] ? `tag-colour-${tagColours[tag]}` : undefined}
              />
              <span>{tag}</span>
              <XIcon aria-hidden />
            </button>
          ))}
        </div>
      )}
      {scope && (
        <div className="search-scope">
          {scope.active ? (
            <button
              className="scope-chip"
              aria-label={t('removeScope', { name: scope.name })}
              onClick={() => scope.onChange(false)}
            >
              <span>{t('scopeChip', { name: scope.name })}</span>
              <XIcon />
            </button>
          ) : (
            <button className="scope-toggle" onClick={() => scope.onChange(true)}>
              <span>{t('scopeOnly', { name: scope.name })}</span>
            </button>
          )}
        </div>
      )}
      <ResultStatus query={loading || onRetry ? '' : query} count={notes.length} />
      <div className="list-caption">
        <span>
          {onRetry && !notes.length
            ? null
            : selected.size
              ? t('selected', { count: selected.size })
              : more && !(trail.length && !query)
                ? t('notesMore', { count: notes.length })
                : t('notes_other', {
                    count:
                      more && trail.length
                        ? Math.max(noteCounts[trail[trail.length - 1]?.id ?? ''] ?? 0, notes.length)
                        : notes.length,
                  })}
        </span>
        <span className="list-tools">
          <button
            className="icon-button"
            aria-label={t('sortBy', { order: t(sortLabels[sort]) })}
            aria-haspopup="menu"
            onClick={(event) =>
              openMenu(
                t('sortBy', { order: t(sortLabels[sort]) }),
                (['modified', 'created', 'name'] as const).map((order) => ({
                  id: order,
                  label: t(sortLabels[order]),
                  icon: sortIcons[order],
                  checked: order === sort,
                  run: () => onSort(order),
                })),
                event.currentTarget,
              )
            }
          >
            <SortAscendingIcon />
          </button>
          <span className="layout-toggle" role="group" aria-label={t('layout')}>
            {(
              [
                ['list', ListBulletsIcon, 'layoutList'],
                ['details', RowsIcon, 'layoutDetails'],
                ['grid', SquaresFourIcon, 'layoutGrid'],
              ] as const
            ).map(([value, Icon, label]) => (
              <button
                key={value}
                className={`icon-button toggle-${value}`}
                aria-label={t(label)}
                aria-pressed={layout === value}
                onClick={() => {
                  if (
                    !document.startViewTransition ||
                    matchMedia('(prefers-reduced-motion: reduce)').matches
                  )
                    onLayout(value);
                  else document.startViewTransition(() => flushSync(() => onLayout(value)));
                }}
              >
                <Icon />
              </button>
            ))}
          </span>
          <button
            className="icon-button"
            aria-label={t('selectNotes')}
            aria-pressed={selecting}
            onClick={() => (selecting ? stopSelecting() : setSelectMode(true))}
          >
            <CheckSquareIcon />
          </button>
        </span>
      </div>
      {view === 'trash' && (
        <div className="trash-actions">
          <button
            className="danger"
            onClick={onClearTrash}
            data-tooltip={t('clearTrashHint')}
            aria-description={t('clearTrashHint')}
          >
            <TrashIcon />
            {t('clearTrash')}
          </button>
        </div>
      )}
      {selecting && (
        <div className="bulk-toolbar" role="toolbar" aria-label={t('selectNotes')}>
          <div className="bulk-selection">
            <button
              className="bulk-action"
              onClick={() =>
                onSelectAll(selected.size === notes.length ? [] : notes.map((note) => note.id))
              }
            >
              <ChecksIcon aria-hidden />
              <span>
                {t(selected.size === notes.length && notes.length ? 'selectNone' : 'selectAll')}
              </span>
            </button>
            <button className="bulk-action" onClick={stopSelecting}>
              <XIcon aria-hidden />
              <span>{t('cancel')}</span>
            </button>
          </div>
          <div className="bulk-actions">
            {(
              [
                ['move', FolderIcon, 'bulkMove', 'bulkMoveShort'],
                ['tag', HashIcon, 'bulkTag', 'bulkTagShort'],
                ['archive', ArchiveIcon, 'bulkArchive', 'bulkArchiveShort'],
                ['trash', TrashIcon, 'bulkTrash', 'bulkTrashShort'],
              ] as const
            ).map(([action, Icon, label, short]) => (
              <button
                key={action}
                className="bulk-action"
                aria-label={t(label)}
                data-tooltip={t(label)}
                disabled={!selected.size}
                onClick={() => onBulk(action)}
              >
                <Icon aria-hidden />
                <span className="bulk-label">{t(short)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {onRetry && !offline && <LoadError message={t('listFailed')} onRetry={onRetry} />}
      {offline && <p className="list-offline">{t('localSearch')}</p>}
      <div className={`note-list layout-${layout}`} aria-busy={loading}>
        {view === 'trash' && <TrashedFolders folders={folders} onRestore={onRestoreFolder} />}
        {subfolders.length > 0 && !query.trim() && (
          <ul className="subfolder-list" aria-label={t('subfolders')}>
            {subfolders.map((folder) => {
              const count = noteCounts[folder.id] ?? 0;
              return (
                <li key={folder.id}>
                  <button
                    className="subfolder-row"
                    onClick={() => onNavigate({ view: 'all', folder: folder.id })}
                  >
                    <FolderIcon aria-hidden />
                    <span className="subfolder-name">{folder.name}</span>
                    {count > 0 && (
                      <span className="subfolder-count">
                        <span aria-hidden>{new Intl.NumberFormat(locale).format(count)}</span>
                        <span className="visually-hidden">{t('notes_other', { count })}</span>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {layout === 'details' && notes.length > 0 && (
          <div className="details-header">
            <button aria-pressed={sort === 'name'} onClick={() => onSort('name')}>
              {t('sortName')}
            </button>
            <button aria-pressed={sort === 'modified'} onClick={() => onSort('modified')}>
              {t('columnModified')}
            </button>
            <span>{t('tags')}</span>
          </div>
        )}
        <div
          role="listbox"
          aria-label={title}
          aria-multiselectable={selecting || undefined}
          ref={list}
          hidden={!notes.length}
        >
          {notes.map((note) => (
            <div
              key={note.id}
              draggable
              onDragStart={(event) =>
                event.dataTransfer.setData('application/quickslate', `note:${note.id}`)
              }
              className={`note-row ${selectedId === note.id ? 'selected' : ''} ${rows.fresh.has(note.id) ? 'is-new' : ''}`}
            >
              {selecting && (
                <input
                  className="note-checkbox"
                  type="checkbox"
                  aria-hidden="true"
                  tabIndex={-1}
                  checked={selected.has(note.id)}
                  onChange={() => onSelect(note.id)}
                />
              )}
              <div className="note-row-body">
                <button
                  className="note-row-content"
                  role="option"
                  data-note={note.id}
                  tabIndex={note.id === tabbable ? 0 : -1}
                  aria-selected={selecting ? selected.has(note.id) : selectedId === note.id}
                  aria-describedby={`note-${note.id}-excerpt note-${note.id}-meta`}
                  onClick={(event) =>
                    selecting ? onSelect(note.id) : onOpen(note.id, false, event.detail === 0)
                  }
                  onDoubleClick={() => onOpen(note.id, true)}
                  onFocus={() => setFocused(note.id)}
                  onKeyDown={(event) => keyDown(event, note.id)}
                >
                  <span className="note-row-title">
                    <span>{noteTitle({ ...note, content: note.excerpt }, t('untitled'))}</span>
                    {note.pinnedAt && <PushPinIcon weight="fill" />}
                  </span>
                </button>
                <p id={`note-${note.id}-excerpt`}>
                  {note.excerpt.trim()
                    ? noteExcerpt({ ...note, content: note.excerpt }, t('untitled'))
                    : t('editorPlaceholder')}
                </p>
                <div className="note-row-meta" id={`note-${note.id}-meta`}>
                  {queued.has(note.id) && <span>{t('unsavedChanges')}</span>}
                  <time dateTime={note.updatedAt}>
                    {new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(
                      new Date(note.updatedAt),
                    )}
                  </time>
                  <span className="note-tags">
                    {note.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className={`tag-chip ${tagColours[tag] ? `tag-colour-${tagColours[tag]}` : ''}`}
                      >
                        <HashIcon />
                        <span>{tag}</span>
                      </span>
                    ))}
                    {note.tags.length > 3 && (
                      <span
                        className="tag-chip note-tags-more"
                        data-tooltip={note.tags.slice(3).join(', ')}
                      >
                        +{note.tags.length - 3}
                      </span>
                    )}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
        {!loading &&
          !onRetry &&
          !notes.length &&
          !(view === 'trash' && folders.some((folder) => folder.deletedAt)) && (
            <div className="list-empty" ref={focusableWhenScrolling}>
              <NotePencilIcon />
              <h2>
                {t(
                  query
                    ? 'emptySearch'
                    : view === 'trash'
                      ? 'emptyTrash'
                      : view === 'archive'
                        ? 'emptyArchive'
                        : 'emptyTitle',
                )}
              </h2>
              {query && scope?.active ? (
                <>
                  <p>{t('emptyScopedBody', { name: scope.name })}</p>
                  <button className="button" onClick={() => scope.onChange(false)}>
                    {t('searchAllNotes')}
                  </button>
                </>
              ) : (
                <p>
                  {t(
                    query
                      ? 'emptySearchBody'
                      : view === 'trash'
                        ? 'trashHint'
                        : view === 'archive'
                          ? 'archiveHint'
                          : 'emptyBody',
                  )}
                </p>
              )}
            </div>
          )}
        {loading && !notes.length && (
          <div className="list-skeleton" role="status">
            <span className="visually-hidden">{t('loading')}</span>
            {[0, 1, 2, 3].map((row) => (
              <div className="skeleton-row" key={row} aria-hidden>
                <div className="skeleton-line" />
                <div className="skeleton-line" />
              </div>
            ))}
          </div>
        )}
        {more && !onRetry && (
          <button className="load-more" onClick={onMore} disabled={loading} aria-busy={loading}>
            {loading && <span className="spinner" aria-hidden />}
            {t('loadMore')}
          </button>
        )}
      </div>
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
    </section>
  );
}

function Breadcrumb({
  trail,
  folders,
  onNavigate,
  openMenu,
}: {
  trail: Folder[];
  folders: Folder[];
  onNavigate: (location: NoteLocation) => void;
  openMenu: (label: string, items: MenuItem[], opener: HTMLElement) => void;
}) {
  const { t } = useI18n();
  const siblingsMenu = (parentId: string | null, current: string, opener: HTMLElement) => {
    const parent = folders.find((folder) => folder.id === parentId);
    openMenu(
      t('foldersIn', { name: parent?.name ?? t('inbox') }),
      folders
        .filter((folder) => folder.parentId === parentId && !folder.deletedAt)
        .map((folder) => ({
          id: folder.id,
          label: folder.name,
          icon: FolderIcon,
          checked: folder.id === current,
          run: () => onNavigate({ view: 'all', folder: folder.id }),
        })),
      opener,
    );
  };
  return (
    <nav className="breadcrumb" aria-label={t('breadcrumb')}>
      <ol>
        <li>
          <button className="crumb" onClick={() => onNavigate({ view: 'inbox' })}>
            {t('inbox')}
          </button>
        </li>
        {trail.map((folder, index) => (
          <li key={folder.id}>
            <button
              className="crumb-separator"
              aria-label={t('foldersIn', {
                name: trail[index - 1]?.name ?? t('inbox'),
              })}
              aria-haspopup="menu"
              onClick={(event) => siblingsMenu(folder.parentId, folder.id, event.currentTarget)}
            >
              <CaretRightIcon aria-hidden />
            </button>
            {index === trail.length - 1 ? (
              <h1 aria-current="page">{folder.name}</h1>
            ) : (
              <button
                className="crumb"
                onClick={() => onNavigate({ view: 'all', folder: folder.id })}
              >
                {folder.name}
              </button>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
