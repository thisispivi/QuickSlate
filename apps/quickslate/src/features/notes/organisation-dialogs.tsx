import { useState } from 'react';
import { FolderIcon, FoldersIcon } from '@phosphor-icons/react';
import { Dialog } from '../../components/dialog';
import { Select } from '../../components/select';
import { folderOptions } from './folder-options';
import type { Folder } from '../../shared/contracts';
import { useI18n, errorKey } from '../../i18n/context';

export function MoveFolderDialog({
  folder,
  folders,
  onClose,
  onMove,
}: {
  folder: Folder;
  folders: Folder[];
  onClose: () => void;
  onMove: (folder: Folder) => Promise<void>;
}) {
  const { t } = useI18n();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [parentId, setParentId] = useState(folder.parentId ?? '');
  const excluded = new Set([folder.id]);
  for (let i = 0; i < folders.length; i++)
    for (const child of folders)
      if (child.parentId && excluded.has(child.parentId)) excluded.add(child.id);
  return (
    <Dialog title={`${t('moveFolder')} ${folder.name}`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          onMove({ ...folder, parentId: parentId || null })
            .then(onClose)
            .catch((caught: unknown) => setError(t(errorKey(caught))))
            .finally(() => setBusy(false));
        }}
      >
        <label>
          {t('parentFolder')}
          <Select
            label={t('parentFolder')}
            value={parentId}
            onChange={setParentId}
            options={[
              { value: '', label: t('topLevel'), icon: <FoldersIcon /> },
              ...folderOptions(folders, (item) => !item.deletedAt && !excluded.has(item.id)).map(
                ({ folder: option, depth }) => ({
                  value: option.id,
                  label: option.name,
                  depth,
                  icon: <FolderIcon />,
                }),
              ),
            ]}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" data-dialog-close>
            {t('cancel')}
          </button>
          <button className="primary" disabled={busy} data-autofocus>
            {t('saveChanges')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
