const fence = /^ {0,3}(`{3,}|~{3,})/;
const heading = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const tag = /(^|[^\p{L}\p{N}_&/\\#])#([\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;
const ignored =
  /`[^`\n]*`|!?\[[^\]\n]*\]\([^)\n]*\)|<[a-z][\w+.-]*:[^>\s]*>|\b[a-z][\w+.-]*:\/\/\S+/giu;

function clean(name: string) {
  const trimmed = name.replace(/[/-]+$/u, '').slice(0, 60);
  return /\p{L}/u.test(trimmed) ? trimmed : '';
}

/**
 * The `#tags` written in Markdown, in order and without duplicates (ignoring case). A tag starts
 * with `#` after a space or punctuation, may nest with `/` (`#work/meetings`), and needs a letter,
 * so `#123` is not one. Fenced code, inline code, links, URLs and heading lines are skipped.
 */
export function inlineTags(markdown: string): string[] {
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
      if (name && !found.has(name.toLowerCase())) found.set(name.toLowerCase(), name);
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
  const previous = new Set(inlineTags(before).map((name) => name.toLowerCase()));
  const current = inlineTags(after);
  const kept = new Set(current.map((name) => name.toLowerCase()));
  const next = tags.filter(
    (name) => !previous.has(name.toLowerCase()) || kept.has(name.toLowerCase()),
  );
  for (const name of current)
    if (!next.some((existing) => existing.toLowerCase() === name.toLowerCase())) next.push(name);
  const result = next.slice(0, 50);
  return result.length === tags.length && result.every((name, index) => name === tags[index])
    ? tags
    : result;
}
