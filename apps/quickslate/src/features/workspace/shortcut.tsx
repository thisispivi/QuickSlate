import type { ShortcutId } from './shortcuts';
import { useShortcutKeys } from './shortcuts';

export function Shortcut({ id, className = '' }: { id: ShortcutId; className?: string }) {
  const keys = useShortcutKeys();
  return <kbd className={`shortcut-hint ${className}`.trim()}>{keys(id)}</kbd>;
}
