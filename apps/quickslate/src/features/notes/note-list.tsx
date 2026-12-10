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
import type { NoteSummary } from '../../shared/contracts';
import type { Folder } from '../../shared/contracts';
import { noteExcerpt, noteTitle } from '../../shared/contracts';
import { useI18n } from '../../i18n/context';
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
              onClick={() => onBulk(action)}
            >
              <Icon />
            </button>
          ))}
        </div>
      )}
      {offline && <p className="list-offline">{t('localSearch')}</p>}
      <div className="note-list" aria-busy={loading}>
        {view === 'trash' && <TrashedFolders folders={folders} onRestore={onRestoreFolder} />}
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
            <button
              className="note-row-content"
              aria-current={selectedId === note.id ? 'true' : undefined}
              onClick={() => onOpen(note.id)}
            >
              <div className="note-row-title">
                <span>{noteTitle({ ...note, content: note.excerpt }, t('untitled'))}</span>
                {note.pinnedAt && <PushPinIcon weight="fill" />}
              </div>
              {note.excerpt.trim() ? (
                <p>{noteExcerpt({ ...note, content: note.excerpt }, t('untitled'))}</p>
              ) : (
                <p>{t('editorPlaceholder')}</p>
              )}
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
