import { useState } from 'react';
import { ExportIcon, FolderIcon, FoldersIcon, TrashIcon, WarningIcon } from '@phosphor-icons/react';
import { Dialog } from '../../components/dialog';
import { Select } from '../../components/select';
import { folderOptions } from './folder-options';
import { folderSchema } from '../../shared/contracts';
import type { Folder } from '../../shared/contracts';
import { useI18n, errorKey } from '../../i18n/context';
import { api, okSchema } from '../sync/api';

export function FolderDialog({
  folder,
  folders,
  onClose,
  onChanged,
}: {
  folder: Folder | null;
  folders: Folder[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [parentId, setParentId] = useState(folder?.parentId ?? '');
  const excluded = new Set(folder ? [folder.id] : []);
  for (let i = 0; i < folders.length; i++)
    for (const child of folders)
      if (child.parentId && excluded.has(child.parentId)) excluded.add(child.id);
  const save = (input: Folder) => {
    setBusy(true);
    void api(`/folders/${input.id}`, folderSchema, { method: 'PUT', body: JSON.stringify(input) })
      .then(() => {
        onChanged();
        onClose();
      })
      .catch((error: unknown) => setError(t(errorKey(error))))
      .finally(() => setBusy(false));
  };
  return (
    <Dialog title={t(folder ? 'folderActions' : 'newFolder')} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const name = new FormData(event.currentTarget).get('name');
          save({
            id: folder?.id ?? crypto.randomUUID(),
            name: typeof name === 'string' ? name : '',
            parentId: parentId || null,
            position: folder?.position ?? folders.length,
            deletedAt: folder?.deletedAt ?? null,
          });
        }}
      >
        <label>
          {t('folderName')}
          <input
            name="name"
            defaultValue={folder?.name ?? ''}
            required
            maxLength={100}
            data-autofocus
          />
        </label>
        <label>
          {t('parentFolder')}
          <Select
            label={t('parentFolder')}
            value={parentId}
            onChange={setParentId}
            options={[
              { value: '', label: t('topLevel'), icon: <FoldersIcon /> },
              ...folderOptions(folders, (item) => !item.deletedAt && !excluded.has(item.id)).map(
                ({ folder, depth }) => ({
                  value: folder.id,
                  label: folder.name,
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
          <button className="primary" disabled={busy}>
            {t(folder ? 'saveChanges' : 'create')}
          </button>
        </div>
      </form>
      {folder && (
        <div className="dialog-danger">
          {confirm ? (
            <>
              <p>{t('folderTrashHint')}</p>
              <button
                className="danger-button"
                onClick={() => save({ ...folder, deletedAt: new Date().toISOString() })}
                disabled={busy}
              >
                <TrashIcon aria-hidden />
                {t('confirm')}
              </button>
            </>
          ) : (
            <button className="text-button danger" onClick={() => setConfirm(true)}>
              <TrashIcon aria-hidden />
              {t('deleteFolder')}
            </button>
          )}
          <a className="text-button" href={`/api/export?folder=${folder.id}`} download>
            <ExportIcon aria-hidden />
            {t('folderExport')}
          </a>
        </div>
      )}
    </Dialog>
  );
}

export function TagDialog({
  tag,
  onClose,
  onChanged,
}: {
  tag: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const submit = (name: string | null) => {
    void api('/tags', okSchema, {
      method: tag ? 'PATCH' : 'POST',
      body: JSON.stringify(tag ? { name: tag, replacement: name } : { name }),
    })
      .then(() => {
        onChanged();
        onClose();
      })
      .catch((error: unknown) => setError(t(errorKey(error))));
  };
  return (
    <Dialog title={t(tag ? 'manageTags' : 'newTag')} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const name = new FormData(event.currentTarget).get('name');
          submit(typeof name === 'string' ? name : '');
        }}
      >
        <label>
          {t('tagName')}
          <input name="name" defaultValue={tag ?? ''} required maxLength={60} data-autofocus />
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
          <button className="primary">{t(tag ? 'saveChanges' : 'create')}</button>
        </div>
      </form>
      {tag && (
        <div className="dialog-danger">
          {confirm ? (
            <>
              <p>{t('tagDeleteHint')}</p>
              <button className="danger-button" onClick={() => submit(null)}>
                <WarningIcon aria-hidden />
                {t('confirm')}
              </button>
            </>
          ) : (
            <button className="text-button danger" onClick={() => setConfirm(true)}>
              <TrashIcon aria-hidden />
              {t('deleteTag')}
            </button>
          )}
        </div>
      )}
    </Dialog>
  );
}
