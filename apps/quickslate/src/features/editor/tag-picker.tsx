import { useId, useRef, useState } from 'react';
import { HashIcon, XIcon } from '@phosphor-icons/react';
import { useI18n } from '../../i18n/context';
import { rankTags, TagMenu } from './tag-menu';
import type { TagOption } from './tag-menu';
import { limits } from '../../shared/contracts';

function clean(value: string) {
  return value.trim().replace(/^#+/, '').trim().slice(0, limits.tag);
}

export function TagPicker({
  tags,
  counts,
  colours,
  disabled,
  onChange,
}: {
  tags: string[];
  counts: Record<string, number>;
  colours: Record<string, string>;
  disabled: boolean;
  onChange: (tags: string[]) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = clean(value);
  const matches = rankTags(typed, counts, tags);
  const options: TagOption[] = [
    ...matches,
    ...(typed &&
    !matches.some((option) => option.name.toLowerCase() === typed.toLowerCase()) &&
    !tags.some((tag) => tag.toLowerCase() === typed.toLowerCase())
      ? [{ name: typed, count: 0, create: true }]
      : []),
  ];
  const showing = open && options.length > 0;
  const point = showing ? input.current?.getBoundingClientRect() : undefined;
  const add = (names: string[]) => {
    const next = [...tags];
    for (const name of names.map(clean).filter(Boolean)) {
      const known = Object.keys(counts).find((tag) => tag.toLowerCase() === name.toLowerCase());
      if (!next.some((tag) => tag.toLowerCase() === name.toLowerCase())) next.push(known ?? name);
    }
    if (next.length !== tags.length) onChange(next.slice(0, limits.tags));
    setValue('');
    setActive(-1);
  };
  const commit = () => {
    const option = options[active];
    if (option) add([option.name]);
    else if (typed) add([typed]);
  };
  return (
    <div className="note-tags">
      {tags.map((tag) => (
        <span className="tag-chip" key={tag}>
          <HashIcon className={colours[tag] ? `tag-colour-${colours[tag]}` : undefined} />
          {tag}
          <button
            aria-label={t('removeTag', { name: tag })}
            disabled={disabled}
            onClick={() => onChange(tags.filter((item) => item !== tag))}
          >
            <XIcon />
          </button>
        </span>
      ))}
      <input
        ref={input}
        className="tag-input"
        role="combobox"
        aria-label={t('addTag')}
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={id}
        aria-activedescendant={showing && active >= 0 ? `${id}-${active}` : undefined}
        placeholder={`+ ${t('addTag')}`}
        value={value}
        disabled={disabled}
        maxLength={300}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
        onChange={(event) => {
          setValue(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onPaste={(event) => {
          const text = event.clipboardData.getData('text');
          if (!text.includes(',')) return;
          event.preventDefault();
          add(`${value}${text}`.split(','));
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
            if (!options.length) return;
            const step = event.key === 'ArrowDown' ? 1 : -1;
            const size = options.length + 1;
            setActive((current) => ((current + 1 + step + size) % size) - 1);
            return;
          }
          if (event.key === 'Escape' && showing) {
            event.preventDefault();
            setOpen(false);
            setActive(-1);
            return;
          }
          if (event.key === 'Enter' || event.key === ',' || (event.key === 'Tab' && typed)) {
            if (!typed && active < 0) return;
            event.preventDefault();
            commit();
            return;
          }
          if (event.key === 'Backspace' && !value && tags.length) {
            event.preventDefault();
            onChange(tags.slice(0, -1));
          }
        }}
      />
      {showing && point && (
        <TagMenu
          id={id}
          options={options}
          active={active}
          x={point.left}
          y={point.bottom + 6}
          onActive={setActive}
          onPick={(option) => add([option.name])}
        />
      )}
    </div>
  );
}
