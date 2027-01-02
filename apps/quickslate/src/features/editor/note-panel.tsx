import { Shortcut } from '../workspace/shortcut';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';
import { z } from 'zod';
import {
  ArrowLeftIcon,
  PlusIcon,
  PushPinIcon,
  DotsThreeIcon,
  PaperclipIcon,
  ClockCounterClockwiseIcon,
  XIcon,
  LinkIcon,
  CheckIcon,
  CopyIcon,
  CloudSlashIcon,
  ArrowClockwiseIcon,
  NotePencilIcon,
  CaretRightIcon,
  TrashIcon,
  FolderIcon,
  TrayIcon,
  ExportIcon,
  ArchiveIcon,
  ArrowCounterClockwiseIcon,
  ArrowUUpLeftIcon,
} from '@phosphor-icons/react';
import type { Attachment, Folder, Note, NoteFields, Preferences } from '../../shared/contracts';
import {
  attachmentPath,
  attachmentSchema,
  limits,
  noteTitle,
  listSchema,
} from '../../shared/contracts';
import type { VisualEditorHandle } from './visual-editor';
import { attachmentBlock, countLinkMarkers, insertBlock, insertInline } from './insert';
import { useI18n, errorKey } from '../../i18n/context';
import type { MessageKey } from '../../i18n/messages';
import type { DraftStore, SyncStatus } from '../sync/draft-store';
import { api, okSchema } from '../sync/api';
import { Dialog } from '../../components/dialog';
import { LoadError } from '../../components/load-error';
import { Select } from '../../components/select';
import { folderOptions } from '../notes/folder-options';
import { HistoryDialog } from './history-dialog';
import { EditorSkeleton } from './editor-skeleton';
import { TagPicker } from './tag-picker';
import { caretPoint, rankTags, tagQuery, TagMenu } from './tag-menu';
import { ExportDialog } from './export-dialog';
import { DeleteForeverDialog } from '../notes/delete-forever-dialog';

const VisualEditor = lazy(() => import('./visual-editor'));

const problems: SyncStatus[] = ['offline', 'syncError', 'storageError', 'sessionExpired'];
const menuIcons = {
  duplicate: CopyIcon,
  copyLink: LinkIcon,
  exportNote: ExportIcon,
  revisions: ClockCounterClockwiseIcon,
  archiveNote: ArchiveIcon,
  unarchive: ArrowCounterClockwiseIcon,
  deleteNote: TrashIcon,
  restore: ArrowUUpLeftIcon,
  deleteForever: TrashIcon,
};
export type NoteAction =
  | 'deleteNote'
  | 'restore'
  | 'archiveNote'
  | 'unarchive'
  | 'pin'
  | 'duplicate'
  | 'copyMarkdown'
  | 'copyLink'
  | 'deleteForever';

