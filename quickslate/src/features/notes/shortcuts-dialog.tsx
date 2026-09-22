import { Shortcut } from '../../components/shortcut';
import { Dialog } from '../../components/dialog';
import { useI18n } from '../../i18n/context';
import type { MessageKey } from '../../i18n/messages';

const shortcuts: [MessageKey, string][] = [
  ['newNote', 'Ctrl N'],
  ['commandPalette', 'Ctrl K'],
  ['search', 'Ctrl Shift F'],
  ['scratchpad', 'Ctrl /'],
  ['pin', 'Ctrl Shift P'],
  ['archiveNote', 'Ctrl Shift A'],
  ['deleteNote', 'Ctrl Shift D'],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog title={t('shortcuts')} onClose={onClose}>
      <p>{t('shortcutHint')}</p>
      <dl className="shortcut-list">
        {shortcuts.map(([label, key]) => (
          <div key={label}>
            <dt>{t(label)}</dt>
            <dd>
              <Shortcut keys={key} />
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
