import { useState } from 'react';
import { CheckIcon, TrashIcon } from '@phosphor-icons/react';
import { ApiError } from '../sync/api';
import { Dialog } from '../../components/dialog';
import { limits, tagColourSchema } from '../../shared/contracts';
import type { TagColour } from '../../shared/contracts';
import { useI18n } from '../../i18n/context';

export function TagDialog({
  name,
  count,
  colour,
  canDelete,
  onRename,
  onColour,
  onDelete,
  onClose,
}: {
  name: string;
  count: number;
  colour: TagColour | null;
  canDelete: boolean;
  onRename: (name: string, replacement: string) => Promise<void>;
  onColour: (name: string, colour: TagColour | null) => Promise<void>;
  onDelete: (name: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(name);
  const [chosen, setChosen] = useState(colour);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const next = value.trim().replace(/^#+/, '').trim();
    if (!next || /\s/.test(next)) {
      setError(t(next ? 'tagNameSpaces' : 'tagNameRequired'));
      return;
    }
    setBusy(true);
    try {
      if (next !== name) await onRename(name, next);
      if (chosen !== colour) await onColour(next, chosen);
      onClose();
    } catch (cause) {
      if (cause instanceof ApiError && cause.tag) setError(t('tagTooLong', { name: cause.tag }));
      setBusy(false);
    }
  };
  return (
    <Dialog title={t('editTag')} onClose={onClose} size="sm">
      <form
        className="tag-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="tag-dialog-count">{t('notes_other', { count })}</p>
        <label>
          {t('tagName')}
          <input
            data-autofocus
            value={value}
            maxLength={limits.tag}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'tag-dialog-error tag-dialog-hint' : 'tag-dialog-hint'}
            onChange={(event) => {
              setValue(event.target.value);
              setError('');
            }}
          />
          <small id="tag-dialog-hint">{t('tagRenameHint')}</small>
        </label>
        {error && (
          <p className="error" id="tag-dialog-error" role="alert">
            {error}
          </p>
        )}
        <fieldset className="colour-picker">
          <legend>{t('colour')}</legend>
          {[null, ...tagColourSchema.options].map((option) => {
            const label = t(option ? `colour_${option}` : 'colourNone');
            return (
              <label key={option ?? 'none'} className="colour-swatch" data-tooltip={label}>
                <input
                  type="radio"
                  name="tag-colour"
                  className="visually-hidden"
                  checked={chosen === option}
                  onChange={() => setChosen(option)}
                />
                <span className={`swatch tag-colour-${option ?? 'none'}`} aria-hidden>
                  {chosen === option && <CheckIcon weight="bold" />}
                </span>
                <span className="visually-hidden">{label}</span>
              </label>
            );
          })}
        </fieldset>
        <div className="dialog-actions">
          {canDelete && (
            <button
              type="button"
              className="danger dialog-action-start"
              onClick={() => {
                onDelete(name);
                onClose();
              }}
            >
              <TrashIcon aria-hidden />
              {t('deleteTag')}
            </button>
          )}
          <button type="button" data-dialog-close>
            {t('cancel')}
          </button>
          <button className="primary" disabled={busy} aria-busy={busy}>
            {busy && <span className="spinner" aria-hidden />}
            {t('save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
