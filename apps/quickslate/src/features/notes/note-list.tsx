import {
  MagnifyingGlassIcon,
  PlusIcon,
  PushPinIcon,
  CheckSquareIcon,
  ArchiveIcon,
  TrashIcon,
  FolderIcon,
  HashIcon,
  ListIcon,
  NotePencilIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { NoteSummary } from '../../shared/contracts';
import type { Folder } from '../../shared/contracts';
import { noteExcerpt, noteTitle } from '../../shared/contracts';
import { useI18n } from '../../i18n/context';
import { moveFocus } from '../../components/roving';
import type { View } from './sidebar';
import { TrashedFolders } from './trashed-folders';

export function NoteList({
  title,
  view,
  notes,
  selectedId,
  query,
  onQuery,
  scope,
  onOpen,
  onTrash,
  onNew,
  onMenu,
  loading,
  more,
  onMore,
  selected,
  onSelect,
  onBulk,
  offline,
  folders,
  onRestoreFolder,
  onClearTrash,
}: {
  title: string;
  view: View;
  notes: NoteSummary[];
  selectedId: string | null;
  query: string;
  onQuery: (value: string) => void;
  scope?: { name: string; active: boolean; onChange: (active: boolean) => void };
  onOpen: (id: string) => void;
  onTrash: (id: string) => void;
  onNew: () => void;
  onMenu: () => void;
  loading: boolean;
  more: boolean;
  onMore: () => void;
  selected: Set<string>;
  onSelect: (id: string) => void;
  onBulk: (action: 'move' | 'tag' | 'archive' | 'trash') => void;
  offline: boolean;
  folders: Folder[];
  onRestoreFolder: (id: string) => void;
  onClearTrash: () => void;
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
  const typed = useRef({ text: '', at: 0 });
  const selecting = selected.size > 0;
  const [focused, setFocused] = useState<string | null>(null);
  const tabbable =
    [focused, selectedId].find((id) => notes.some((note) => note.id === id)) ?? notes[0]?.id;
  const options = () => [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
  const keyDown = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    const items = options();
    if (moveFocus(event, items, 'vertical')) return;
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
      <header className="list-heading">
        <button
          className="icon-button mobile-menu"
          onClick={onMenu}
          aria-label={t('openNavigation')}
        >
          <ListIcon />
        </button>
        <h1>{title}</h1>
        <button className="icon-button" onClick={onNew} aria-label={t('newNote')}>
          <PlusIcon />
        </button>
      </header>
      <div className="search-field" data-tooltip={t('searchHint')}>
        <MagnifyingGlassIcon />
        <input
          id="note-search"
          type="search"
          aria-label={t('search')}
          placeholder={t('search')}
          aria-description={t('searchHint')}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
      </div>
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
      <div className="list-caption">
        <span>
          {selected.size
            ? t('selected', { count: selected.size })
            : t('notes_other', { count: notes.length })}
        </span>
        <button
          className="icon-button"
          aria-label={t('selectNotes')}
          onClick={() => {
            if (notes[0]) onSelect(notes[0].id);
          }}
        >
          <CheckSquareIcon />
        </button>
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
      {selected.size > 0 && (
        <div className="bulk-toolbar">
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
              onClick={() => onBulk(action)}
            >
              <Icon aria-hidden />
              <span className="bulk-label">{t(short)}</span>
            </button>
          ))}
        </div>
      )}
      {offline && <p className="list-offline">{t('localSearch')}</p>}
      <div className="note-list" aria-busy={loading}>
        {view === 'trash' && <TrashedFolders folders={folders} onRestore={onRestoreFolder} />}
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
                  onClick={() => onOpen(note.id)}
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
                  <time dateTime={note.updatedAt}>
                    {new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(
                      new Date(note.updatedAt),
                    )}
                  </time>
                  {note.tags[0] && (
                    <span>
                      <HashIcon />
                      {note.tags[0]}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
        {!loading &&
          !notes.length &&
          !(view === 'trash' && folders.some((folder) => folder.deletedAt)) && (
            <div className="list-empty">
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
          <div className="loading-state" role="status">
            {t('loading')}
          </div>
        )}
        {more && (
          <button className="load-more" onClick={onMore}>
            {t('loadMore')}
          </button>
        )}
      </div>
    </section>
  );
}
