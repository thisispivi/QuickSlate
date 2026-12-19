import { useState } from 'react';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react';
import { useI18n } from '../../i18n/context';
import type { MessageKey } from '../../i18n/messages';
import type { ShortcutId } from './shortcuts';
import {
  comboOf,
  conflictOf,
  displayKeys,
  fixedShortcuts,
  resolveBindings,
  shortcutIds,
  shortcutProblem,
  shortcuts,
} from './shortcuts';

export function ShortcutEditor({
  custom,
  onChange,
}: {
  custom: Record<string, string>;
  onChange: (custom: Record<string, string>) => void;
}) {
  const { t } = useI18n();
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const [error, setError] = useState<{ id: ShortcutId; message: string } | null>(null);
  const bindings = resolveBindings(custom);
  const without = (id: ShortcutId) =>
    Object.fromEntries(Object.entries(custom).filter(([key]) => key !== id));
  const record = (id: ShortcutId, event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      setRecording(null);
      setError(null);
      return;
    }
    const keys = comboOf(event.nativeEvent);
    if (!keys) return;
    const problem = shortcutProblem(keys);
    const conflict = problem ? null : conflictOf(id, keys, bindings);
    const messages: Record<'reserved' | 'invalid', MessageKey> = {
      reserved: 'shortcutReserved',
      invalid: 'shortcutInvalid',
    };
    if (problem || conflict) {
      setError({
        id,
        message: conflict
          ? t('shortcutConflict', {
              keys: displayKeys(keys),
              name: t(shortcuts[conflict].label),
            })
          : t(messages[problem ?? 'invalid'], { keys: displayKeys(keys) }),
      });
      return;
    }
    setRecording(null);
    setError(null);
    onChange(keys === shortcuts[id].keys ? without(id) : { ...without(id), [id]: keys });
  };
  return (
    <div className="shortcut-editor">
      <ul className="shortcut-list">
        {shortcutIds.map((id) => {
          const name = t(shortcuts[id].label);
          const changed = bindings[id] !== shortcuts[id].keys;
          return (
            <li key={id}>
              <span id={`shortcut-${id}`}>{name}</span>
              {fixedShortcuts.has(id) ? (
                <kbd>{displayKeys(bindings[id])}</kbd>
              ) : (
                <span className="shortcut-actions">
                  <button
                    type="button"
                    className="shortcut-key"
                    aria-label={t('changeShortcut', {
                      keys: recording === id ? t('pressShortcut') : displayKeys(bindings[id]),
                      name,
                    })}
                    aria-describedby={error?.id === id ? `shortcut-${id}-error` : undefined}
                    data-recording={recording === id || undefined}
                    onClick={() => {
                      setError(null);
                      setRecording(recording === id ? null : id);
                    }}
                    onBlur={() => {
                      if (recording === id) setRecording(null);
                    }}
                    onKeyDown={(event) => {
                      if (recording === id) record(id, event);
                    }}
                  >
                    {recording === id ? t('pressShortcut') : <kbd>{displayKeys(bindings[id])}</kbd>}
                  </button>
                  {changed && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={t('resetShortcut', { name })}
                      data-tooltip={t('resetShortcut', { name })}
                      onClick={() => onChange(without(id))}
                    >
                      <ArrowCounterClockwiseIcon aria-hidden />
                    </button>
                  )}
                </span>
              )}
              {error?.id === id && (
                <p className="shortcut-error" id={`shortcut-${id}-error`} role="alert">
                  {error.message}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="text-button"
        disabled={!Object.keys(custom).length}
        onClick={() => {
          setError(null);
          onChange({});
        }}
      >
        {t('resetShortcuts')}
      </button>
    </div>
  );
}
