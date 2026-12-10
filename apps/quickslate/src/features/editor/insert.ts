export interface Insertion {
  content: string;
  caret: number;
}

export function insertInline(content: string, start: number, end: number, text: string): Insertion {
  return {
    content: content.slice(0, start) + text + content.slice(end),
    caret: start + text.length,
  };
}

/** Places `block` in its own paragraph at the selection, replacing any selected text. */
export function insertBlock(content: string, start: number, end: number, block: string): Insertion {
  const before = content.slice(0, start).trimEnd();
  const after = content.slice(end).trimStart();
  const prefix = before ? `${before}\n\n` : '';
  return {
    content: `${prefix}${block}${after ? `\n\n${after}` : '\n'}`,
    caret: prefix.length + block.length,
  };
}

export function attachmentBlock(links: { link: string; image: boolean }[]): string {
  return links
    .map(({ link, image }, index) =>
      index === 0 ? link : `${image && links[index - 1]?.image ? ' ' : '\n\n'}${link}`,
    )
    .join('');
}

export function countLinkMarkers(markdown: string): number {
  return markdown.match(/\\?\[\\?\[/g)?.length ?? 0;
}
