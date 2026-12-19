import type { MarkedExtension } from 'marked';

export const escape = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/**
 * Whether an exported link or image may keep its URL: http, https and relative addresses, plus
 * mailto for links and data:image for images. Whitespace and control characters are ignored
 * when reading the scheme, as browsers do.
 */
export function safeUrl(href: string, image = false) {
  const value = [...href].filter((char) => char > ' ' && char !== '\u007f').join('');
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(value)?.[1]?.toLowerCase();
  if (!scheme || scheme === 'http' || scheme === 'https') return true;
  return image ? /^data:image\//i.test(value) : scheme === 'mailto';
}

/** Renders a link with an unsafe URL as its text and an unsafe image as its alt text. */
export const safeLinks: MarkedExtension = {
  renderer: {
    link(token) {
      return safeUrl(token.href) ? false : this.parser.parseInline(token.tokens);
    },
    image(token) {
      return safeUrl(token.href, true) ? false : escape(token.text);
    },
  },
};
