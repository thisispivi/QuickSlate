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
} from '@phosphor-icons/react';
import type { NoteSummary } from '../../shared/contracts';
import { noteTitle } from '../../shared/contracts';
import { useI18n } from '../../i18n/context';
import type { View } from './sidebar';

export function NoteList({
  title,
  view,
  notes,
  selectedId,
  query,
  onQuery,
  onOpen,
  onNew,
  onMenu,
  loading,
  more,
  onMore,
  selected,
  onSelect,
  onBulk,
  offline,
}: {
  title: string;
  view: View;
  notes: NoteSummary[];
  selectedId: string | null;
  query: string;
  onQuery: (value: string) => void;
  onOpen: (id: string) => void;
  onNew: () => void;
  onMenu: () => void;
  loading: boolean;
  more: boolean;
  onMore: () => void;
  selected: Set<string>;
  onSelect: (id: string) => void;
  onBulk: (action: 'move' | 'tag' | 'archive' | 'trash') => void;
  offline: boolean;
}) {
  const { t, locale } = useI18n();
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
      <div className="search-field">
        <MagnifyingGlassIcon />
        <input
          id="note-search"
          type="search"
          aria-label={t('search')}
          placeholder={t('search')}
          title={t('searchHint')}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
        <kbd>⌘ K</kbd>
      </div>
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
      {selected.size > 0 && (
        <div className="bulk-toolbar">
          {(
            [
              ['move', FolderIcon, 'bulkMove'],
              ['tag', HashIcon, 'bulkTag'],
              ['archive', ArchiveIcon, 'bulkArchive'],
              ['trash', TrashIcon, 'bulkTrash'],
            ] as const
          ).map(([action, Icon, label]) => (
            <button
              key={action}
              className="icon-button"
              aria-label={t(label)}
              title={t(label)}
              onClick={() => onBulk(action)}
            >
              <Icon />
            </button>
          ))}
        </div>
      )}
      {offline && <p className="list-offline">{t('localSearch')}</p>}
      <div className="note-list" aria-busy={loading}>
        {notes.map((note) => (
          <div
            key={note.id}
            draggable
            onDragStart={(event) =>
              event.dataTransfer.setData('application/quickslate', `note:${note.id}`)
            }
            className={`note-row ${selectedId === note.id ? 'selected' : ''}`}
          >
            {selected.size > 0 && (
              <input
                className="note-checkbox"
                type="checkbox"
                aria-label={`${t('selectNote')}: ${noteTitle({ ...note, content: note.excerpt }, t('untitled'))}`}
                checked={selected.has(note.id)}
                onChange={() => onSelect(note.id)}
              />
            )}
            <button className="note-row-content" onClick={() => onOpen(note.id)}>
              <div className="note-row-title">
                <span>{noteTitle({ ...note, content: note.excerpt }, t('untitled'))}</span>
                {note.pinnedAt && <PushPinIcon weight="fill" />}
              </div>
              <p>{note.excerpt.replace(/[#*`>[\]]/g, '').trim() || t('editorPlaceholder')}</p>
              <div className="note-row-meta">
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
            </button>
          </div>
        ))}
        {!loading && !notes.length && (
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
            {!query && !['trash', 'archive'].includes(view) && (
              <button className="text-button" onClick={onNew}>
                {t('newNote')}
                <PlusIcon />
              </button>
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
      <div className="list-footer">{t('tagline')}</div>
    </section>
  );
}
