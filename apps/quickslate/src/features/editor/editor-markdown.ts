const fence = /^ {0,3}(`{3,}|~{3,})/;
function trimEntities(line: string) {
  let end = line.length;
  let found = false;
  while (end) {
    if (line[end - 1] === ' ' || line[end - 1] === '\t') {
      end--;
      continue;
    }
    if (line.endsWith('&#x20;', end)) end -= 6;
    else if (line.endsWith('&#x9;', end)) end -= 5;
    else break;
    found = true;
  }
  return found ? line.slice(0, end) : line;
}
const leading = /^([ \t]*(?:(?:[>*+-]|\d{1,9}[.)]|#{1,6})[ \t]+)*)(?:&#x(?:20|9);[ \t]*)+/;

/**
 * Removes the `&#x20;` and `&#x9;` entities the visual editor writes to keep spaces at the
 * start or end of a line, which Markdown would drop anyway, and the needless `\#` escape before
 * a `#tag`. Fenced code is left untouched.
 */
export function normaliseEditorMarkdown(markdown: string): string {
  let open: string | null = null;
  return markdown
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
      return trimEntities(line)
        .replace(leading, '$1')
        .replace(/(^|\s)\\#(?=[\p{L}\p{N}_])/gu, '$1#');
    })
    .join('\n');
}
