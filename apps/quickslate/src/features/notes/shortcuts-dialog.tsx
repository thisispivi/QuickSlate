import { Dialog } from '../../components/dialog';
import { useI18n } from '../../i18n/context';
import type { MessageKey } from '../../i18n/messages';
import type { ShortcutId } from './shortcuts';
import { shortcutKeys, shortcuts } from './shortcuts';

const operators: [string, MessageKey][] = [
  ['folder:', 'operatorFolder'],
  ['tag:', 'operatorTag'],
  ['before:2026-01-31', 'operatorBefore'],
  ['after:2026-01-31', 'operatorAfter'],
  ['is:pinned', 'operatorPinned'],
  ['is:archived', 'operatorArchived'],
  ['is:trash', 'operatorTrash'],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog title={t('shortcuts')} onClose={onClose}>
      <p>{t('shortcutHint')}</p>
      <dl className="shortcut-list">
        {(Object.keys(shortcuts) as ShortcutId[]).map((id) => (
          <div key={id}>
            <dt>{t(shortcuts[id].label)}</dt>
            <dd>
              <kbd>{shortcutKeys(id)}</kbd>
            </dd>
          </div>
        ))}
      </dl>
      <h3>{t('searchOperators')}</h3>
      <dl className="shortcut-list">
        {operators.map(([operator, label]) => (
          <div key={operator}>
            <dt>{t(label)}</dt>
            <dd>
              <code>{operator}</code>
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
