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
  FolderIcon,
  CaretRightIcon,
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
  onFolder,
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
  onFolder: (folder: Folder | null) => void;
  onDrop: (kind: string, id: string, folderId: string | null) => void;
  onSettings: () => void;
  onCommands: () => void;
  onTag: (tag: string | null) => void;
  onHide: () => void;
}) {
  const { t, locale } = useI18n();
  const active = (view: View) => location.view === view && !location.folder && !location.tag;
  const drop = (event: React.DragEvent, folderId: string | null) => {
    event.preventDefault();
    event.currentTarget.classList.remove('drop-target');
    const payload = event.dataTransfer.getData('application/quickslate');
    const [kind, id] = payload.split(':');
    if (kind && id) onDrop(kind, id, folderId);
  };
  const visibleFolders = (parentId: string | null): Folder[] =>
    folders
      .filter((folder) => folder.parentId === parentId && !folder.deletedAt)
      .flatMap((folder) => [
        folder,
        ...(collapsed.includes(folder.id) ? [] : visibleFolders(folder.id)),
      ]);
  const shown = visibleFolders(null);
  const tabbableFolder = shown.some((folder) => folder.id === location.folder)
    ? location.folder
    : shown[0]?.id;
  const tabbableTag = location.tag && tags.includes(location.tag) ? location.tag : tags[0];
  const labels = (event: KeyboardEvent<HTMLElement>, selector: string) => [
    ...(event.currentTarget.closest('.sidebar')?.querySelectorAll<HTMLElement>(selector) ?? []),
  ];
  const opensActions = (event: KeyboardEvent) =>
    event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
  const folderKeyDown = (event: KeyboardEvent<HTMLButtonElement>, folder: Folder) => {
    const items = labels(event, '.folder-tree .folder-label');
    if (moveFocus(event, items, 'vertical')) return;
    const hasChildren = folders.some((child) => child.parentId === folder.id && !child.deletedAt);
    const expanded = hasChildren && !collapsed.includes(folder.id);
    const index = items.indexOf(event.currentTarget);
    const parent = items.find((item) => item.dataset.folder === folder.parentId);
    const next = items[index + 1];
    let target: HTMLElement | undefined;
    if (opensActions(event)) onFolder(folder);
    else if (event.key === 'ArrowRight' && hasChildren && !expanded) onCollapse(folder.id);
    else if (event.key === 'ArrowRight' && expanded) target = next;
    else if (event.key === 'ArrowLeft' && expanded) onCollapse(folder.id);
    else if (event.key === 'ArrowLeft' && parent) target = parent;
    else return;
    event.preventDefault();
    target?.focus();
  };
  const tagKeyDown = (event: KeyboardEvent<HTMLButtonElement>, tag: string) => {
    if (moveFocus(event, labels(event, '.tag-navigation .nav-item'), 'vertical')) return;
    if (!opensActions(event)) return;
    event.preventDefault();
    onTag(tag);
  };
  const tree = (parentId: string | null, depth = 0): React.ReactNode =>
    folders
      .filter((folder) => folder.parentId === parentId && !folder.deletedAt)
      .map((folder) => {
        const hasChildren = folders.some(
          (child) => child.parentId === folder.id && !child.deletedAt,
        );
        const isCollapsed = collapsed.includes(folder.id);
        const count = noteCounts[folder.id] ?? 0;
        return (
          <div key={folder.id}>
            <div
              className={`folder-row ${location.folder === folder.id ? 'active' : ''}`}
              style={{ paddingLeft: 10 + depth * 14 }}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData('application/quickslate', `folder:${folder.id}`);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.currentTarget.classList.add('drop-target');
              }}
              onDragLeave={(event) => event.currentTarget.classList.remove('drop-target')}
              onDrop={(event) => drop(event, folder.id)}
            >
              {hasChildren ? (
                <button
                  className="folder-toggle"
                  aria-label={t(isCollapsed ? 'expandFolder' : 'collapseFolder', {
                    name: folder.name,
                  })}
                  aria-expanded={!isCollapsed}
                  tabIndex={-1}
                  onClick={() => onCollapse(folder.id)}
                >
                  <CaretRightIcon className={!isCollapsed ? 'expanded' : ''} />
                </button>
              ) : (
                <FolderIcon className="folder-glyph" />
              )}
              <button
                className="folder-label"
                data-folder={folder.id}
                tabIndex={folder.id === tabbableFolder ? 0 : -1}
                aria-current={location.folder === folder.id ? 'page' : undefined}
                aria-expanded={hasChildren ? !isCollapsed : undefined}
                aria-description={t('folderKeys')}
                aria-keyshortcuts="Shift+F10"
                onClick={() => onNavigate({ view: 'all', folder: folder.id })}
                onKeyDown={(event) => folderKeyDown(event, folder)}
              >
                {folder.name}
              </button>
              {count > 0 && (
                <span className="folder-count" aria-label={t('notes_other', { count })} role="img">
                  {new Intl.NumberFormat(locale).format(count)}
                </span>
              )}
              <button
                className="row-action icon-button"
                aria-label={`${t('folderActions')}: ${folder.name}`}
                tabIndex={-1}
                onClick={() => onFolder(folder)}
              >
                <DotsThreeIcon />
              </button>
            </div>
            {!isCollapsed && tree(folder.id, depth + 1)}
          </div>
        );
      });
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
        <div className="section-label">
          <span>{t('folders')}</span>
          <button
            className="icon-button"
            aria-label={t('newFolder')}
            onClick={() => onFolder(null)}
          >
            <PlusIcon />
          </button>
        </div>
        <div className="folder-tree">{tree(null)}</div>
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
