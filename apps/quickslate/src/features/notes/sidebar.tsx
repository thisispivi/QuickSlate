import { Shortcut } from './shortcut';
import { shortcutKeys } from './shortcuts';
import {
  NotePencilIcon,
  PlusIcon,
  TrayIcon,
  PushPinIcon,
  ClockCounterClockwiseIcon,
  FilesIcon,
  ArchiveIcon,
  TrashIcon,
  DotsThreeIcon,
  HashIcon,
  GearSixIcon,
  SidebarSimpleIcon,
  CommandIcon,
} from '@phosphor-icons/react';
import type { Folder } from '../../shared/contracts';
import { useI18n } from '../../i18n/context';
import type { KeyboardEvent } from 'react';
import { moveFocus } from '../../components/roving';
import { FolderTree } from './folder-tree';
import type { TreeNotes } from './folder-tree';

export type View = 'scratchpad' | 'inbox' | 'pinned' | 'recent' | 'all' | 'archive' | 'trash';
export interface Location {
  view: View;
  folder?: string;
  tag?: string;
}
export const viewIcons = {
  scratchpad: NotePencilIcon,
  inbox: TrayIcon,
  pinned: PushPinIcon,
  recent: ClockCounterClockwiseIcon,
  all: FilesIcon,
  archive: ArchiveIcon,
  trash: TrashIcon,
} satisfies Record<View, typeof TrashIcon>;
const views = (['scratchpad', 'inbox', 'pinned', 'recent', 'all'] as const).map(
  (view) => [view, viewIcons[view]] as const,
);

export function Sidebar({
  inert,
  location,
  folders,
  noteCounts,
  tags,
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
  onTag,
  onHide,
}: {
  inert: boolean;
  location: Location;
  folders: Folder[];
  noteCounts: Record<string, number>;
  tags: string[];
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
  onDrop: (kind: string, id: string, folderId: string | null) => void;
  onSettings: () => void;
  onCommands: () => void;
  onTag: (tag: string | null) => void;
  onHide: () => void;
}) {
  const { t } = useI18n();
  const active = (view: View) => location.view === view && !location.folder && !location.tag;
  const drop = (event: React.DragEvent, folderId: string | null) => {
    event.preventDefault();
    event.currentTarget.classList.remove('drop-target');
    const payload = event.dataTransfer.getData('application/quickslate');
    const [kind, id] = payload.split(':');
    if (kind && id) onDrop(kind, id, folderId);
  };
  const tabbableTag = location.tag && tags.includes(location.tag) ? location.tag : tags[0];
  const labels = (event: KeyboardEvent<HTMLElement>, selector: string) => [
    ...(event.currentTarget.closest('.sidebar')?.querySelectorAll<HTMLElement>(selector) ?? []),
  ];
  const opensActions = (event: KeyboardEvent) =>
    event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
  const tagKeyDown = (event: KeyboardEvent<HTMLButtonElement>, tag: string) => {
    if (moveFocus(event, labels(event, '.tag-navigation .nav-item'), 'vertical')) return;
    if (!opensActions(event)) return;
    event.preventDefault();
    onTag(tag);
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
        <div className="section-label">
          <button onClick={() => onTag(null)}>{t('tags')}</button>
          <button className="icon-button" aria-label={t('newTag')} onClick={() => onTag(null)}>
            <PlusIcon />
          </button>
        </div>
        <div className="tag-navigation">
          {tags.map((tag) => (
            <div className="tag-row" key={tag}>
              <button
                className={`nav-item ${location.tag === tag ? 'active' : ''}`}
                aria-current={location.tag === tag ? 'page' : undefined}
                tabIndex={tag === tabbableTag ? 0 : -1}
                aria-description={t('tagKeys')}
                aria-keyshortcuts="Shift+F10"
                onClick={() => onNavigate({ view: 'all', tag })}
                onKeyDown={(event) => tagKeyDown(event, tag)}
              >
                <HashIcon />
                <span>{tag}</span>
              </button>
              <button
                className="icon-button row-action"
                aria-label={`${t('rename')}: ${tag}`}
                tabIndex={-1}
                onClick={() => onTag(tag)}
              >
                <DotsThreeIcon />
              </button>
            </div>
          ))}
        </div>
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
    </aside>
  );
}
