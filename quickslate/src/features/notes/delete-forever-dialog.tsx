import { Dialog } from '../../components/dialog';
import { useI18n } from '../../i18n/context';

export function DeleteForeverDialog({
  title,
  body,
  onCancel,
  onConfirm,
}: {
  title?: string;
  body?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog title={title ?? t('confirmDelete')} onClose={onCancel}>
      <p>{body ?? t('confirmDeleteBody')}</p>
      <div className="dialog-actions">
        <button autoFocus onClick={onCancel}>
          {t('cancel')}
        </button>
        <button className="danger-button" onClick={onConfirm}>
          {t('deleteForever')}
        </button>
      </div>
    </Dialog>
  );
}
