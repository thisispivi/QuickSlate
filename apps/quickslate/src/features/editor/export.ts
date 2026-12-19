import { Marked } from 'marked';
import type { Token, Tokens } from 'marked';
import { escape, safeLinks } from './safe-links';
import { noteTitle } from '../../shared/contracts';
import type { Note } from '../../shared/contracts';
import { renderMermaid } from './mermaid-block';

export type ExportFormat = 'markdown' | 'html' | 'pdf' | 'docx';
type HtmlImage = { data: Uint8Array; fallback?: Uint8Array };

const fonts = "'Segoe UI', -apple-system, BlinkMacSystemFont, Arial, sans-serif";
const mono = "'Cascadia Code', Consolas, 'SFMono-Regular', Menlo, monospace";
const wordImages = new Set(['image/png', 'image/jpeg', 'image/gif']);

function stylesheet(token: (name: string) => string) {
  return `
body { margin: 0; background: #fff; color: ${token('--text')}; font: 15px/1.7 ${fonts}; }
main { max-width: 720px; margin: 0 auto; padding: 56px 32px; }
h1, h2, h3, h4, h5, h6 { color: ${token('--text')}; font-weight: 600; line-height: 1.3; margin: 1.6em 0 0.6em; }
h1 { font-size: 28px; letter-spacing: -0.5px; margin-top: 0; }
h2 { font-size: 22px; }
h3 { font-size: 18px; }
h4, h5, h6 { font-size: 15px; }
p, ul, ol, blockquote, pre, table, figure { margin: 0 0 1em; }
li { margin: 0.25em 0; }
a { color: ${token('--accent')}; }
code { font-family: ${mono}; font-size: 0.88em; background: ${token('--hover')}; border-radius: 4px; padding: 0.1em 0.35em; }
pre { background: ${token('--canvas')}; border: 1px solid ${token('--line')}; border-radius: 8px; padding: 14px 16px; overflow-x: auto; }
pre code { background: none; padding: 0; font-size: 13px; line-height: 1.6; }
blockquote { color: ${token('--muted')}; border-left: 3px solid ${token('--line')}; padding: 2px 0 2px 16px; margin-left: 0; }
table { border-collapse: collapse; font-size: 14px; }
th, td { border: 1px solid ${token('--line')}; padding: 6px 10px; text-align: left; vertical-align: top; }
th { background: ${token('--surface-subtle')}; font-weight: 600; }
hr { border: 0; border-top: 1px solid ${token('--line')}; margin: 2em 0; }
img { max-width: 100%; height: auto; border-radius: 8px; }
figure.diagram { text-align: center; border: 1px solid ${token('--line')}; border-radius: 8px; padding: 16px; }
figure.diagram svg { max-width: 100%; height: auto; }
input[type='checkbox'] { margin: 0 6px 0 0; }
@page { margin: 18mm; }
@media print {
  main { max-width: none; padding: 0; }
  pre, figure, img, table, blockquote { break-inside: avoid; }
}`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read'));
    reader.onerror = () => reject(reader.error ?? new Error('read'));
    reader.readAsDataURL(blob);
  });
}

async function toPng(blob: Blob, scale = 1) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('canvas'))), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

function sizedSvg(svg: string) {
  const element = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  const [, , width = 600, height = 400] = (element.getAttribute('viewBox') ?? '')
    .split(/[\s,]+/)
    .map(Number);
  element.setAttribute('width', String(Math.ceil(width)));
  element.setAttribute('height', String(Math.ceil(height)));
  element.removeAttribute('style');
  return { svg: new XMLSerializer().serializeToString(element), width, height };
}

interface Labels {
  untitled: string;
  diagram: string;
}