function MenuIcon({ action }: { action: keyof typeof menuIcons }) {
  const Icon = menuIcons[action];
  return <Icon aria-hidden />;
}
export function NotePanel({
  note,
  store,
  status,
  folders,
  preferences,
  dark,
  onPreferences,
  onBack,
  onAction,
  onNew,
  notify,
  tabStrip,
  tabsButton,
  overlay,
  onClose,
  tagCounts,
  tagColours,
}: {
  note: Note | null;
  store: DraftStore;
  status: SyncStatus;
  folders: Folder[];
  preferences: Preferences;
  dark: boolean;
  onPreferences: (changes: Partial<Preferences>) => void;
  onBack: () => void;
  onAction: (action: NoteAction) => void;
  onNew: () => void;
  notify: (message: string, undo?: () => void, tone?: 'success' | 'error') => void;
  tabStrip?: ReactNode;
  tabsButton?: ReactNode;
  overlay?: ReactNode;
  onClose?: () => void;
  tagCounts: Record<string, number>;
  tagColours: Record<string, string>;
}) {
  const { t, locale } = useI18n();
  const editedDate = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
    [locale],
  );
  const rejected = useSyncExternalStore(store.subscribe, () => store.getSnapshot().rejected);
  const [menu, setMenu] = useState(false);
  const [history, setHistory] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [attachmentList, setAttachmentList] = useState<Attachment[]>([]);
  const [attachmentsError, setAttachmentsError] = useState<MessageKey | null>(null);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState<Attachment | null>(null);
  const [linkQuery, setLinkQuery] = useState<string | null>(null);
  const [links, setLinks] = useState<z.infer<typeof listSchema>['notes']>([]);
  const [tagMenu, setTagMenu] = useState<{
    query: string;
    caret: number;
    active: number;
    x: number;
    y: number;
  } | null>(null);
  const tagMenuId = useId();
  const dismissedTag = useRef<{ start: number; query: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const source = useRef<HTMLTextAreaElement>(null);
  const sourceFocused = useRef(false);
  const visual = useRef<VisualEditorHandle | null>(null);
  const fromMarker = useRef(false);
  const [seenStatus, setSeenStatus] = useState(status);
  const [announcement, setAnnouncement] = useState('');
  if (seenStatus !== status) {
    setSeenStatus(status);
    if (problems.includes(status)) setAnnouncement(t(status));
    else if (status === 'saved' && problems.includes(seenStatus))
      setAnnouncement(t('syncRecovered'));
  }
  const currentNote = useRef(note);
  currentNote.current = note;
  const noteId = note?.id;
  useEffect(() => {
    sourceFocused.current = false;
  }, [noteId]);
  const tagOptions = tagMenu ? rankTags(tagMenu.query, tagCounts) : [];
  const updateTagMenu = (area: HTMLTextAreaElement) => {
    const caret = area.selectionStart;
    const query = area.selectionEnd === caret ? tagQuery(area.value.slice(0, caret)) : null;
    const skip = dismissedTag.current;
    if (query !== null && skip?.start === caret - query.length - 1 && skip.query === query) return;
    dismissedTag.current = null;
    if (query === null) {
      setTagMenu(null);
      return;
    }
    const point = caretPoint(area, caret - query.length - 1);
    setTagMenu((current) => ({
      query,
      caret,
      active: current?.query === query ? current.active : 0,
      ...point,
    }));
  };
  const insertTag = (area: HTMLTextAreaElement, name: string) => {
    if (!tagMenu) return;
    const start = tagMenu.caret - tagMenu.query.length - 1;
    const text = `#${name} `;
    change({
      content: area.value.slice(0, start) + text + area.value.slice(tagMenu.caret),
    });
    setTagMenu(null);
    requestAnimationFrame(() => area.setSelectionRange(start + text.length, start + text.length));
  };
  const change = (fields: Partial<NoteFields>, options?: { checkpoint?: boolean }) => {
    const current = currentNote.current;
    if (current && !current.deletedAt) store.edit(current, fields, options);
  };
  const loadAttachments = useCallback((id: string) => {
    setAttachmentsError(null);
    void api(`/notes/${id}/attachments`, z.array(attachmentSchema))
      .then((list) => {
        if (currentNote.current?.id === id) setAttachmentList(list);
      })
      .catch(() => {
        if (currentNote.current?.id === id)
          setAttachmentsError(navigator.onLine ? 'error_server' : 'uploadOffline');
      });
  }, []);
  useEffect(() => {
    setMenu(false);
    setHistory(false);
    setExporting(false);
    setAttachmentList([]);
    setAttachmentsError(null);
    if (noteId) loadAttachments(noteId);
  }, [noteId, loadAttachments]);
  useEffect(() => {
    if (!menu) return;
    const anchor = menuButton.current?.parentElement;
    anchor?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Node && anchor?.contains(event.target))) setMenu(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [menu]);
  useEffect(() => {
    if (linkQuery === null) return;
    let cancelled = false;
    const timeout = setTimeout(() => {
      void api(`/notes?q=${encodeURIComponent(linkQuery)}`, listSchema)
        .then((result) => {
          if (!cancelled) setLinks(result.notes);
        })
        .catch(() => {
          if (!cancelled) setLinks([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [linkQuery]);
  async function upload(file: File) {
    if (!navigator.onLine) throw new Error('uploadOffline');
    const fresh = currentNote.current;
    if (fresh?.version === 0 && !store.getSnapshot().queued.has(fresh.id)) store.edit(fresh, {});
    await store.flushOrThrow();
    const current = currentNote.current;
    if (!current) throw new Error('notFound');
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const attachment = await api(`/notes/${current.id}/attachments`, attachmentSchema, {
        method: 'POST',
        body: form,
      });
      setAttachmentList((files) => [...files, attachment]);
      return attachmentPath(attachment.id);
    } finally {
      setUploading(false);
    }
  }
  function place(noteId: string, text: string, block: boolean, marker = false) {
    const current = currentNote.current;
    if (!current || current.id !== noteId || current.deletedAt) return;
    if (preferences.mode !== 'markdown') {
      if (visual.current?.insert(text, marker ? '[[' : undefined)) return;
    }
    const area = preferences.mode === 'markdown' && sourceFocused.current ? source.current : null;
    let start = area?.selectionStart ?? current.content.length;
    const end = area?.selectionEnd ?? start;
    if (marker && current.content.slice(start - 2, start) === '[[') start -= 2;
    const result = (block ? insertBlock : insertInline)(current.content, start, end, text);
    store.edit(current, { content: result.content });
    if (area)
      requestAnimationFrame(() => {
        area.focus();
        area.setSelectionRange(result.caret, result.caret);
      });
  }
  async function attach(files: FileList | File[]) {
    const noteId = currentNote.current?.id;
    if (!noteId) return;
    const links: { link: string; image: boolean }[] = [];
    for (const file of Array.from(files)) {
      try {
        const url = await upload(file);
        const image = file.type.startsWith('image/');
        links.push({
          link: `${image ? '!' : ''}[${file.name.replace(/[[\]\\]/g, '')}](${url})`,
          image,
        });
      } catch (error) {
        notify(t(navigator.onLine ? errorKey(error) : 'uploadOffline'), undefined, 'error');
      }
    }
    if (links.length) place(noteId, attachmentBlock(links), true);
  }
  if (!note)
    return (
      <section className="editor-panel empty-editor" aria-label={t('editor')}>
        {tabStrip}
        <div>
          <NotePencilIcon className="empty-editor-icon" />
          <h2>{t('chooseNote')}</h2>
          <p>{t('chooseHint')}</p>
          <button className="primary" onClick={onNew}>
            <PlusIcon />
            {t('newNote')}
          </button>
          <span className="empty-keyboard">
            <Shortcut id="newNote" />
          </span>
        </div>
      </section>
    );
  const title = noteTitle(note, t('untitled'));
  const folder = folders.find((folder) => folder.id === note.folderId);
  const words = note.content.match(/\S+/g)?.length ?? 0;
  return (
    <section
      className={`editor-panel ${onClose ? 'split-secondary' : ''}`}
      aria-label={onClose ? t('splitView') : t('editor')}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          event.currentTarget.classList.add('file-drop');
        }
      }}
      onDragLeave={(event) => event.currentTarget.classList.remove('file-drop')}
      onDrop={(event) => {
        event.currentTarget.classList.remove('file-drop');
        if (event.defaultPrevented) return;
        event.preventDefault();
        const area = source.current;
        if (area && event.target === area) {
          const position = document.caretPositionFromPoint(event.clientX, event.clientY);
          if (position?.offsetNode === area) {
            area.setSelectionRange(position.offset, position.offset);
            sourceFocused.current = true;
          }
        }
        if (event.dataTransfer.files.length) void attach(event.dataTransfer.files);
      }}
    >
      {tabStrip}
      {overlay}
      <header className="editor-heading">
        <button className="icon-button mobile-back" aria-label={t('back')} onClick={onBack}>
          <ArrowLeftIcon />
        </button>
        {tabsButton}
        <div className="breadcrumbs">
          <span>{folder?.name ?? t('inbox')}</span>
          <>
            <CaretRightIcon />
            <span>{title}</span>
          </>
        </div>
        <div
          className={`sync-state ${['syncError', 'storageError', 'sessionExpired'].includes(status) ? 'error' : status === 'offline' ? 'offline' : ''}`}
        >
          {status === 'saved' ? (
            <CheckIcon />
          ) : status === 'offline' ? (
            <CloudSlashIcon />
          ) : (
            <ArrowClockwiseIcon />
          )}
          <span>{t(status)}</span>
          <span className="visually-hidden" role="status">
            {announcement}
          </span>
        </div>
        <div className="editor-actions">
          <button
            className={`icon-button ${note.pinnedAt ? 'is-pinned' : ''}`}
            aria-label={t(note.pinnedAt ? 'unpin' : 'pin')}
            onClick={() => change({ pinnedAt: note.pinnedAt ? null : new Date().toISOString() })}
          >
            <PushPinIcon weight={note.pinnedAt ? 'fill' : 'regular'} />
          </button>
          <button
            className="icon-button"
            aria-label={t('copyMarkdown')}
            onClick={() => onAction('copyMarkdown')}
          >
            <CopyIcon />
          </button>
          <div className="menu-anchor">
            <button
              ref={menuButton}
              className="icon-button"
              aria-label={t('more')}
              aria-haspopup="menu"
              aria-expanded={menu}
              aria-controls={menu ? menuId : undefined}
              onClick={() => setMenu(!menu)}
            >
              <DotsThreeIcon weight="bold" />
            </button>
            {menu && (
              <div
                className="dropdown"
                role="menu"
                id={menuId}
                aria-label={t('more')}
                onKeyDown={(event) => {
                  const items = [
                    ...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'),
                  ];
                  const index = items.findIndex((item) => item === document.activeElement);
                  const target: Record<string, number> = {
                    ArrowDown: index + 1,
                    ArrowUp: index - 1,
                    Home: 0,
                    End: items.length - 1,
                  };
                  const next = target[event.key];
                  if (next !== undefined) {
                    event.preventDefault();
                    items.at(next % items.length)?.focus();
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    setMenu(false);
                    menuButton.current?.focus();
                  }
                  if (event.key === 'Tab') setMenu(false);
                }}
              >
                {(note.deletedAt
                  ? (['restore', 'deleteForever', 'exportNote'] as const)
                  : ([
                      'duplicate',
                      'copyLink',
                      'exportNote',
                      'revisions',
                      note.archivedAt ? 'unarchive' : 'archiveNote',
                      'deleteNote',
                    ] as const)
                ).map((action) => (
                  <button
                    role="menuitem"
                    key={action}
                    className={
                      action === 'deleteForever' || action === 'deleteNote' ? 'danger' : ''
                    }
                    onClick={() => {
                      setMenu(false);
                      menuButton.current?.focus();
                      if (action === 'revisions') setHistory(true);
                      else if (action === 'exportNote') setExporting(true);
                      else onAction(action);
                    }}
                  >
                    <MenuIcon action={action} />
                    {t(action)}
                  </button>
                ))}
              </div>
            )}
          </div>
          {onClose && (
            <button className="icon-button" aria-label={t('closeSplit')} onClick={onClose}>
              <XIcon />
            </button>
          )}
        </div>
      </header>
      <div className="editor-mode-bar">
        <div className="segmented" role="group" aria-label={t('toggleEditor')}>
          <button
            className={preferences.mode === 'visual' ? 'active' : ''}
            aria-pressed={preferences.mode === 'visual'}
            onClick={() => onPreferences({ mode: 'visual' })}
          >
            {t('visual')}
          </button>
          <button
            className={preferences.mode === 'markdown' ? 'active' : ''}
            aria-pressed={preferences.mode === 'markdown'}
            onClick={() => onPreferences({ mode: 'markdown' })}
          >
            {t('markdown')}
          </button>
        </div>
        <button
          className="icon-button"
          aria-label={t('revisions')}
          onClick={() => setHistory(true)}
        >
          <ClockCounterClockwiseIcon />
        </button>
      </div>
      {rejected.has(note.id) && (
        <div className="note-banner" role="alert">
          <span>{t('noteRejected')}</span>
        </div>
      )}
      {(note.deletedAt || note.archivedAt) && (
        <div className="note-banner">
          <span>{t(note.deletedAt ? 'trashNotice' : 'archivedNotice')}</span>
          <button onClick={() => onAction(note.deletedAt ? 'restore' : 'unarchive')}>
            {t('restore')}
          </button>
        </div>
      )}
      <div
        className="editor-scroll"
        key={note.id}
        onPaste={(event) => {
          if (event.clipboardData.files.length && preferences.mode === 'markdown') {
            event.preventDefault();
            void attach(event.clipboardData.files);
          }
        }}
      >
        <div className="note-title-area">
          <input
            className="note-title"
            aria-label={t('titlePlaceholder')}
            placeholder={
              /^#{1,6}\s+\S/m.test(note.content)
                ? t('titlePlaceholder')
                : title === t('untitled')
                  ? t('untitled')
                  : title
            }
            value={note.title}
            onChange={(event) => change({ title: event.target.value })}
            readOnly={Boolean(note.deletedAt)}
            maxLength={limits.title}
          />
          <div className="note-metadata">
            <Select
              className="metadata-select"
              label={t('moveTo')}
              value={note.folderId ?? ''}
              disabled={Boolean(note.deletedAt)}
              onChange={(folderId) => change({ folderId: folderId || null })}
              options={[
                { value: '', label: t('noFolder'), icon: <TrayIcon /> },
                ...folderOptions(
                  folders,
                  (folder) => !folder.deletedAt || folder.id === note.folderId,
                ).map(({ folder, depth }) => ({
                  value: folder.id,
                  label: folder.name,
                  depth,
                  icon: <FolderIcon />,
                })),
              ]}
            />
            <span className="metadata-divider" />
            <TagPicker
              tags={note.tags}
              counts={tagCounts}
              colours={tagColours}
              disabled={Boolean(note.deletedAt)}
              onChange={(next) => change({ tags: next })}
            />
          </div>
        </div>
        {preferences.mode === 'markdown' ? (
          <textarea
            ref={source}
            key={`${note.id}-source`}
            className="markdown-editor"
            aria-label={t('markdown')}
            placeholder={t('editorPlaceholder')}
            value={note.content}
            readOnly={Boolean(note.deletedAt)}
            autoFocus={note.version === 0}
            spellCheck={false}
            aria-controls={tagMenu ? tagMenuId : undefined}
            aria-activedescendant={tagMenu ? `${tagMenuId}-${tagMenu.active}` : undefined}
            onFocus={() => {
              sourceFocused.current = true;
            }}
            onBlur={() => setTagMenu(null)}
            onKeyUp={(event) => {
              if (!['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(event.key))
                updateTagMenu(event.currentTarget);
            }}
            onClick={(event) => updateTagMenu(event.currentTarget)}
            onKeyDown={(event) => {
              if (!tagMenu || !tagOptions.length) return;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                setTagMenu({
                  ...tagMenu,
                  active: (tagMenu.active + step + tagOptions.length) % tagOptions.length,
                });
              } else if (event.key === 'Enter' || event.key === 'Tab') {
                const option = tagOptions[tagMenu.active];
                if (!option) return;
                event.preventDefault();
                insertTag(event.currentTarget, option.name);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                dismissedTag.current = {
                  start: tagMenu.caret - tagMenu.query.length - 1,
                  query: tagMenu.query,
                };
                setTagMenu(null);
              }
            }}
            onChange={(event) => {
              change({ content: event.target.value });
              updateTagMenu(event.target);
              if (event.target.value.slice(0, event.target.selectionStart).endsWith('[[')) {
                fromMarker.current = true;
                setLinkQuery('');
              }
            }}
          />
        ) : null}
        {preferences.mode === 'markdown' && tagMenu && tagOptions.length > 0 && (
          <TagMenu
            id={tagMenuId}
            options={tagOptions}
            active={tagMenu.active}
            x={tagMenu.x}
            y={tagMenu.y}
            onActive={(active) => setTagMenu({ ...tagMenu, active })}
            onPick={(option) => {
              if (source.current) insertTag(source.current, option.name);
            }}
          />
        )}
        {preferences.mode === 'markdown' ? null : (
          <Suspense fallback={<EditorSkeleton />}>
            <VisualEditor
              key={note.id}
              handle={visual}
              content={note.content}
              onChange={(content) => {
                const added =
                  countLinkMarkers(content) > countLinkMarkers(currentNote.current?.content ?? '');
                change({ content });
                if (added) {
                  fromMarker.current = true;
                  setLinkQuery('');
                }
              }}
              onUpload={async (file) => {
                try {
                  return await upload(file);
                } catch (error) {
                  notify(t(errorKey(error)), undefined, 'error');
                  throw error;
                }
              }}
              readOnly={Boolean(note.deletedAt)}
              tagCounts={tagCounts}
              autoFocus={note.version === 0}
              dark={dark}
            />
          </Suspense>
        )}
        <AttachmentList
          note={note}
          attachmentList={attachmentList}
          attachmentsError={attachmentsError}
          onRetry={() => loadAttachments(note.id)}
          setRemoving={setRemoving}
        />
      </div>
      <footer className="editor-footer">
        <div>
          <button
            className="icon-button"
            aria-label={t('addAttachment')}
            disabled={uploading || Boolean(note.deletedAt)}
            onClick={() => input.current?.click()}
          >
            <PaperclipIcon />
          </button>
          <button
            className="icon-button"
            aria-label={t('linkNote')}
            onClick={() => {
              fromMarker.current = false;
              setLinkQuery('');
            }}
          >
            <LinkIcon />
          </button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              if (event.target.files) void attach(event.target.files);
              event.target.value = '';
            }}
          />
          {uploading && <small>{t('uploadProgress')}</small>}
        </div>
        {note.content.length > limits.content * 0.9 && (
          <small className="size-warning" role="status">
            {t(note.content.length > limits.content ? 'contentTooLong' : 'contentNearLimit', {
              count: new Intl.NumberFormat(locale).format(limits.content),
            })}
          </small>
        )}
        <span>{t('words_other', { count: words })}</span>
        <time className="editor-date">
          {t('edited', {
            date: editedDate.format(new Date(note.updatedAt)),
          })}
        </time>
      </footer>
      {history && (
        <HistoryDialog
          noteId={note.id}
          onClose={() => setHistory(false)}
          onRestore={(revision) => {
            const previous = { title: note.title, content: note.content };
            change({ title: revision.title, content: revision.content }, { checkpoint: true });
            setHistory(false);
            notify(t('revisionRestored'), () => change(previous, { checkpoint: true }));
          }}
        />
      )}
      {exporting && (
        <ExportDialog note={note} onClose={() => setExporting(false)} notify={notify} />
      )}
      {removing && (
        <DeleteForeverDialog
          title={t('deleteAttachmentTitle')}
          body={t('deleteAttachmentBody', { name: removing.name })}
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            const file = removing;
            setRemoving(null);
            void store
              .flushOrThrow()
              .then(async () => {
                await api(`/attachments/${file.id}`, okSchema, { method: 'DELETE', body: '{}' });
                setAttachmentList((files) => files.filter((item) => item.id !== file.id));
                notify(t('attachmentDeleted'));
              })
              .catch((error: unknown) => notify(t(errorKey(error)), undefined, 'error'));
          }}
        />
      )}
      {linkQuery !== null && (
        <Dialog title={t('linkNote')} onClose={() => setLinkQuery(null)}>
          <input
            data-autofocus
            placeholder={t('linkHint')}
            aria-label={t('linkNote')}
            value={linkQuery}
            onChange={(event) => setLinkQuery(event.target.value)}
          />
          <div className="link-results">
            {links
              .filter((linked) => linked.id !== note.id)
              .map((linked) => (
                <button
                  key={linked.id}
                  onClick={() => {
                    const label = noteTitle(
                      { ...linked, content: linked.excerpt },
                      t('untitled'),
                    ).replace(/[[\]\\]/g, '');
                    const marker = fromMarker.current;
                    fromMarker.current = false;
                    setLinkQuery(null);
                    setTimeout(() =>
                      place(note.id, `[${label}](/?note=${linked.id})`, false, marker),
                    );
                  }}
                >
                  {noteTitle({ ...linked, content: linked.excerpt }, t('untitled'))}
                </button>
              ))}
          </div>
        </Dialog>
      )}
    </section>
  );
}

