import { Dialog } from '../../components/dialog';
import { useI18n } from '../../i18n/context';

export function DeleteForeverDialog({
  title,
  body,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  title?: string;
  body?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog title={title ?? t('confirmDelete')} onClose={onCancel}>
      <p>{body ?? t('confirmDeleteBody')}</p>
      <div className="dialog-actions">
        <button data-autofocus onClick={onCancel}>
          {t('cancel')}
        </button>
        <button className="danger-button" onClick={onConfirm}>
          {confirmLabel ?? t('deleteForever')}
        </button>
      </div>
    </Dialog>
  );
}
