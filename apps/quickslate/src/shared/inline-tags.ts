import { limits } from './contracts.js';
const fence = /^ {0,3}(`{3,}|~{3,})/;
const heading = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const tag = /(^|[^\p{L}\p{N}_&/\\#])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;
const ignored =
  /`[^`\n]*`|!?\[[^\][\n]*\]\([^)\n[]*\)|<[a-z][\w+.-]*:[^<>\s]*>|(?<![\w+.-])[a-z][\w+.-]*:\/\/\S+/giu;

function clean(name: string) {
  let end = name.length;
  while (end && (name[end - 1] === '/' || name[end - 1] === '-')) end--;
  const trimmed = name.slice(0, Math.min(end, limits.tag));
  return /\p{L}/u.test(trimmed) ? trimmed : '';
}

/**
 * The `#tags` written in Markdown, in order and without duplicates (ignoring case). A tag starts
 * with `#` after a space or punctuation, may nest with `/` (`#work/meetings`), and needs a letter,
 * so `#123` is not one. Fenced code, inline code, links, URLs and heading lines are skipped.
 */
export function inlineTags(markdown: string, maximum = Infinity): string[] {
  if (!markdown.includes('#')) return [];
  const found = new Map<string, string>();
  let open: string | null = null;
  for (const line of markdown.split('\n')) {
    const marker = fence.exec(line)?.[1];
    if (open) {
      if (marker && marker[0] === open[0] && marker.length >= open.length) open = null;
      continue;
    }
    if (marker) {
      open = marker;
      continue;
    }
    if (heading.test(line)) continue;
    for (const match of line.replace(ignored, ' ').matchAll(tag)) {
      const name = clean(match[2] ?? '');
      if (!name) continue;
      const key = name.toLowerCase();
      if (!found.has(key)) found.set(key, name);
      if (found.size >= maximum) return [...found.values()];
    }
  }
  return [...found.values()];
}

/**
 * The note's tags after its content changed from `before` to `after`: inline tags that were
 * removed from the text leave, new ones join (reusing an existing tag's spelling), and tags
 * added another way stay. Returns `tags` itself when nothing changes.
 */
export function syncInlineTags(before: string, after: string, tags: string[]): string[] {
  const previous = new Set(tags.length ? inlineTags(before).map((name) => name.toLowerCase()) : []);
  const current = inlineTags(after, tags.length ? Infinity : limits.tags);
  const kept = new Set(current.map((name) => name.toLowerCase()));
  const next = tags.filter(
    (name) => !previous.has(name.toLowerCase()) || kept.has(name.toLowerCase()),
  );
  const selected = new Set(next.map((name) => name.toLowerCase()));
  for (const name of current) {
    if (next.length >= limits.tags) break;
    if (!selected.has(name.toLowerCase())) next.push(name);
  }
  const result = next.slice(0, limits.tags);
  return result.length === tags.length && result.every((name, index) => name === tags[index])
    ? tags
    : result;
}

const under = (name: string, parent: string) =>
  name.toLowerCase() === parent.toLowerCase() ||
  name.toLowerCase().startsWith(`${parent.toLowerCase()}/`);

/**
 * Renames tag `from` to `to` in a note's tags and in its `#tag` text, nested tags included
 * (`#work/x` becomes `#job/x`). With `to` null the tag is deleted: it leaves the tags and its
 * `#` is dropped from the text so the word stays, while nested tags are kept. Skips the same
 * code, links and headings as `inlineTags`.
 */
export function renameTag(
  note: { tags: string[]; content: string },
  from: string,
  to: string | null,
): { tags: string[]; content: string } {
  const matches = (name: string) =>
    to === null ? name.toLowerCase() === from.toLowerCase() : under(name, from);
  const rename = (name: string) => (to === null ? null : `${to}${name.slice(from.length)}`);
  const tags: string[] = [];
  for (const name of note.tags) {
    const next = matches(name) ? rename(name) : name;
    if (next && !tags.some((tag) => tag.toLowerCase() === next.toLowerCase())) tags.push(next);
  }
  const split = new RegExp(`(${ignored.source})`, ignored.flags);
  let open: string | null = null;
  const content = note.content
    .split('\n')
    .map((line) => {
      const marker = fence.exec(line)?.[1];
      if (open) {
        if (marker && marker[0] === open[0] && marker.length >= open.length) open = null;
        return line;
      }
      if (marker) {
        open = marker;
        return line;
      }
      if (heading.test(line)) return line;
      return line
        .split(split)
        .map((part, index) =>
          index % 2
            ? part
            : part.replace(tag, (match, before: string, raw: string) => {
                const name = clean(raw);
                if (!name || !matches(name)) return match;
                const rest = raw.slice(name.length);
                const next = rename(name);
                return next === null ? `${before}${name}${rest}` : `${before}#${next}${rest}`;
              }),
        )
        .join('');
    })
    .join('\n');
  return { tags, content };
}

/** Whether `tags` holds `name` or a tag nested under it, ignoring case. */
export function hasTag(tags: string[], name: string) {
  return tags.some((tag) => under(tag, name));
}
