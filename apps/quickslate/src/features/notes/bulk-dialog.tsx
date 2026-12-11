import { useState } from 'react';
import { FolderIcon, TrayIcon } from '@phosphor-icons/react';
import { Dialog } from '../../components/dialog';
import { Select } from '../../components/select';
import { folderOptions } from './folder-options';
import { useI18n } from '../../i18n/context';
import type { Folder, NoteFields } from '../../shared/contracts';
import { limits } from '../../shared/contracts';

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
  const [folderId, setFolderId] = useState('');
  return (
    <Dialog title={t(kind === 'move' ? 'bulkMove' : 'bulkTag')} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get('value');
          onSubmit(
            kind === 'move'
              ? { folderId: folderId || null }
              : { tags: [typeof value === 'string' ? value : ''] },
          );
        }}
      >
        <label>
          {t(kind === 'move' ? 'moveTo' : 'tagName')}
          {kind === 'move' ? (
            <Select
              label={t('moveTo')}
              value={folderId}
              onChange={setFolderId}
              options={[
                { value: '', label: t('inbox'), icon: <TrayIcon /> },
                ...folderOptions(folders, (folder) => !folder.deletedAt).map(
                  ({ folder, depth }) => ({
                    value: folder.id,
                    label: folder.name,
                    depth,
                    icon: <FolderIcon />,
                  }),
                ),
              ]}
            />
          ) : (
            <input name="value" required maxLength={limits.tag} list="bulk-tags" />
          )}
        </label>
        <datalist id="bulk-tags">
          {tags.map((tag) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
        <div className="dialog-actions">
          <button type="button" data-dialog-close>
            {t('cancel')}
          </button>
          <button className="primary">{t('saveChanges')}</button>
        </div>
      </form>
    </Dialog>
  );
}
