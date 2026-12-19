import { Fragment, useEffect, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import {
  CaretRightIcon,
  DotsThreeIcon,
  ExportIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  NotePencilIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
  ArrowsDownUpIcon,
  FileTextIcon,
  PushPinIcon,
  CopyIcon,
  ArchiveIcon,
  ArrowSquareOutIcon,
  TrayIcon,
} from '@phosphor-icons/react';
import { limits, noteTitle } from '../../shared/contracts';
import { folderNotes } from './tree-notes';
import type { Folder, Note, NoteSummary } from '../../shared/contracts';
import { useI18n, errorKey } from '../../i18n/context';
import { moveFocus } from '../../components/roving';
import { ContextMenu } from '../../components/context-menu';
import type { MenuItem } from '../../components/context-menu';
import type { NoteLocation } from './note-location';

type Zone = 'before' | 'inside' | 'after';
type Editing =
  | { mode: 'create'; parentId: string | null }
  | { mode: 'rename'; id: string }
  | { mode: 'renameNote'; id: string };
export type DragKind = 'note' | 'folder';

export function readDrag(transfer: DataTransfer): { kind: DragKind; id: string } | null {
  const [kind, id] = transfer.getData('application/quickslate').split(':');
  return (kind === 'note' || kind === 'folder') && id ? { kind, id } : null;
}

type TreeNoteAction = 'move' | 'pin' | 'duplicate' | 'archiveNote' | 'deleteNote';
export interface TreeNotes {
  showNotes: boolean;
  onToggleNotes: () => void;
  inboxOpen: boolean;
  onToggleInbox: () => void;
  drafts: ReadonlyMap<string, Note>;
  selectedNoteId: string | null;
  openCount: number;
  refreshKey: number;
  loadNotes: (
    folderId: string | null,
    offset: number,
  ) => Promise<{ notes: NoteSummary[]; next: number | null }>;
  onOpenNote: (id: string, permanent?: boolean) => void;
  onNoteAction: (action: TreeNoteAction, id: string) => void;
  onRenameNote: (id: string, title: string) => void;
}
type Contents = Record<string, { notes: NoteSummary[]; next: number | null }>;
const inbox = 'inbox';
const folderOf = (branchId: string) => (branchId === inbox ? null : branchId);

export function FolderTree({
  folders,
  noteCounts,
  collapsed,
  location,
  onCollapse,
  onNavigate,
  onSave,
  onTrash,
  onMove,
  onNewNote,
  onDrop,
  onReorder,
  showNotes,
  onToggleNotes,
  inboxOpen,
  onToggleInbox,
  drafts,
  selectedNoteId,
  openCount,
  refreshKey,
  loadNotes,
  onOpenNote,
  onNoteAction,
  onRenameNote,
}: {
  folders: Folder[];
  noteCounts: Record<string, number>;
  collapsed: string[];
  location: NoteLocation;
  onCollapse: (id: string) => void;
  onNavigate: (location: NoteLocation) => void;
  onSave: (folder: Folder) => Promise<void>;
  onTrash: (folder: Folder) => void;
  onMove: (folder: Folder) => void;
  onNewNote: (folderId: string) => void;
  onDrop: (kind: DragKind, id: string, folderId: string | null) => void;
  onReorder: (id: string, parentId: string | null, index: number) => Promise<void>;
} & TreeNotes) {
  const { t, locale } = useI18n();
  const tree = useRef<HTMLDivElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<{
    label: string;
    items: MenuItem[];
    x: number;
    y: number;
    opener: HTMLElement;
  } | null>(null);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const opened = useRef(false);
  const settled = useRef(false);
  const dragging = useRef<string | null>(null);
  const expanding = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; zone: Zone } | null>(null);
  const [contents, setContents] = useState<Contents>({});
  const live = folders.filter((folder) => !folder.deletedAt);
  const children = (parentId: string | null) =>
    live.filter((folder) => folder.parentId === parentId);
  const titleOf = (note: NoteSummary) =>
    noteTitle({ ...note, content: note.excerpt }, t('untitled'));
  const notesIn = (branchId: string): NoteSummary[] =>
    showNotes
      ? folderNotes(
          contents[branchId]?.notes ?? [],
          drafts.values(),
          folderOf(branchId),
          titleOf,
          locale,
        )
      : [];
  const inboxShown = showNotes && inboxOpen;
  const hasChildren = (folder: Folder) =>
    children(folder.id).length > 0 ||
    (showNotes && ((noteCounts[folder.id] ?? 0) > 0 || notesIn(folder.id).length > 0));
  const isOpen = (folder: Folder) => hasChildren(folder) && !collapsed.includes(folder.id);
  const visible = (parentId: string | null): Folder[] =>
    children(parentId).flatMap((folder) => [folder, ...(isOpen(folder) ? visible(folder.id) : [])]);
  const shown = visible(null);
  const shownNotes = new Set(
    [...(inboxShown ? [inbox] : []), ...shown.filter(isOpen).map((folder) => folder.id)].flatMap(
      (id) => notesIn(id).map((note) => note.id),
    ),
  );
  const tabbable =
    selectedNoteId && shownNotes.has(selectedNoteId)
      ? selectedNoteId
      : shown.some((folder) => folder.id === location.folder)
        ? location.folder
        : showNotes
          ? inbox
          : shown[0]?.id;
  const openIds = [
    ...(inboxShown ? [inbox] : []),
    ...shown.filter((folder) => isOpen(folder)).map((folder) => folder.id),
  ].join();
  const loaded = useRef(new Map<string, number>());
  useEffect(() => {
    if (!showNotes) return;
    let cancelled = false;
    void (async () => {
      for (const id of openIds.split(',').filter(Boolean)) {
        if (cancelled) return;
        if (loaded.current.get(id) === refreshKey) continue;
        loaded.current.set(id, refreshKey);
        try {
          const result = await loadNotes(folderOf(id), 0);
          if (!cancelled) setContents((previous) => ({ ...previous, [id]: result }));
        } catch {
          loaded.current.delete(id);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openIds, showNotes, refreshKey, loadNotes]);
  const revealed = useRef<string | null>(null);
  const scrollPending = useRef<string | null>(null);
  const selectedFolder = selectedNoteId ? drafts.get(selectedNoteId)?.folderId : undefined;
  useEffect(() => {
    if (!showNotes || !selectedNoteId || !selectedFolder) return;
    if (revealed.current !== `${selectedNoteId}:${openCount}`) {
      revealed.current = `${selectedNoteId}:${openCount}`;
      scrollPending.current = selectedNoteId;
      const ancestors: string[] = [];
      for (
        let folder = live.find((item) => item.id === selectedFolder);
        folder && !ancestors.includes(folder.id);
        folder = live.find((item) => item.id === folder?.parentId)
      )
        ancestors.push(folder.id);
      for (const id of ancestors) if (collapsed.includes(id)) onCollapse(id);
    }
    const row = scrollPending.current
      ? tree.current?.querySelector(`[data-note="${scrollPending.current}"]`)
      : null;
    if (!row) return;
    scrollPending.current = null;
    row.scrollIntoView({ block: 'nearest' });
  });
  const showMore = (folderId: string) => {
    const current = contents[folderId];
    if (!current || current.next === null) return;
    void loadNotes(folderOf(folderId), current.next).then((result) =>
      setContents((previous) => ({
        ...previous,
        [folderId]: {
          notes: [...(previous[folderId]?.notes ?? []), ...result.notes],
          next: result.next,
        },
      })),
    );
  };
  const pendingFocus = useRef<string | null>(null);
  const applyFocus = () => {
    const id = pendingFocus.current;
    const element = id
      ? tree.current?.querySelector<HTMLElement>(`[data-folder="${id}"], [data-note="${id}"]`)
      : null;
    if (!element) return;
    pendingFocus.current = null;
    element.focus();
  };
  useEffect(applyFocus);
  const focusFolder = (id: string) => {
    pendingFocus.current = id;
    requestAnimationFrame(applyFocus);
  };
  const validate = (name: string, parentId: string | null, id?: string) => {
    if (!name) return t('folderNameRequired');
    const taken = children(parentId).some(
      (folder) =>
        folder.id !== id &&
        folder.name.toLocaleLowerCase(locale) === name.toLocaleLowerCase(locale),
    );
    return taken ? t('folderNameTaken') : '';
  };
  const commit = (value: string, cancelIfEmpty: boolean) => {
    if (!editing || settled.current) return;
    const name = value.trim();
    if (editing.mode === 'renameNote') {
      settled.current = true;
      const id = editing.id;
      setEditing(null);
      const note = drafts.get(id);
      const shownTitle = [...Object.values(contents)]
        .flatMap((entry) => entry.notes)
        .find((item) => item.id === id);
      if (name !== (note?.title ?? shownTitle?.title ?? '')) onRenameNote(id, name);
      focusFolder(id);
      return;
    }
    const current =
      editing.mode === 'rename' ? live.find((folder) => folder.id === editing.id) : undefined;
    if ((cancelIfEmpty && !name) || (current && current.name === name)) {
      cancel();
      return;
    }
    const parentId = editing.mode === 'create' ? editing.parentId : (current?.parentId ?? null);
    const problem = validate(name, parentId, current?.id);
    if (problem) {
      setError(problem);
      return;
    }
    const siblings = children(parentId);
    settled.current = true;
    const folder: Folder = current
      ? { ...current, name }
      : {
          id: crypto.randomUUID(),
          name,
          parentId,
          position: Math.max(-1, ...siblings.map((sibling) => sibling.position)) + 1,
          deletedAt: null,
        };
    setEditing(null);
    setError('');
    onSave(folder)
      .then(() => focusFolder(folder.id))
      .catch((caught: unknown) => {
        settled.current = false;
        setEditing(current ? { mode: 'rename', id: current.id } : editing);
        setError(t(errorKey(caught)));
      });
  };
  const cancel = () => {
    settled.current = true;
    const target =
      editing?.mode === 'rename' || editing?.mode === 'renameNote' ? editing.id : editing?.parentId;
    setEditing(null);
    setError('');
    if (target) focusFolder(target);
    else requestAnimationFrame(() => newButton.current?.focus());
  };
  const startCreate = (parentId: string | null) => {
    if (parentId && collapsed.includes(parentId)) onCollapse(parentId);
    setError('');
    settled.current = false;
    setEditing({ mode: 'create', parentId });
  };
  const startRename = (id: string) => {
    setError('');
    settled.current = false;
    setEditing({ mode: 'rename', id });
  };
  const folderItems = (folder: Folder): MenuItem[] => [
    {
      id: 'note',
      label: t('newNoteHere'),
      icon: NotePencilIcon,
      run: () => onNewNote(folder.id),
    },
    {
      id: 'subfolder',
      label: t('newSubfolder'),
      icon: FolderPlusIcon,
      run: () => startCreate(folder.id),
    },
    {
      id: 'rename',
      label: t('rename'),
      icon: PencilSimpleIcon,
      run: () => startRename(folder.id),
    },
    {
      id: 'move',
      label: t('moveFolder'),
      icon: ArrowsDownUpIcon,
      run: () => onMove(folder),
    },
    {
      id: 'export',
      label: t('folderExport'),
      icon: ExportIcon,
      run: () => {
        const link = document.createElement('a');
        link.href = `/api/export?folder=${folder.id}`;
        link.download = '';
        link.click();
      },
    },
    {
      id: 'trash',
      label: t('deleteFolder'),
      icon: TrashIcon,
      danger: true,
      run: () => onTrash(folder),
    },
  ];
  const openMenu = (folder: Folder, x: number, y: number, opener: HTMLElement) =>
    setMenu({
      label: `${t('folderActions')}: ${folder.name}`,
      items: folderItems(folder),
      x,
      y,
      opener,
    });
  const editor = (initial: string, label = t('folderName')) => (
    <div className="folder-edit">
      <input
        autoFocus
        defaultValue={initial}
        maxLength={limits.folderName}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'folder-edit-error' : undefined}
        onFocus={(event) => event.currentTarget.select()}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter') {
            event.preventDefault();
            commit(event.currentTarget.value, false);
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            cancel();
          }
        }}
        onBlur={(event) => commit(event.currentTarget.value, true)}
      />
      {error && (
        <p className="folder-edit-error" id="folder-edit-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
  const keyDown = (event: KeyboardEvent<HTMLDivElement>, folder: Folder) => {
    if (event.target !== event.currentTarget) return;
    const items = [...(tree.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
    if (moveFocus(event, items, 'vertical')) return;
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const siblings = children(folder.parentId);
      const position = siblings.findIndex((item) => item.id === folder.id);
      const next = position + (event.key === 'ArrowUp' ? -1 : 1);
      if (next >= 0 && next < siblings.length) reorder(folder.id, folder.parentId, next);
      return;
    }
    const index = items.indexOf(event.currentTarget);
    const open = isOpen(folder);
    const expandable = hasChildren(folder);
    let target: HTMLElement | undefined;
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      const rect = event.currentTarget.getBoundingClientRect();
      openMenu(folder, rect.left + 24, rect.top + 30, event.currentTarget);
    } else if (event.key === 'ArrowRight' && expandable && !open) onCollapse(folder.id);
    else if (event.key === 'ArrowRight' && open) target = items[index + 1];
    else if (event.key === 'ArrowLeft' && open) onCollapse(folder.id);
    else if (event.key === 'ArrowLeft' && folder.parentId)
      target = items.find((item) => item.dataset.folder === folder.parentId);
    else if (event.key === 'Enter') onNavigate({ view: 'all', folder: folder.id });
    else if (event.key === 'F2') startRename(folder.id);
    else if (event.key === 'Delete') onTrash(folder);
    else if (
      event.key.length === 1 &&
      event.key.trim() &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      target = typeAhead(event.key, items, index);
    } else return;
    event.preventDefault();
    target?.focus();
  };
  const typeAhead = (key: string, items: HTMLElement[], index: number) => {
    const needle = key.toLocaleLowerCase(locale);
    return [...items.slice(index + 1), ...items.slice(0, index + 1)].find((item) =>
      (item.dataset.name ?? '').toLocaleLowerCase(locale).startsWith(needle),
    );
  };
  const noteItems = (note: NoteSummary): MenuItem[] => [
    {
      id: 'open',
      label: t('open'),
      icon: ArrowSquareOutIcon,
      run: () => onOpenNote(note.id, true),
    },
    {
      id: 'rename',
      label: t('rename'),
      icon: PencilSimpleIcon,
      run: () => {
        setError('');
        settled.current = false;
        setEditing({ mode: 'renameNote', id: note.id });
      },
    },
    {
      id: 'move',
      label: t('moveFolder'),
      icon: ArrowsDownUpIcon,
      run: () => onNoteAction('move', note.id),
    },
    {
      id: 'pin',
      label: t(note.pinnedAt ? 'unpin' : 'pin'),
      icon: PushPinIcon,
      run: () => onNoteAction('pin', note.id),
    },
    {
      id: 'duplicate',
      label: t('duplicate'),
      icon: CopyIcon,
      run: () => onNoteAction('duplicate', note.id),
    },
    {
      id: 'archive',
      label: t('archiveNote'),
      icon: ArchiveIcon,
      run: () => onNoteAction('archiveNote', note.id),
    },
    {
      id: 'trash',
      label: t('deleteNote'),
      icon: TrashIcon,
      danger: true,
      run: () => onNoteAction('deleteNote', note.id),
    },
  ];
  const openNoteMenu = (note: NoteSummary, x: number, y: number, opener: HTMLElement) =>
    setMenu({ label: titleOf(note), items: noteItems(note), x, y, opener });
  const noteKeyDown = (event: KeyboardEvent<HTMLDivElement>, note: NoteSummary) => {
    if (event.target !== event.currentTarget) return;
    const items = [...(tree.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
    if (moveFocus(event, items, 'vertical')) return;
    let target: HTMLElement | undefined;
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      const rect = event.currentTarget.getBoundingClientRect();
      openNoteMenu(note, rect.left + 24, rect.top + 30, event.currentTarget);
    } else if (event.key === 'ArrowLeft')
      target = items.find((item) => item.dataset.folder === (note.folderId ?? inbox));
    else if (event.key === 'Enter') onOpenNote(note.id, true);
    else if (event.key === 'F2') {
      setError('');
      settled.current = false;
      setEditing({ mode: 'renameNote', id: note.id });
    } else if (event.key === 'Delete') onNoteAction('deleteNote', note.id);
    else if (
      event.key.length === 1 &&
      event.key.trim() &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    )
      target = typeAhead(event.key, items, items.indexOf(event.currentTarget));
    else return;
    event.preventDefault();
    target?.focus();
  };
  const within = (id: string, ancestor: string) => {
    let current = live.find((folder) => folder.id === id);
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      if (current.id === ancestor) return true;
      seen.add(current.id);
      current = live.find((folder) => folder.id === current?.parentId);
    }
    return false;
  };
  const stopExpanding = () => {
    if (expanding.current) clearTimeout(expanding.current.timer);
    expanding.current = null;
  };
  const endDrag = () => {
    dragging.current = null;
    stopExpanding();
    setDropAt(null);
  };
  const reorder = (id: string, parentId: string | null, index: number) => {
    void onReorder(id, parentId, index).then(() => focusFolder(id));
  };
  const dragOver = (event: DragEvent<HTMLDivElement>, folder: Folder) => {
    const dragged = dragging.current;
    if (dragged && within(folder.id, dragged)) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const share = (event.clientY - rect.top) / rect.height;
    const zone: Zone = !dragged
      ? 'inside'
      : share < 0.25
        ? 'before'
        : share > 0.75
          ? 'after'
          : 'inside';
    if (dropAt?.id !== folder.id || dropAt.zone !== zone) setDropAt({ id: folder.id, zone });
    if (zone !== 'inside' || isOpen(folder) || !hasChildren(folder)) stopExpanding();
    else if (expanding.current?.id !== folder.id) {
      stopExpanding();
      expanding.current = { id: folder.id, timer: setTimeout(() => onCollapse(folder.id), 700) };
    }
  };
  const drop = (event: DragEvent, folder: Folder) => {
    event.preventDefault();
    const dragged = dragging.current;
    const zone = dropAt?.id === folder.id ? dropAt.zone : 'inside';
    endDrag();
    if (!dragged) {
      const drag = readDrag(event.dataTransfer);
      if (drag) onDrop(drag.kind, drag.id, folder.id);
      return;
    }
    if (within(folder.id, dragged)) return;
    if (zone === 'inside') {
      reorder(dragged, folder.id, children(folder.id).filter((item) => item.id !== dragged).length);
      return;
    }
    const siblings = children(folder.parentId).filter((item) => item.id !== dragged);
    const index = siblings.findIndex((item) => item.id === folder.id);
    reorder(dragged, folder.parentId, zone === 'before' ? index : index + 1);
  };
  const contextMenu = (event: MouseEvent<HTMLElement>, folder: Folder) => {
    event.preventDefault();
    if (opened.current) return;
    openMenu(folder, event.clientX, event.clientY, event.currentTarget);
  };
  const createRow = (parentId: string | null, depth: number) =>
    editing?.mode === 'create' && editing.parentId === parentId ? (
      <div className="folder-row editing" style={{ paddingLeft: 10 + depth * 14 }}>
        <span className="folder-toggle" aria-hidden />
        <FolderIcon className="folder-glyph" aria-hidden />
        {editor('')}
      </div>
    ) : null;
  const branchNotes = (branchId: string | null) => {
    if (!branchId) return { notes: [], more: '', size: 0 };
    const notes = notesIn(branchId);
    const loaded = contents[branchId];
    const remaining =
      loaded && loaded.next !== null
        ? Math.max(0, (noteCounts[branchId] ?? 0) - loaded.notes.length)
        : 0;
    const more =
      branchId === inbox
        ? loaded && loaded.next !== null
          ? t('loadMore')
          : ''
        : remaining
          ? t('showMore_other', { count: remaining })
          : '';
    return { notes, more, size: notes.length + (more ? 1 : 0) };
  };
  const noteRows = (branchId: string | null, depth: number, before: number) => {
    const { notes, more, size } = branchNotes(branchId);
    return (
      <>
        {notes.map((note, index) => noteRow(note, depth, before + size, before + index + 1))}
        {branchId && more && (
          <div
            role="treeitem"
            data-name=""
            aria-level={depth + 1}
            aria-setsize={before + size}
            aria-posinset={before + size}
            tabIndex={-1}
            className="folder-row tree-more"
            style={{ paddingLeft: 10 + depth * 14 }}
            onClick={() => showMore(branchId)}
            onKeyDown={(event) => {
              const items = [
                ...(tree.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []),
              ];
              if (moveFocus(event, items, 'vertical')) return;
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                showMore(branchId);
              }
            }}
          >
            <span className="folder-toggle" aria-hidden />
            {more}
          </div>
        )}
      </>
    );
  };
  const inboxKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const items = [...(tree.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
    if (moveFocus(event, items, 'vertical')) return;
    const index = items.indexOf(event.currentTarget);
    let target: HTMLElement | undefined;
    if (event.key === 'ArrowRight' && !inboxOpen) onToggleInbox();
    else if (event.key === 'ArrowRight') target = items[index + 1];
    else if (event.key === 'ArrowLeft' && inboxOpen) onToggleInbox();
    else if (event.key === 'Enter') onNavigate({ view: 'inbox' });
    else if (
      event.key.length === 1 &&
      event.key.trim() &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    )
      target = typeAhead(event.key, items, index);
    else return;
    event.preventDefault();
    target?.focus();
  };
  const inboxRow = (siblings: number) => {
    const current = location.view === 'inbox' && !location.folder && !location.tags?.length;
    return (
      <>
        <div
          role="treeitem"
          data-folder={inbox}
          data-name={t('inbox')}
          aria-level={1}
          aria-setsize={siblings}
          aria-posinset={1}
          aria-expanded={inboxOpen}
          aria-selected={current}
          tabIndex={tabbable === inbox ? 0 : -1}
          className={`folder-row ${current ? 'active' : ''}`}
          style={{ paddingLeft: 10 }}
          onKeyDown={inboxKeyDown}
          onClick={() => onNavigate({ view: 'inbox' })}
          data-drop={dropAt?.id === inbox ? 'inside' : undefined}
          onDragOver={(event) => {
            if (dragging.current) return;
            event.preventDefault();
            if (dropAt?.id !== inbox) setDropAt({ id: inbox, zone: 'inside' });
          }}
          onDragLeave={(event) => {
            if (
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            )
              return;
            if (dropAt?.id === inbox) setDropAt(null);
          }}
          onDrop={(event) => {
            event.preventDefault();
            endDrag();
            const drag = readDrag(event.dataTransfer);
            if (drag?.kind === 'note') onDrop('note', drag.id, null);
          }}
        >
          <span
            className="folder-toggle"
            aria-hidden
            onClick={(event) => {
              event.stopPropagation();
              onToggleInbox();
            }}
          >
            <CaretRightIcon className={inboxOpen ? 'expanded' : ''} />
          </span>
          <TrayIcon className="folder-glyph" aria-hidden />
          <span className="folder-label">{t('inbox')}</span>
        </div>
        {inboxOpen && noteRows(inbox, 1, 0)}
      </>
    );
  };
  const noteRow = (note: NoteSummary, depth: number, setSize: number, position: number) => {
    const renaming = editing?.mode === 'renameNote' && editing.id === note.id;
    const title = titleOf(note);
    return (
      <div
        key={note.id}
        role="treeitem"
        data-note={note.id}
        data-name={title}
        aria-level={depth + 1}
        aria-setsize={setSize}
        aria-posinset={position}
        aria-selected={selectedNoteId === note.id}
        aria-current={selectedNoteId === note.id ? 'true' : undefined}
        aria-keyshortcuts="Shift+F10 F2 Delete"
        tabIndex={note.id === tabbable ? 0 : -1}
        className={`folder-row note-node ${selectedNoteId === note.id ? 'active' : ''}`}
        style={{ paddingLeft: 10 + depth * 14 }}
        draggable={!renaming}
        onKeyDown={(event) => noteKeyDown(event, note)}
        onClick={() => {
          if (!renaming) onOpenNote(note.id);
        }}
        onDoubleClick={() => {
          if (!renaming) onOpenNote(note.id, true);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          openNoteMenu(note, event.clientX, event.clientY, event.currentTarget);
        }}
        onDragStart={(event) => {
          event.dataTransfer.setData('application/quickslate', `note:${note.id}`);
          event.dataTransfer.effectAllowed = 'move';
        }}
      >
        <span className="folder-toggle" aria-hidden />
        <FileTextIcon className="folder-glyph" aria-hidden />
        {renaming ? (
          editor(note.title, t('noteTitle'))
        ) : (
          <span className="folder-label" title={title}>
            {title}
          </span>
        )}
        {note.pinnedAt && !renaming && (
          <PushPinIcon className="note-node-pin" weight="fill" aria-hidden />
        )}
      </div>
    );
  };
  const branch = (parentId: string | null, depth: number): ReactNode => {
    const siblingNotes = branchNotes(parentId).size;
    const lead = parentId === null && showNotes ? 1 : 0;
    const folderCount = children(parentId).length;
    return (
      <>
        {lead > 0 && inboxRow(lead + folderCount)}
        {children(parentId).map((folder, index, siblings) => {
          const expandable = hasChildren(folder);
          const open = isOpen(folder);
          const count = noteCounts[folder.id] ?? 0;
          const renaming = editing?.mode === 'rename' && editing.id === folder.id;
          const Glyph = open ? FolderOpenIcon : FolderIcon;
          return (
            <Fragment key={folder.id}>
              <div
                role="treeitem"
                data-folder={folder.id}
                data-name={folder.name}
                aria-level={depth + 1}
                aria-setsize={lead + siblings.length + siblingNotes}
                aria-posinset={lead + index + 1}
                aria-expanded={expandable ? open : undefined}
                aria-selected={location.folder === folder.id}
                aria-current={location.folder === folder.id ? 'page' : undefined}
                aria-description={[count ? t('notes_other', { count }) : '', t('folderKeys')]
                  .filter(Boolean)
                  .join('. ')}
                aria-keyshortcuts="Shift+F10 F2 Delete Alt+ArrowUp Alt+ArrowDown"
                tabIndex={folder.id === tabbable ? 0 : -1}
                onKeyDown={(event) => keyDown(event, folder)}
                className={`folder-row ${location.folder === folder.id ? 'active' : ''}`}
                style={{ paddingLeft: 10 + depth * 14 }}
                draggable={!renaming}
                onClick={() => {
                  if (opened.current) opened.current = false;
                  else if (!renaming) onNavigate({ view: 'all', folder: folder.id });
                }}
                onContextMenu={(event) => contextMenu(event, folder)}
                onPointerDown={(event) => {
                  opened.current = false;
                  if (event.pointerType !== 'touch') return;
                  const target = event.currentTarget;
                  const { clientX: x, clientY: y } = event;
                  press.current = {
                    x,
                    y,
                    timer: setTimeout(() => {
                      opened.current = true;
                      openMenu(folder, x, y, target);
                    }, 500),
                  };
                }}
                onPointerMove={(event) => {
                  if (
                    press.current &&
                    Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) >
                      10
                  ) {
                    clearTimeout(press.current.timer);
                    press.current = null;
                  }
                }}
                onPointerUp={() => {
                  if (press.current) clearTimeout(press.current.timer);
                  press.current = null;
                }}
                onPointerCancel={() => {
                  if (press.current) clearTimeout(press.current.timer);
                  press.current = null;
                }}
                data-drop={dropAt?.id === folder.id ? dropAt.zone : undefined}
                onDragStart={(event) => {
                  event.dataTransfer.setData('application/quickslate', `folder:${folder.id}`);
                  event.dataTransfer.effectAllowed = 'move';
                  dragging.current = folder.id;
                }}
                onDragEnd={endDrag}
                onDragOver={(event) => dragOver(event, folder)}
                onDragLeave={(event) => {
                  if (
                    event.relatedTarget instanceof Node &&
                    event.currentTarget.contains(event.relatedTarget)
                  )
                    return;
                  if (dropAt?.id === folder.id) setDropAt(null);
                  if (expanding.current?.id === folder.id) stopExpanding();
                }}
                onDrop={(event) => drop(event, folder)}
              >
                <span
                  className="folder-toggle"
                  aria-hidden
                  onClick={(event) => {
                    if (!expandable) return;
                    event.stopPropagation();
                    onCollapse(folder.id);
                  }}
                >
                  {expandable && <CaretRightIcon className={open ? 'expanded' : ''} />}
                </span>
                <Glyph className="folder-glyph" aria-hidden />
                {renaming ? (
                  editor(folder.name)
                ) : (
                  <span className="folder-label" title={folder.name}>
                    {folder.name}
                  </span>
                )}
                {count > 0 && !renaming && (
                  <span className="folder-count" aria-hidden>
                    {new Intl.NumberFormat(locale).format(count)}
                  </span>
                )}
                {!renaming && (
                  <button
                    className="row-action icon-button"
                    aria-hidden
                    aria-label={`${t('folderActions')}: ${folder.name}`}
                    tabIndex={-1}
                    onClick={(event) => {
                      event.stopPropagation();
                      const rect = event.currentTarget.getBoundingClientRect();
                      openMenu(folder, rect.left, rect.bottom + 4, event.currentTarget);
                    }}
                  >
                    <DotsThreeIcon />
                  </button>
                )}
              </div>
              {(open || (editing?.mode === 'create' && editing.parentId === folder.id)) &&
                branch(folder.id, depth + 1)}
            </Fragment>
          );
        })}
        {createRow(parentId, depth)}
        {noteRows(parentId, depth, folderCount)}
      </>
    );
  };
  return (
    <>
      <div className="section-label">
        <span id="folders-heading">{t('folders')}</span>
        <button
          ref={newButton}
          className="icon-button"
          aria-label={t('newFolder')}
          onClick={() => startCreate(null)}
        >
          <PlusIcon />
        </button>
        <button
          className="icon-button"
          aria-label={t('showNotesInTree')}
          aria-pressed={showNotes}
          onClick={onToggleNotes}
        >
          <FileTextIcon />
        </button>
      </div>
      <div ref={tree} className="folder-tree" role="tree" aria-labelledby="folders-heading">
        {branch(null, 0)}
      </div>
      {menu && (
        <ContextMenu
          label={menu.label}
          x={menu.x}
          y={menu.y}
          returnFocus={menu.opener.closest<HTMLElement>('[role="treeitem"]') ?? menu.opener}
          onClose={() => setMenu(null)}
          items={menu.items}
        />
      )}
    </>
  );
}
