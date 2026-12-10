import { describe, expect, it } from 'vitest';
import {
  attachmentBlock,
  countLinkMarkers,
  insertBlock,
  insertInline,
} from '../../src/features/editor/insert';

describe('editor insertion', () => {
  it('inserts inline text at the selection and replaces selected text', () => {
    expect(insertInline('one two', 4, 4, 'X ')).toEqual({ content: 'one X two', caret: 6 });
    expect(insertInline('one two', 4, 7, '[a](b)')).toEqual({ content: 'one [a](b)', caret: 10 });
  });

  it('gives a block its own paragraph at the cursor or at the end', () => {
    expect(insertBlock('first\n\nsecond', 5, 5, '![a](u)')).toEqual({
      content: 'first\n\n![a](u)\n\nsecond',
      caret: 14,
    });
    expect(insertBlock('text', 4, 4, '[f](u)')).toEqual({ content: 'text\n\n[f](u)\n', caret: 12 });
    expect(insertBlock('', 0, 0, '[f](u)')).toEqual({ content: '[f](u)\n', caret: 6 });
  });

  it('keeps consecutive images in one paragraph', () => {
    expect(
      attachmentBlock([
        { link: '![a](1)', image: true },
        { link: '![b](2)', image: true },
        { link: '[c](3)', image: false },
      ]),
    ).toBe('![a](1) ![b](2)\n\n[c](3)');
  });

  it('counts typed link markers, escaped or not', () => {
    expect(countLinkMarkers('a [[ b \\[\\[ c [d]')).toBe(2);
  });
});
