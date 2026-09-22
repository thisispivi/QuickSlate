import { Dialog } from '../../components/dialog';
import { useI18n } from '../../i18n/context';
import type { Folder, NoteFields } from '../../shared/contracts';

export function BulkDialog({
  kind,
  folders,
  tags,
  onClose,
  onSubmit,
}: {
  kind: 'move' | 'tag';
  folders: Folder[];
  tags: string[];
  onClose: () => void;
  onSubmit: (fields: Partial<NoteFields>) => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog title={t(kind === 'move' ? 'bulkMove' : 'bulkTag')} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get('value'));
          onSubmit(kind === 'move' ? { folderId: value || null } : { tags: [value] });
        }}
      >
        <label>
          {t(kind === 'move' ? 'moveTo' : 'tagName')}
          {kind === 'move' ? (
            <select name="value" aria-label={t('moveTo')}>
              <option value="">{t('inbox')}</option>
              {folders
                .filter((folder) => !folder.deletedAt)
                .map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
            </select>
          ) : (
            <input name="value" required maxLength={60} list="bulk-tags" />
          )}
        </label>
        <datalist id="bulk-tags">
          {tags.map((tag) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            {t('cancel')}
          </button>
          <button className="primary">{t('saveChanges')}</button>
        </div>
      </form>
    </Dialog>
  );
}
