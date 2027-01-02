import { describe, expect, it } from 'vitest';
import { Marked } from 'marked';
import { safeLinks, safeUrl } from '../../src/features/editor/safe-links';

const render = (markdown: string) => new Marked({ gfm: true }).use(safeLinks).parse(markdown);

describe('export links', () => {
  it('drops the href of script and data links', () => {
    for (const href of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      ' javascript:alert(1)',
      'java\tscript:alert(1)',
      'data:text/html,hello',
      'vbscript:msgbox(1)',
    ]) {
      expect(safeUrl(href)).toBe(false);
      expect(render(`[x](<${href}>)`)).toBe('<p>x</p>\n');
    }
  });
  it('renders ambiguous schemes as text and preserves query strings', () => {
    for (const href of ['custom&colon;example', 'cust&#111;m:example', '&#x63;ustom:example']) {
      expect(render(`[example](<${href}>)`)).toBe('<p>example</p>\n');
      expect(render(`![example](<${href}>)`)).toBe('<p>example</p>\n');
    }
    expect(safeUrl('notes?q=home&amp;page=2')).toBe(true);
    expect(safeUrl('R&D.md')).toBe(true);
  });

  it('keeps web, mail, relative and anchor links', () => {
    expect(render('[a](https://example.com/x)')).toContain('href="https://example.com/x"');
    expect(render('[a](http://example.com)')).toContain('href="http://example.com"');
    expect(render('[a](mailto:me@example.com)')).toContain('href="mailto:me@example.com"');
    expect(render('[a](notes/other.md)')).toContain('href="notes/other.md"');
    expect(render('[a](#part)')).toContain('href="#part"');
  });
  it('keeps embedded and web images but not script images', () => {
    expect(render('![p](data:image/png;base64,AAAA)')).toContain(
      'src="data:image/png;base64,AAAA"',
    );
    expect(render('![p](https://example.com/p.png)')).toContain('src="https://example.com/p.png"');
    expect(render('![p](diagram-1.svg)')).toContain('src="diagram-1.svg"');
    expect(render('![alt <b>](javascript:alert(1))')).toBe('<p>alt &#60;b&#62;</p>\n');
    expect(safeUrl('data:text/html,x', true)).toBe(false);
  });
});
