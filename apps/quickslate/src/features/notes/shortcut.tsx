import type { ShortcutId } from './shortcuts';
import { shortcutKeys } from './shortcuts';

export function Shortcut({ id, className = '' }: { id: ShortcutId; className?: string }) {
  return <kbd className={`shortcut-hint ${className}`.trim()}>{shortcutKeys(id)}</kbd>;
}
