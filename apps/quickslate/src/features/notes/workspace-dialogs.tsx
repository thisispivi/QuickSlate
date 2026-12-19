import { z } from 'zod';
import type { Note } from '../../shared/contracts';
import { errorKey, useI18n } from '../../i18n/context';
import { api, okSchema } from '../sync/api';
import type { DraftStore } from '../sync/draft-store';
import type { Notify } from '../../components/toast';
import { Dialog } from '../../components/dialog';
import { DeleteForeverDialog } from './delete-forever-dialog';

/**
 * The confirmations that permanently delete (one note, or all of Trash) after flushing every
 * queued draft, and the dialog that turns text shared to the app into a new note.
 */
export function WorkspaceDialogs({
  store,
  notify,
  shared,
  onSharedClose,
  onSharedCreate,
  deleting,
  onDeleteCancel,
  onDeleted,
  clearingTrash,
  onClearCancel,
  onCleared,
}: {
  store: DraftStore;
  notify: Notify;
  shared: string | null;
  onSharedClose: () => void;
  onSharedCreate: (content: string) => void;
  deleting: Note | null;
  onDeleteCancel: () => void;
  onDeleted: () => void;
  clearingTrash: boolean;
  onClearCancel: () => void;
  onCleared: (ids: string[]) => void;
}) {
  const { t } = useI18n();
  const fail = (error: unknown) => notify(t(errorKey(error)), undefined, 'error');
  return (
    <>
      {shared !== null && (
        <Dialog title={t('sharedTitle')} onClose={onSharedClose}>
          <div className="revision-preview">
            <pre>{shared}</pre>
          </div>
          <div className="dialog-actions">
            <button data-dialog-close>{t('cancel')}</button>
            <button data-autofocus className="primary" onClick={() => onSharedCreate(shared)}>
              {t('sharedCreate')}
            </button>
          </div>
        </Dialog>
      )}
      {deleting && (
        <DeleteForeverDialog
          onCancel={onDeleteCancel}
          onConfirm={() => {
            void store
              .flushOrThrow()
              .then(async () => {
                const note = store.getSnapshot().notes.get(deleting.id);
                if (!note) return;
                await api(`/notes/${note.id}`, okSchema, {
                  method: 'DELETE',
                  body: JSON.stringify({ confirmation: 'DELETE', version: note.version }),
                });
                await store.remove(note.id);
                onDeleted();
              })
              .catch(fail);
          }}
        />
      )}
      {clearingTrash && (
        <DeleteForeverDialog
          title={t('clearTrashTitle')}
          body={t('clearTrashBody')}
          confirmLabel={t('clearTrash')}
          onCancel={onClearCancel}
          onConfirm={() => {
            void store
              .flushOrThrow()
              .then(async () => {
                const result = await api('/trash', z.object({ ids: z.array(z.string().uuid()) }), {
                  method: 'DELETE',
                  body: JSON.stringify({ confirmation: 'DELETE' }),
                });
                onClearCancel();
                for (const id of result.ids) await store.remove(id);
                onCleared(result.ids);
                notify(t('trashCleared'));
              })
              .catch(fail);
          }}
        />
      )}
    </>
  );
}
