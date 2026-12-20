import type { Notify } from '../../components/toast';
import { useState } from 'react';
import { FileDocIcon, FileHtmlIcon, FileMdIcon, FilePdfIcon } from '@phosphor-icons/react';
import { Dialog } from '../../components/dialog';
import { useI18n } from '../../i18n/context';
import type { Note } from '../../shared/contracts';
import type { ExportFormat } from './export';

const formats = [
  ['markdown', FileMdIcon],
  ['html', FileHtmlIcon],
  ['pdf', FilePdfIcon],
  ['docx', FileDocIcon],
] as const;

export function ExportDialog({
  note,
  onClose,
  notify,
}: {
  note: Note;
  onClose: () => void;
  notify: Notify;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  return (
    <Dialog title={t('exportTitle')} onClose={onClose}>
      <div className="export-options">
        {formats.map(([format, Icon]) => (
          <button
            key={format}
            className="export-option"
            disabled={busy !== null}
            aria-busy={busy === format}
            onClick={() => {
              setBusy(format);
              void import('./export')
                .then(({ exportNote }) =>
                  exportNote(note, format, { untitled: t('untitled'), diagram: t('diagram') }),
                )
                .then(onClose, () => {
                  setBusy(null);
                  notify(t('exportFailed'), undefined, 'error');
                });
            }}
          >
            <Icon />
            <span>
              <strong>{t(`export_${format}`)}</strong>
              <small>{t(busy === format ? 'exportPreparing' : `export_${format}Hint`)}</small>
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
