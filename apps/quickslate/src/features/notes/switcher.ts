import type { ComponentType } from 'react';
import type { Folder } from '../../shared/contracts';
import type { ShortcutId } from '../workspace/shortcuts';

export type SwitcherKind = 'recent' | 'note' | 'folder' | 'tag' | 'view' | 'action';

export interface SwitcherItem {
  id: string;
  kind: SwitcherKind;
  label: string;
  detail?: string;
  text?: string;
  icon?: ComponentType<{ className?: string }>;
  shortcut?: ShortcutId;
  matched?: boolean;
  run: () => void;
}

export interface SwitcherGroup {
  kind: SwitcherKind;
  items: SwitcherItem[];
}

const order: SwitcherKind[] = ['recent', 'note', 'folder', 'tag', 'view', 'action'];
const prefixes: Record<string, SwitcherKind> = { '>': 'action', '#': 'tag', '/': 'folder' };

/**
 * Scores `text` against `query` as an in-order subsequence, case-insensitively. Consecutive
 * characters and characters at the start of a word score higher. Returns null when some
 * query character is missing; an empty query scores 0.
 */
export function score(query: string, text: string): number | null {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return 0;
  const haystack = text.toLocaleLowerCase();
  let total = 0;
  let from = 0;
  let previous = -2;
  for (const character of needle) {
    const index = haystack.indexOf(character, from);
    if (index < 0) return null;
    total += 1;
    if (index === previous + 1) total += 3;
    if (index === 0 || /[\s\-_/›.]/.test(haystack[index - 1] ?? '')) total += 5;
    previous = index;
    from = index + 1;
  }
  return total - haystack.length / 100;
}

export function folderPath(folder: Folder, folders: Folder[]): string {
  const names = [folder.name];
  const seen = new Set([folder.id]);
  let parent = folders.find((candidate) => candidate.id === folder.parentId);
  while (parent && !seen.has(parent.id)) {
    names.unshift(parent.name);
    seen.add(parent.id);
    parent = folders.find((candidate) => candidate.id === parent?.parentId);
  }
  return names.join(' › ');
}

/**
 * The part of `text` around the first case-insensitive occurrence of `query`, on one line,
 * with an ellipsis where it was cut. Null when `query` is empty or absent from `text`.
 */
export function snippet(query: string, text: string, radius = 40): string | null {
  const needle = query.trim().toLocaleLowerCase();
  const flat = text.replace(/\s+/g, ' ');
  const index = needle ? flat.toLocaleLowerCase().indexOf(needle) : -1;
  if (index < 0) return null;
  const start = Math.max(0, index - radius);
  const end = Math.min(flat.length, index + needle.length + radius);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`;
}

/**
 * Filters and orders switcher items for a query. A leading `>`, `#` or `/` limits results to
 * actions, tags or folders. Without a query only recent notes, views and actions are listed;
 * with one, recent notes give way to note, folder and tag results. Each group is sorted by score and
 * `limit` caps every group. Items marked `matched` were found by the server, for example in
 * the note body, and items whose `text` contains the query, stay listed after the items whose
 * label matches.
 */
export function rankItems(query: string, items: SwitcherItem[], limit = 8): SwitcherGroup[] {
  const only = prefixes[query.charAt(0)];
  const text = only ? query.slice(1).trim() : query.trim();
  return order
    .filter((kind) =>
      only
        ? kind === only
        : text
          ? kind !== 'recent'
          : kind === 'recent' || kind === 'view' || kind === 'action',
    )
    .map((kind) => ({
      kind,
      items: items
        .filter((item) => item.kind === kind)
        .map((item) => ({
          item,
          rank:
            score(text, `${item.label} ${item.detail ?? ''}`) ??
            (item.matched || (item.text !== undefined && snippet(text, item.text)) ? -1 : null),
        }))
        .filter((entry): entry is { item: SwitcherItem; rank: number } => entry.rank !== null)
        .sort((a, b) => b.rank - a.rank)
        .slice(0, limit)
        .map(({ item }) => item),
    }))
    .filter((group) => group.items.length > 0);
}