async function render(note: Note, format: ExportFormat, labels: Labels, source: Element) {
  const parser = new Marked({ gfm: true });
  const diagrams = new Map<Token, string>();
  const images: Record<string, HtmlImage> = {};
  const tokens = parser.lexer(note.content);
  const visit = async (token: Token) => {
    if (token.type === 'code' && (token as Tokens.Code).lang === 'mermaid') {
      const { text } = token as Tokens.Code;
      try {
        if (format !== 'docx') {
          const svg = await renderMermaid(text, { source });
          diagrams.set(token, `<figure class="diagram">${svg}</figure>`);
          return;
        }
        const diagram = sizedSvg(await renderMermaid(text, { source, htmlLabels: false }));
        const name = `diagram-${diagrams.size + 1}.svg`;
        const svg = new Blob([diagram.svg], { type: 'image/svg+xml' });
        images[name] = {
          data: new Uint8Array(await svg.arrayBuffer()),
          fallback: new Uint8Array(await (await toPng(svg, 2)).arrayBuffer()),
        };
        diagrams.set(
          token,
          `<figure class="diagram"><img src="${name}" alt="${escape(labels.diagram)}" width="${diagram.width}" height="${diagram.height}"></figure>`,
        );
      } catch {
        return;
      }
    }
    if (token.type === 'image') {
      const image = token as Tokens.Image;
      const address = new URL(image.href, window.location.origin);
      const local = address.origin === window.location.origin;
      if (!local && format !== 'docx') return;
      try {
        const response = await fetch(address, { credentials: local ? 'same-origin' : 'omit' });
        if (!response.ok) return;
        let blob = await response.blob();
        if (format === 'docx' && !wordImages.has(blob.type)) blob = await toPng(blob);
        image.href = await dataUrl(blob);
      } catch {
        return;
      }
    }
    if (token.type === 'link') {
      const link = token as Tokens.Link;
      if (link.href.startsWith('/')) link.href = new URL(link.href, window.location.origin).href;
    }
  };
  await Promise.all(parser.walkTokens(tokens, visit) as Promise<void>[]);
  parser.use(safeLinks, {
    renderer: {
      html: ({ text }) => escape(text),
      code: (token) => diagrams.get(token) ?? false,
    },
  });
  const title = noteTitle(note, labels.untitled);
  const first = tokens.find((token) => token.type !== 'space');
  const firstHeading = first?.type === 'heading' ? (first as Tokens.Heading).text.trim() : null;
  const heading = note.title.trim() && firstHeading !== title ? `<h1>${escape(title)}</h1>` : '';
  return { title, body: heading + parser.parser(tokens), images };
}

function printDocument(html: string, title: string) {
  const frame = document.createElement('iframe');
  frame.className = 'print-frame';
  frame.srcdoc = html;
  frame.addEventListener('load', () => {
    const view = frame.contentWindow;
    if (!view) return;
    const previous = document.title;
    void Promise.all([...view.document.images].map((image) => image.decode().catch(() => null)))
      .then(() => {
        document.title = title;
        view.addEventListener('afterprint', () => {
          document.title = previous;
          frame.remove();
        });
        view.print();
      })
      .catch(() => frame.remove());
  });
  document.body.append(frame);
}

/**
 * Exports a note in light colours. Markdown downloads the source unchanged. HTML and Word
 * embed the note's attachments; HTML and PDF keep remote images as links to their hosts,
 * while Word embeds those that allow cross-origin reads and leaves out the rest. PDF opens
 * the browser's print dialog on a rendered copy of the note.
 */
export async function exportNote(note: Note, format: ExportFormat, labels: Labels) {
  const name = noteTitle(note, labels.untitled).replace(/[<>:"/\\|?*]/g, '_');
  if (format === 'markdown') {
    download(new Blob([note.content], { type: 'text/markdown;charset=utf-8' }), `${name}.md`);
    return;
  }
  const source = document.createElement('div');
  source.className = 'light-tokens';
  source.hidden = true;
  document.body.append(source);
  try {
    const style = getComputedStyle(source);
    const css = stylesheet((token) => style.getPropertyValue(token).trim());
    const { title, body, images } = await render(note, format, labels, source);
    if (format === 'docx') {
      const [{ Document, Packer }, { htmlToContent }] = await Promise.all([
        import('docx'),
        import('docx/html'),
      ]);
      const word = new Document({
        title,
        styles: { default: { document: { run: { font: 'Segoe UI', size: 22 } } } },
        sections: [{ children: [...htmlToContent(body, { stylesheet: css, images })] }],
      });
      download(await Packer.toBlob(word), `${name}.docx`);
      return;
    }
    const html = `<!doctype html><html lang="${document.documentElement.lang}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https:; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title><style>${css}</style></head><body><main>${body}</main></body></html>`;
    if (format === 'pdf') printDocument(html, name);
    else download(new Blob([html], { type: 'text/html;charset=utf-8' }), `${name}.html`);
  } finally {
    source.remove();
  }
}
