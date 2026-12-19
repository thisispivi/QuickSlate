import {
  ArchiveIcon,
  FolderIcon,
  GearSixIcon,
  HashIcon,
  KeyboardIcon,
  MoonIcon,
  PencilSimpleIcon,
  PlusIcon,
  PushPinIcon,
  SunIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { listSchema, noteTitle } from '../../shared/contracts';
import type { Folder, Note, Preferences } from '../../shared/contracts';
import type { translator } from '../../i18n/context';
import type { NoteAction } from '../editor/note-panel';
import { api } from '../sync/api';
import { viewIcons } from '../notes/sidebar';
import type { NoteLocation } from '../notes/note-location';
import { folderPath } from '../notes/switcher';
import type { SwitcherItem } from '../notes/switcher';

type Translate = ReturnType<typeof translator>;
export type Command = Omit<SwitcherItem, 'kind'>;

/** The palette's actions; those for the open note appear only while one is open. */
export function workspaceCommands({
  t,
  dark,
  mode,
  selectedNote,
  onPreferences,
  create,
  openSettings,
  openShortcuts,
  perform,
  organise,
}: {
  t: Translate;
  dark: boolean;
  mode: Preferences['mode'];
  selectedNote: Note | null;
  onPreferences: (changes: Partial<Preferences>) => void;
  create: () => void;
  openSettings: () => void;
  openShortcuts: () => void;
  perform: (action: NoteAction) => Promise<void>;
  organise: (kind: 'move' | 'tag', id: string) => void;
}): Command[] {
  return [
    { id: 'new', label: t('newNote'), icon: PlusIcon, shortcut: 'newNote', run: create },
    {
      id: 'mode',
      icon: PencilSimpleIcon,
      label: t('toggleEditor'),
      shortcut: 'toggleEditor',
      run: () => onPreferences({ mode: mode === 'visual' ? 'markdown' : 'visual' }),
    },
    {
      id: 'theme',
      icon: dark ? SunIcon : MoonIcon,
      label: t('toggleTheme'),
      run: () => onPreferences({ theme: dark ? 'light' : 'dark' }),
    },
    {
      id: 'settings',
      label: t('settings'),
      icon: GearSixIcon,
      shortcut: 'settings',
      run: openSettings,
    },
    {
      id: 'shortcuts',
      icon: KeyboardIcon,
      label: t('shortcuts'),
      shortcut: 'shortcuts',
      run: openShortcuts,
    },
    ...(selectedNote
      ? [
          {
            id: 'pin',
            icon: PushPinIcon,
            label: t(selectedNote.pinnedAt ? 'unpin' : 'pin'),
            shortcut: 'pinNote' as const,
            run: () => void perform('pin'),
          },
          {
            id: 'archive',
            icon: ArchiveIcon,
            label: t('archiveNote'),
            run: () => void perform('archiveNote'),
          },
          {
            id: 'trash',
            icon: TrashIcon,
            label: t('deleteNote'),
            run: () => void perform('deleteNote'),
          },
          {
            id: 'move',
            icon: FolderIcon,
            label: t('moveTo'),
            run: () => organise('move', selectedNote.id),
          },
          {
            id: 'tag',
            icon: HashIcon,
            label: t('addTag'),
            run: () => organise('tag', selectedNote.id),
          },
        ]
      : []),
  ];
}

/** Everything the palette can jump to: recent and local notes, folders, tags, views, actions. */
export function switcherItems({
  t,
  notes: all,
  recentNotes,
  folders,
  tags,
  commands,
  openNote,
  navigate,
}: {
  t: Translate;
  notes: Iterable<Note>;
  recentNotes: string[];
  folders: Folder[];
  tags: string[];
  commands: Command[];
  openNote: (id: string) => void;
  navigate: (location: NoteLocation) => void;
}): SwitcherItem[] {
  const notes = [...all].filter((note) => !note.deletedAt && !note.archivedAt);
  const noteItem = (note: Note, kind: 'recent' | 'note'): SwitcherItem => ({
    id: `${kind}-${note.id}`,
    kind,
    label: noteTitle(note, t('untitled')),
    detail: folders.find((folder) => folder.id === note.folderId)?.name,
    text: note.content,
    run: () => openNote(note.id),
  });
  return [
    ...recentNotes
      .map((id) => notes.find((note) => note.id === id))
      .filter((note) => note !== undefined)
      .map((note) => noteItem(note, 'recent')),
    ...notes.map((note) => noteItem(note, 'note')),
    ...folders
      .filter((folder) => !folder.deletedAt)
      .map((folder) => ({
        id: `folder-${folder.id}`,
        kind: 'folder' as const,
        label: folder.name,
        detail: folderPath(folder, folders),
        run: () => navigate({ view: 'all', folder: folder.id }),
      })),
    ...tags.map((tag) => ({
      id: `tag-${tag}`,
      kind: 'tag' as const,
      label: `#${tag}`,
      run: () => navigate({ view: 'all', tags: [tag] }),
    })),
    ...(['inbox', 'pinned', 'recent', 'all', 'archive', 'trash'] as const).map((view) => ({
      id: `view-${view}`,
      kind: 'view' as const,
      label: t(view),
      icon: viewIcons[view],
      run: () => navigate({ view }),
    })),
    ...commands.map((command) => ({ ...command, kind: 'action' as const })),
  ];
}

/** Server-side full-text matches for the palette, beyond the notes kept on this device. */
export async function searchNotes(
  text: string,
  t: Translate,
  openNote: (id: string) => void,
): Promise<SwitcherItem[]> {
  const result = await api(`/notes?${new URLSearchParams({ view: 'all', q: text })}`, listSchema);
  return result.notes.map((note) => ({
    id: `note-${note.id}`,
    kind: 'note',
    label: noteTitle({ ...note, content: note.excerpt }, t('untitled')),
    text: note.excerpt,
    matched: true,
    run: () => openNote(note.id),
  }));
}
