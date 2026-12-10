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
} from '@phosphor-icons/react';
import type { Folder } from '../../shared/contracts';
import { useI18n, errorKey } from '../../i18n/context';
import { moveFocus } from '../../components/roving';
import { ContextMenu } from '../../components/context-menu';
import type { Location } from './sidebar';

type Zone = 'before' | 'inside' | 'after';
type Editing = { mode: 'create'; parentId: string | null } | { mode: 'rename'; id: string };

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
}: {
  folders: Folder[];
  noteCounts: Record<string, number>;
  collapsed: string[];
  location: Location;
  onCollapse: (id: string) => void;
  onNavigate: (location: Location) => void;
  onSave: (folder: Folder) => Promise<void>;
  onTrash: (folder: Folder) => void;
  onMove: (folder: Folder) => void;
  onNewNote: (folderId: string) => void;
  onDrop: (kind: string, id: string, folderId: string | null) => void;
  onReorder: (id: string, parentId: string | null, index: number) => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const tree = useRef<HTMLDivElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<{
    folder: Folder;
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
  const live = folders.filter((folder) => !folder.deletedAt);
  const children = (parentId: string | null) =>
    live.filter((folder) => folder.parentId === parentId);
  const isOpen = (folder: Folder) =>
    children(folder.id).length > 0 && !collapsed.includes(folder.id);
  const visible = (parentId: string | null): Folder[] =>
    children(parentId).flatMap((folder) => [folder, ...(isOpen(folder) ? visible(folder.id) : [])]);
  const shown = visible(null);
  const tabbable = shown.some((folder) => folder.id === location.folder)
    ? location.folder
    : shown[0]?.id;
  const pendingFocus = useRef<string | null>(null);
  const applyFocus = () => {
    const element = pendingFocus.current
      ? tree.current?.querySelector<HTMLElement>(`[data-folder="${pendingFocus.current}"]`)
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
    const target = editing?.mode === 'rename' ? editing.id : editing?.parentId;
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
  const openMenu = (folder: Folder, x: number, y: number, opener: HTMLElement) =>
    setMenu({ folder, x, y, opener });
  const editor = (initial: string) => (
    <div className="folder-edit">
      <input
        autoFocus
        defaultValue={initial}
        maxLength={100}
        aria-label={t('folderName')}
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
    const hasChildren = children(folder.id).length > 0;
    let target: HTMLElement | undefined;
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      const rect = event.currentTarget.getBoundingClientRect();
      openMenu(folder, rect.left + 24, rect.top + 30, event.currentTarget);
    } else if (event.key === 'ArrowRight' && hasChildren && !open) onCollapse(folder.id);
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
      const key = event.key.toLocaleLowerCase(locale);
      const order = [...shown.slice(index + 1), ...shown.slice(0, index + 1)];
      const match = order.find((item) => item.name.toLocaleLowerCase(locale).startsWith(key));
      target = items.find((item) => item.dataset.folder === match?.id);
    } else return;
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
    if (zone !== 'inside' || isOpen(folder) || !children(folder.id).length) stopExpanding();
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
      const [kind, id] = event.dataTransfer.getData('application/quickslate').split(':');
      if (kind && id) onDrop(kind, id, folder.id);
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
  const branch = (parentId: string | null, depth: number): ReactNode => (
    <>
      {children(parentId).map((folder, index, siblings) => {
        const hasChildren = children(folder.id).length > 0;
        const open = isOpen(folder);
        const count = noteCounts[folder.id] ?? 0;
        const renaming = editing?.mode === 'rename' && editing.id === folder.id;
        const Glyph = open ? FolderOpenIcon : FolderIcon;
        return (
          <Fragment key={folder.id}>
            <div
              role="treeitem"
              data-folder={folder.id}
              aria-level={depth + 1}
              aria-setsize={siblings.length}
              aria-posinset={index + 1}
              aria-expanded={hasChildren ? open : undefined}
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
                  Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 10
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
                  if (!hasChildren) return;
                  event.stopPropagation();
                  onCollapse(folder.id);
                }}
              >
                {hasChildren && <CaretRightIcon className={open ? 'expanded' : ''} />}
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
    </>
  );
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
      </div>
      <div ref={tree} className="folder-tree" role="tree" aria-labelledby="folders-heading">
        {branch(null, 0)}
      </div>
      {menu && (
        <ContextMenu
          label={`${t('folderActions')}: ${menu.folder.name}`}
          x={menu.x}
          y={menu.y}
          returnFocus={menu.opener.closest<HTMLElement>('[role="treeitem"]') ?? menu.opener}
          onClose={() => setMenu(null)}
          items={[
            {
              id: 'note',
              label: t('newNoteHere'),
              icon: NotePencilIcon,
              run: () => onNewNote(menu.folder.id),
            },
            {
              id: 'subfolder',
              label: t('newSubfolder'),
              icon: FolderPlusIcon,
              run: () => startCreate(menu.folder.id),
            },
            {
              id: 'rename',
              label: t('rename'),
              icon: PencilSimpleIcon,
              run: () => startRename(menu.folder.id),
            },
            {
              id: 'move',
              label: t('moveFolder'),
              icon: ArrowsDownUpIcon,
              run: () => onMove(menu.folder),
            },
            {
              id: 'export',
              label: t('folderExport'),
              icon: ExportIcon,
              run: () => {
                const link = document.createElement('a');
                link.href = `/api/export?folder=${menu.folder.id}`;
                link.download = '';
                link.click();
              },
            },
            {
              id: 'trash',
              label: t('deleteFolder'),
              icon: TrashIcon,
              danger: true,
              run: () => onTrash(menu.folder),
            },
          ]}
        />
      )}
    </>
  );
}
