import { Dialog } from '../../components/dialog';
import { useI18n } from '../../i18n/context';

export function DeleteForeverDialog({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog title={t('confirmDelete')} onClose={onCancel}>
      <p>{t('confirmDeleteBody')}</p>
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