function AttachmentList({
  note,
  attachmentList,
  attachmentsError,
  onRetry,
  setRemoving,
}: {
  note: Note;
  attachmentList: Attachment[];
  attachmentsError: MessageKey | null;
  onRetry: () => void;
  setRemoving: (file: Attachment) => void;
}) {
  const { t, locale } = useI18n();
  return (
    (attachmentList.length > 0 || attachmentsError) && (
      <section className="attachments">
        <h3>{t('attachments')}</h3>
        {attachmentsError && <LoadError message={t(attachmentsError)} onRetry={onRetry} />}
        {attachmentList.map((file) => {
          const unused = !note.content.includes(attachmentPath(file.id));
          return (
            <div className="attachment-row" key={file.id}>
              <a href={attachmentPath(file.id)} download={file.name}>
                <PaperclipIcon />
                <span>{file.name}</span>
                {unused && <em>{t('attachmentUnused')}</em>}
                <small>
                  {new Intl.NumberFormat(locale, {
                    style: 'unit',
                    unit: 'kilobyte',
                    maximumFractionDigits: 0,
                  }).format(file.size / 1024)}
                </small>
              </a>
              {unused && !note.deletedAt && (
                <button
                  className="icon-button"
                  aria-label={`${t('deleteAttachment')}: ${file.name}`}
                  onClick={() => setRemoving(file)}
                >
                  <TrashIcon />
                </button>
              )}
            </div>
          );
        })}
      </section>
    )
  );
}
