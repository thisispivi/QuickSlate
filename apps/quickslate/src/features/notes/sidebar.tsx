import { Shortcut } from './shortcut';
import { useShortcutKeys } from './shortcuts';
import {
  PlusIcon,
  TrayIcon,
  PushPinIcon,
  ClockCounterClockwiseIcon,
  FilesIcon,
  ArchiveIcon,
  TrashIcon,
  GearSixIcon,
  SidebarSimpleIcon,
  CommandIcon,
} from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import type { Folder } from '../../shared/contracts';
import { useI18n } from '../../i18n/context';
import { FolderTree, readDrag } from './folder-tree';
import type { DragKind, TreeNotes } from './folder-tree';
import { TagTree } from './tag-tree';
import type { TagTreeProps } from './tag-tree';

export type View = 'inbox' | 'pinned' | 'recent' | 'all' | 'archive' | 'trash';
export interface Location {
  view: View;
  folder?: string;
  tags?: string[];
}
export const viewIcons = {
  inbox: TrayIcon,
  pinned: PushPinIcon,
  recent: ClockCounterClockwiseIcon,
  all: FilesIcon,
  archive: ArchiveIcon,
  trash: TrashIcon,
} satisfies Record<View, typeof TrashIcon>;
const views = (['inbox', 'pinned', 'recent', 'all'] as const).map(
  (view) => [view, viewIcons[view]] as const,
);

export function Sidebar({
  inert,
  resizer,
  location,
  folders,
  noteCounts,
  tagTree,
  collapsed,
  onCollapse,
  onNavigate,
  onNew,
  onSaveFolder,
  onTrashFolder,
  onMoveFolder,
  onNewNoteIn,
  onReorderFolder,
  noteTree,
  onDrop,
  onSettings,
  onCommands,
  onHide,
  onFilter,
}: {
  inert: boolean;
  location: Location;
  folders: Folder[];
  noteCounts: Record<string, number>;
  tagTree: TagTreeProps;
  collapsed: string[];
  onCollapse: (id: string) => void;
  onNavigate: (location: Location) => void;
  onNew: () => void;
  onSaveFolder: (folder: Folder) => Promise<void>;
  onTrashFolder: (folder: Folder) => void;
  onMoveFolder: (folder: Folder) => void;
  onNewNoteIn: (folderId: string) => void;
  onReorderFolder: (id: string, parentId: string | null, index: number) => Promise<void>;
  noteTree: TreeNotes;
  onDrop: (kind: DragKind, id: string, folderId: string | null) => void;
  onSettings: () => void;
  onCommands: () => void;
  onHide: () => void;
  onFilter: (tags: string[]) => void;
  resizer?: ReactNode;
}) {
  const { t } = useI18n();
  const shortcutKeys = useShortcutKeys();
  const active = (view: View) =>
    location.view === view && !location.folder && !location.tags?.length;
  const drop = (event: React.DragEvent, folderId: string | null) => {
    event.preventDefault();
    event.currentTarget.classList.remove('drop-target');
    const drag = readDrag(event.dataTransfer);
    if (drag) onDrop(drag.kind, drag.id, folderId);
  };
  return (
    <aside className="sidebar" inert={inert}>
      <div className="brand">
        <img className="brand-symbol" src="/icon.svg" alt="" />
        <span>{t('appName')}</span>
        <button
          className="icon-button sidebar-hide"
          aria-label={t('hideNavigation')}
          onClick={onHide}
        >
          <SidebarSimpleIcon />
        </button>
      </div>
      <button className="new-note" onClick={onNew}>
        <PlusIcon weight="bold" />
        {t('newNote')}
        <Shortcut id="newNote" />
      </button>
      <nav aria-label={t('welcome')} className="main-navigation">
        {views.map(([view, Icon]) => (
          <button
            key={view}
            className={`nav-item ${active(view) ? 'active' : ''}`}
            aria-current={active(view) ? 'page' : undefined}
            onClick={() => onNavigate({ view })}
            onDragOver={view === 'inbox' ? (event) => event.preventDefault() : undefined}
            onDrop={view === 'inbox' ? (event) => drop(event, null) : undefined}
          >
            <Icon />
            <span>{t(view)}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-scroll">
        <FolderTree
          folders={folders}
          noteCounts={noteCounts}
          collapsed={collapsed}
          location={location}
          onCollapse={onCollapse}
          onNavigate={onNavigate}
          onSave={onSaveFolder}
          onTrash={onTrashFolder}
          onMove={onMoveFolder}
          onNewNote={onNewNoteIn}
          onDrop={onDrop}
          onReorder={onReorderFolder}
          {...noteTree}
        />
        <TagTree {...tagTree} location={location} onNavigate={onNavigate} onFilter={onFilter} />
      </div>
      <div className="sidebar-bottom">
        {(['archive', 'trash'] as const)
          .map((view) => [view, viewIcons[view]] as const)
          .map(([view, Icon]) => (
            <button
              key={view}
              className={`nav-item ${active(view) ? 'active' : ''}`}
              aria-current={active(view) ? 'page' : undefined}
              onClick={() => onNavigate({ view })}
            >
              <Icon />
              <span>{t(view)}</span>
            </button>
          ))}
        <div className="sidebar-footer">
          <button onClick={onSettings}>
            <GearSixIcon />
            {t('settings')}
          </button>
          <button
            className="commands-button"
            aria-label={`${t('commandPalette')} ${shortcutKeys('commands')}`}
            data-tooltip={t('commandPalette')}
            onClick={onCommands}
          >
            <CommandIcon className="touch-only" />
            <Shortcut id="commands" />
          </button>
        </div>
      </div>
      {resizer}
    </aside>
  );
}
