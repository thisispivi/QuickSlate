import { useEffect, useState } from 'react';
import {
  ArrowElbowDownLeftIcon,
  ClockCounterClockwiseIcon,
  FileTextIcon,
  FolderIcon,
  HashIcon,
  LightningIcon,
  MagnifyingGlassIcon,
  SquaresFourIcon,
} from '@phosphor-icons/react';
import { Dialog } from '../../components/dialog';
import { ResultStatus } from '../../components/result-status';
import { useI18n } from '../../i18n/context';
import type { MessageKey } from '../../i18n/messages';
import { Shortcut } from './shortcut';
import { rankItems, snippet } from '../notes/switcher';
import type { SwitcherItem, SwitcherKind } from '../notes/switcher';

const groups: Record<SwitcherKind, { label: MessageKey; Icon: typeof FileTextIcon }> = {
  recent: { label: 'recentNotes', Icon: ClockCounterClockwiseIcon },
  note: { label: 'notesGroup', Icon: FileTextIcon },
  folder: { label: 'folders', Icon: FolderIcon },
  tag: { label: 'tags', Icon: HashIcon },
  view: { label: 'viewsGroup', Icon: SquaresFourIcon },
  action: { label: 'actionsGroup', Icon: LightningIcon },
};

export function CommandPalette({
  items,
  search,
  onClose,
}: {
  items: SwitcherItem[];
  search: (query: string) => Promise<SwitcherItem[]>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; items: SwitcherItem[] }>({
    query: '',
    items: [],
  });
  const [active, setActive] = useState(0);
  useEffect(() => {
    const text = query.trim();
    if (!text || /^[>#/]/.test(text)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      search(text)
        .then((results) => {
          if (!cancelled) setFound({ query, items: results });
        })
        .catch(() => undefined);
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, search]);
  const remote = found.query === query ? found.items : [];
  const matched = new Set(remote.map((item) => item.id));
  const local = new Set(items.map((item) => item.id));
  const results = rankItems(query, [
    ...items.map((item) => (matched.has(item.id) ? { ...item, matched: true } : item)),
    ...remote.filter((item) => !local.has(item.id)),
  ]);
  const text = query.trim();
  const flat = results.flatMap((group) => group.items);
  const current = flat[Math.min(active, flat.length - 1)];
  const run = (item: SwitcherItem) => {
    onClose();
    item.run();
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
          aria-autocomplete="list"
          aria-activedescendant={current ? `command-${current.id}` : undefined}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive(Math.min(active + 1, flat.length - 1));
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive(Math.max(Math.min(active, flat.length - 1) - 1, 0));
            }
            if (event.key === 'Enter' && current) {
              event.preventDefault();
              run(current);
            }
          }}
        />
      </div>
      <ResultStatus query={query} count={flat.length} />
      <div className="command-list" id="commands" role="listbox" aria-label={t('commandPalette')}>
        {results.map((group) => {
          const { label, Icon: GroupIcon } = groups[group.kind];
          return (
            <div key={group.kind} role="group" aria-labelledby={`palette-${group.kind}`}>
              <div className="palette-group" id={`palette-${group.kind}`}>
                {t(label)}
              </div>
              {group.items.map(({ icon: Icon = GroupIcon, ...item }) => {
                const excerpt = item.text && !/^[>#/]/.test(text) ? snippet(text, item.text) : null;
                return (
                  <button
                    id={`command-${item.id}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={item.id === current?.id}
                    className={item.id === current?.id ? 'active' : ''}
                    key={item.id}
                    onClick={() => run({ ...item, icon: Icon })}
                  >
                    <Icon className="palette-icon" aria-hidden />
                    <span className="palette-label">
                      <span className="palette-title">
                        {item.label}
                        {item.detail && <small>{item.detail}</small>}
                      </span>
                      {excerpt && <small className="palette-snippet">{excerpt}</small>}
                    </span>
                    {item.shortcut ? (
                      <Shortcut id={item.shortcut} />
                    ) : (
                      item.id === current?.id && <ArrowElbowDownLeftIcon />
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
        {!flat.length && <p>{t('noCommands')}</p>}
      </div>
    </Dialog>
  );
}
