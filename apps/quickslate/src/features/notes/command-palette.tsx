import { Shortcut } from './shortcut';
import type { ShortcutId } from './shortcuts';
import { useState } from 'react';
import { MagnifyingGlassIcon, ArrowElbowDownLeftIcon } from '@phosphor-icons/react';
import { Dialog } from '../../components/dialog';
import { useI18n } from '../../i18n/context';

export interface Command {
  id: string;
  label: string;
  shortcut?: ShortcutId;
  run: () => void;
}
function fuzzyMatch(query: string, text: string) {
  let index = 0;
  const haystack = text.toLocaleLowerCase();
  for (const character of query.toLocaleLowerCase()) {
    index = haystack.indexOf(character, index);
    if (index < 0) return false;
    index++;
  }
  return true;
}
export function CommandPalette({
  commands,
  onClose,
}: {
  commands: Command[];
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const matches = commands.filter((command) => fuzzyMatch(query, command.label));
  const run = (command: Command) => {
    onClose();
    command.run();
  };
  return (
    <Dialog title={t('commandPalette')} onClose={onClose}>
      <div className="palette-search">
        <MagnifyingGlassIcon />
        <input
          data-autofocus
          value={query}
          aria-label={t('commandPlaceholder')}
          placeholder={t('commandPlaceholder')}
          role="combobox"
          aria-expanded="true"
          aria-controls="commands"
          aria-activedescendant={matches[active] ? `command-${matches[active].id}` : undefined}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive(Math.min(active + 1, matches.length - 1));
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive(Math.max(active - 1, 0));
            }
            if (event.key === 'Enter' && matches[active]) {
              event.preventDefault();
              run(matches[active]);
            }
          }}
        />
      </div>
      <div className="command-list" id="commands" role="listbox">
        {matches.map((command, index) => (
          <button
            id={`command-${command.id}`}
            role="option"
            aria-selected={index === active}
            className={index === active ? 'active' : ''}
            key={command.id}
            onClick={() => run(command)}
          >
            <span>{command.label}</span>
            {command.shortcut ? <Shortcut id={command.shortcut} /> : <ArrowElbowDownLeftIcon />}
          </button>
        ))}
        {!matches.length && <p>{t('noCommands')}</p>}
      </div>
    </Dialog>
  );
}
