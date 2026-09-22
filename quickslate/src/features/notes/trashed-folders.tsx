import { FolderIcon } from '@phosphor-icons/react';
import { useI18n } from '../../i18n/context';
import type { Folder } from '../../shared/contracts';

export function TrashedFolders({
  folders,
  onRestore,
}: {
  folders: Folder[];
  onRestore: (id: string) => void;
}) {
  const { t } = useI18n();
  const deletedIds = new Set(folders.filter((folder) => folder.deletedAt).map(({ id }) => id));
  const roots = folders.filter(
    (folder) => deletedIds.has(folder.id) && !(folder.parentId && deletedIds.has(folder.parentId)),
  );
  if (!roots.length) return null;
  return (
    <div className="trashed-folders">
      {roots.map((folder) => (
        <div key={folder.id}>
          <FolderIcon />
          <span>{folder.name}</span>
          <button onClick={() => onRestore(folder.id)}>{t('restore')}</button>
        </div>
      ))}
    </div>
  );
}
