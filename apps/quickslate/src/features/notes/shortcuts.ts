import type { MessageKey } from '../../i18n/messages';

export type ShortcutId = 'commands' | 'newNote' | 'search' | 'shortcuts';

interface Binding {
  label: MessageKey;
  keys: string;
  matches: (event: KeyboardEvent) => boolean;
  inTextFields: boolean;
}

const modifier = (event: KeyboardEvent) => event.ctrlKey || event.metaKey;
const plain = (event: KeyboardEvent) => !modifier(event) && !event.altKey;

/** Every global shortcut. The key listener, the command palette and every hint read this table. */
export const shortcuts: Record<ShortcutId, Binding> = {
  commands: {
    label: 'commandPalette',
    keys: 'Ctrl K',
    matches: (event) =>
      modifier(event) && !event.altKey && !event.shiftKey && event.code === 'KeyK',
    inTextFields: true,
  },
  newNote: {
    label: 'newNote',
    keys: 'Alt N',
    matches: (event) =>
      event.altKey && !modifier(event) && !event.shiftKey && event.code === 'KeyN',
    inTextFields: true,
  },
  search: {
    label: 'search',
    keys: '/',
    matches: (event) => plain(event) && event.key === '/',
    inTextFields: false,
  },
  shortcuts: {
    label: 'shortcuts',
    keys: '?',
    matches: (event) => plain(event) && event.key === '?',
    inTextFields: false,
  },
};

const apple = /Mac|iPhone|iPad/.test(navigator.userAgent);

export function shortcutKeys(id: ShortcutId) {
  const { keys } = shortcuts[id];
  return apple ? keys.replace('Ctrl ', '⌘').replace('Alt ', '⌥') : keys;
}

function inTextField(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || Boolean(target.closest('input, textarea, select')))
  );
}

/** The shortcut a key press triggers, if any, skipping single-key shortcuts while typing. */
export function shortcutFor(event: KeyboardEvent): ShortcutId | null {
  for (const [id, binding] of Object.entries(shortcuts) as [ShortcutId, Binding][])
    if (binding.matches(event) && (binding.inTextFields || !inTextField(event.target))) return id;
  return null;
}
