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
  if (/^[a-z0-9+.-]*&(?:#|[a-z][a-z0-9]*;)/i.test(value)) return false;
  const colon = value.indexOf(':');
  const scheme = value.slice(0, Math.max(colon, 0)).toLowerCase();
  const letter = (char: string) => char >= 'a' && char <= 'z';
  const isScheme =
    letter(scheme.charAt(0)) &&
    [...scheme].every(
      (char) => letter(char) || (char >= '0' && char <= '9') || '+.-'.includes(char),
    );
  if (!isScheme || scheme === 'http' || scheme === 'https') return true;
  return image ? value.toLowerCase().startsWith('data:image/') : scheme === 'mailto';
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
