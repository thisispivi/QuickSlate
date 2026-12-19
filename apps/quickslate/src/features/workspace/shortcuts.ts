import { createContext, useContext } from 'react';
import type { MessageKey } from '../../i18n/messages';

export type ShortcutId =
  | 'commands'
  | 'search'
  | 'newNote'
  | 'closeTab'
  | 'nextTab'
  | 'previousTab'
  | 'jumpTab'
  | 'toggleEditor'
  | 'pinNote'
  | 'compact'
  | 'settings'
  | 'shortcuts';

export type Bindings = Record<ShortcutId, string>;

/** Every global shortcut with its default keys. The key listener, the command palette and every hint read this table. */
export const shortcuts: Record<ShortcutId, { label: MessageKey; keys: string }> = {
  commands: { label: 'commandPalette', keys: 'Ctrl K' },
  search: { label: 'search', keys: '/' },
  newNote: { label: 'newNote', keys: 'Alt N' },
  closeTab: { label: 'closeTabShortcut', keys: 'Alt W' },
  nextTab: { label: 'nextTab', keys: 'Alt PageDown' },
  previousTab: { label: 'previousTab', keys: 'Alt PageUp' },
  jumpTab: { label: 'jumpTab', keys: 'Alt 1…9' },
  toggleEditor: { label: 'toggleEditor', keys: 'Alt M' },
  pinNote: { label: 'pinShortcut', keys: 'Alt P' },
  compact: { label: 'compactShortcut', keys: 'Ctrl \\' },
  settings: { label: 'settings', keys: 'Ctrl ,' },
  shortcuts: { label: 'shortcuts', keys: '?' },
};

export const shortcutIds = Object.keys(shortcuts) as ShortcutId[];

/** Shortcuts whose keys cannot be changed. */
export const fixedShortcuts: ReadonlySet<ShortcutId> = new Set(['jumpTab']);

const reserved = new Set([
  'Ctrl N',
  'Ctrl T',
  'Ctrl W',
  'Ctrl Q',
  'Ctrl Tab',
  'Ctrl Shift N',
  'Ctrl Shift T',
  'Ctrl Shift W',
  'Ctrl Shift Tab',
  'Ctrl Shift P',
  'Ctrl Shift A',
  'Ctrl Shift D',
  'Alt F4',
]);

/** The default keys with the user's valid overrides on top. Unknown ids and fixed shortcuts are ignored. */
export function resolveBindings(custom: Record<string, string>): Bindings {
  const bindings = Object.fromEntries(
    shortcutIds.map((id) => [id, shortcuts[id].keys]),
  ) as Bindings;
  for (const id of shortcutIds) {
    const keys = custom[id];
    if (keys && !fixedShortcuts.has(id) && !shortcutProblem(keys)) bindings[id] = keys;
  }
  return bindings;
}

/**
 * The keys of a key press as stored in a binding, for example `Ctrl Shift K`, `Alt PageDown`
 * or `?`. Ctrl and Cmd both read as Ctrl. Letters and digits use the physical key, so they work
 * on any layout; Shift is left out when it only picks a printable character. Null for a lone
 * modifier.
 */
export function comboOf(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): string | null {
  if (
    ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified'].includes(
      event.key,
    )
  )
    return null;
  const physical = /^(Key[A-Z]|Digit[0-9])$/.test(event.code);
  const key = physical
    ? event.code.slice(event.code.startsWith('Key') ? 3 : 5)
    : event.key === ' '
      ? 'Space'
      : event.key.length === 1
        ? event.key.toLocaleUpperCase()
        : event.key;
  const printable = !physical && event.key.length === 1 && event.key !== ' ';
  return [
    (event.ctrlKey || event.metaKey) && 'Ctrl',
    event.altKey && 'Alt',
    event.shiftKey && !printable && 'Shift',
    key,
  ]
    .filter(Boolean)
    .join(' ');
}

const modified = (keys: string) => /^(Ctrl|Alt) /.test(keys);

/** Why `keys` cannot be a shortcut, or null when it can. */
export function shortcutProblem(keys: string): 'reserved' | 'invalid' | null {
  if (reserved.has(keys)) return 'reserved';
  const key = keys.split(' ').at(-1) ?? '';
  if (modified(keys) || key.length === 1 || /^F([1-9]|1[0-9])$/.test(key)) return null;
  return 'invalid';
}

/** The other shortcut already using `keys`, if any. */
export function conflictOf(id: ShortcutId, keys: string, bindings: Bindings): ShortcutId | null {
  if (id !== 'jumpTab' && /^Alt [1-9]$/.test(keys)) return 'jumpTab';
  return shortcutIds.find((other) => other !== id && bindings[other] === keys) ?? null;
}

const apple = /Mac|iPhone|iPad/.test(navigator.userAgent);

export function displayKeys(keys: string) {
  return apple ? keys.replace(/^Ctrl /, '⌘').replace(/(^|⌘)Alt /, '$1⌥') : keys;
}

function inTextField(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || Boolean(target.closest('input, textarea, select')))
  );
}

/** The shortcut a key press triggers, if any. Keys without Ctrl or Alt are skipped while typing. */
export function shortcutFor(event: KeyboardEvent, bindings: Bindings): ShortcutId | null {
  const keys = comboOf(event);
  if (!keys || (!modified(keys) && inTextField(event.target))) return null;
  if (/^Alt [1-9]$/.test(keys)) return 'jumpTab';
  return shortcutIds.find((id) => id !== 'jumpTab' && bindings[id] === keys) ?? null;
}

export const ShortcutContext = createContext<Bindings>(resolveBindings({}));

/** The displayed keys of a shortcut, following the user's bindings. */
export function useShortcutKeys() {
  const bindings = useContext(ShortcutContext);
  return (id: ShortcutId) => displayKeys(bindings[id]);
}
