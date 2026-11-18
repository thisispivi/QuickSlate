const apple = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** Renders a shortcut written with `Ctrl`, showing `⌘` instead on Apple platforms. */
export function Shortcut({ keys, className }: { keys: string; className?: string }) {
  return <kbd className={className}>{apple ? keys.replace('Ctrl', '⌘') : keys}</kbd>;
}
