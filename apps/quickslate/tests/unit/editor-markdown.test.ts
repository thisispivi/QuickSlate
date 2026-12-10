import { describe, expect, it } from 'vitest';
import { normaliseEditorMarkdown } from '../../src/features/editor/editor-markdown';

describe('normaliseEditorMarkdown', () => {
  it('drops whitespace entities at the start and end of lines', () => {
    expect(normaliseEditorMarkdown('check&#x20;')).toBe('check');
    expect(normaliseEditorMarkdown('&#x20; indented')).toBe('indented');
    expect(normaliseEditorMarkdown('check **bold** end&#x20;\n\nnext&#x20;')).toBe(
      'check **bold** end\n\nnext',
    );
    expect(normaliseEditorMarkdown('* item&#x20;\n* &#x20;second')).toBe('* item\n* second');
    expect(normaliseEditorMarkdown('> &#x9;quote\n1. &#x20;step\n## &#x20;Title')).toBe(
      '> quote\n1. step\n## Title',
    );
    expect(normaliseEditorMarkdown('tab&#x9;')).toBe('tab');
  });

  it('keeps everything else as written', () => {
    const unchanged = [
      'a  b',
      'snake_case 2\\*3 a\\<b & c',
      '  - nested item',
      'line with hard break  \nnext',
      'a &#x20; b',
      '`code&#x20;`',
      '&amp; &#x41;',
    ];
    for (const markdown of unchanged) expect(normaliseEditorMarkdown(markdown)).toBe(markdown);
  });

  it('drops the escape the visual editor puts before a #tag', () => {
    expect(
      normaliseEditorMarkdown('\\#idea and \\#two\n- \\#item\n\\# heading\n```\n\\#kept\n```'),
    ).toBe('#idea and #two\n- #item\n\\# heading\n```\n\\#kept\n```');
  });

  it('never touches fenced code', () => {
    const code = '```\nkeep&#x20;\n&#x20;this\n```\nafter&#x20;';
    expect(normaliseEditorMarkdown(code)).toBe('```\nkeep&#x20;\n&#x20;this\n```\nafter');
    const tilde = '~~~~\n```\nstill code&#x20;\n~~~~\nout&#x20;';
    expect(normaliseEditorMarkdown(tilde)).toBe('~~~~\n```\nstill code&#x20;\n~~~~\nout');
  });
});
