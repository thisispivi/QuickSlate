import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { NoteFields } from '../../shared/contracts';
import { errorKey, useI18n } from '../../i18n/context';
import type { DraftStore } from '../sync/draft-store';
import type { NoteAction } from '../editor/note-panel';
import type { Notify } from '../../components/toast';

/**
 * Single-note actions (Trash, archive, pin, duplicate, copy, delete forever) and bulk changes
 * to the selected notes, each with Undo where the change can be reversed.
 */
export function useNoteActions({
  store,
  notify,
  openNote,
  selectedId,
  selected,
  setSelected,
}: {
  store: DraftStore;
  notify: Notify;
  openNote: (id: string) => Promise<void>;
  selectedId: string | null;
  selected: Set<string>;
  setSelected: Dispatch<SetStateAction<Set<string>>>;
}) {
  const { t } = useI18n();
  const [deleting, setDeleting] = useState(false);
  const [bulkDialog, setBulkDialog] = useState<'move' | 'tag' | null>(null);
  const fail = (error: unknown) => notify(t(errorKey(error)), undefined, 'error');

  async function trash(id: string) {
    const note = await store.open(id);
    store.edit(note, { deletedAt: new Date().toISOString() });
    notify(t('movedToTrash'), () => {
      const current = store.getSnapshot().notes.get(note.id);
      if (current) store.edit(current, { deletedAt: null });
    });
  }
  async function perform(action: NoteAction, id = selectedId) {
    const note = id
      ? (store.getSnapshot().notes.get(id) ?? (await store.open(id).catch(() => null)))
      : null;
    if (!note) return;
    const now = new Date().toISOString();
    const handlers: Record<NoteAction, () => Promise<void> | void> = {
      deleteNote: () => trash(note.id),
      restore: () => {
        store.edit(note, { deletedAt: null });
        notify(t('restored'));
      },
      archiveNote: () => {
        store.edit(note, { archivedAt: now });
        notify(t('noteArchived'), () => {
          const current = store.getSnapshot().notes.get(note.id);
          if (current) store.edit(current, { archivedAt: null });
        });
      },
      unarchive: () => {
        store.edit(note, { archivedAt: null });
      },
      pin: () => {
        store.edit(note, { pinnedAt: note.pinnedAt ? null : now });
      },
      duplicate: async () => {
        const copy = store.create();
        store.edit(copy, {
          title: note.title,
          content: note.content,
          folderId: note.folderId,
          tags: note.tags,
        });
        await openNote(copy.id);
        notify(t('duplicated'));
      },
      copyMarkdown: async () => {
        await navigator.clipboard.writeText(note.content);
        notify(t('copied'));
      },
      copyLink: async () => {
        await navigator.clipboard.writeText(`${window.location.origin}/?note=${note.id}`);
        notify(t('copied'));
      },
      deleteForever: () => setDeleting(true),
    };
    try {
      await handlers[action]();
    } catch (error) {
      fail(error);
    }
  }
  async function bulk(fields: Partial<NoteFields>) {
    const previous: { id: string; fields: Partial<NoteFields> }[] = [];
    const opened = [];
    for (const id of selected) opened.push(await store.open(id));
    const notes = store.getSnapshot().notes;
    for (const original of opened) {
      const { id } = original;
      const note = notes.get(id) ?? original;
      const changes = fields.tags ? { tags: [...new Set([...note.tags, ...fields.tags])] } : fields;
      const before: Partial<NoteFields> = {};
      for (const key of Object.keys(changes) as (keyof NoteFields)[])
        Object.assign(before, { [key]: note[key] });
      previous.push({ id, fields: before });
      store.edit(note, changes);
    }
    setSelected(new Set());
    setBulkDialog(null);
    const message = fields.deletedAt
      ? 'bulkTrashed_other'
      : fields.archivedAt
        ? 'bulkArchived_other'
        : fields.tags
          ? 'bulkTagged_other'
          : 'bulkMoved_other';
    notify(t(message, { count: previous.length }), () => {
      for (const { id, fields: before } of previous) {
        const current = store.getSnapshot().notes.get(id);
        if (current) store.edit(current, before);
      }
    });
  }
  const onBulk = (action: 'move' | 'tag' | 'archive' | 'trash') => {
    if (action === 'move' || action === 'tag') setBulkDialog(action);
    else
      void bulk(
        action === 'archive'
          ? { archivedAt: new Date().toISOString() }
          : { deletedAt: new Date().toISOString() },
      ).catch(fail);
  };
  const organise = (kind: 'move' | 'tag', id: string) => {
    setSelected(new Set([id]));
    setBulkDialog(kind);
  };
  const change = (id: string, fields: Partial<NoteFields>) => {
    void store
      .open(id)
      .then((note) => store.edit(note, fields))
      .catch(fail);
  };
  const toggle = (id: string) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return {
    toggle,
    rename: (id: string, title: string) => change(id, { title }),
    moveTo: (id: string, folderId: string | null) => change(id, { folderId }),
    trash: (id: string) => void trash(id).catch(fail),
    perform,
    bulk: (fields: Partial<NoteFields>) => void bulk(fields).catch(fail),
    onBulk,
    organise,
    deleting,
    setDeleting,
    bulkDialog,
    setBulkDialog,
  };
}
