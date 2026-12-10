import { describe, expect, it } from 'vitest';
import { inlineTags, syncInlineTags } from '../../src/shared/inline-tags';

describe('inlineTags', () => {
  it('finds tags in text, including nested ones and before punctuation', () => {
    expect(
      inlineTags('#idea at start, then #work/meetings. Also (#Café) and #idea again\n- [ ] #todo'),
    ).toEqual(['idea', 'work/meetings', 'Café', 'todo']);
  });

  it('ignores headings, code, links, URLs, numbers and words joined to a hash', () => {
    const markdown = [
      '# Title',
      '## Second #heading',
      'Issue #123 and C# and a&#x20;b and path/#frag',
      '`#code` [#link](https://example.com/#anchor) https://example.com/#also <https://x.y/#z>',
      '```',
      '#fenced',
      '```',
      '~~~~',
      '#tilde',
      '~~~~',
      'Trailing #slash/ and #dash-',
    ].join('\n');
    expect(inlineTags(markdown)).toEqual(['slash', 'dash']);
  });

  it('keeps tags within the length limit and drops duplicates ignoring case', () => {
    const long = 'a'.repeat(80);
    expect(inlineTags(`#Idea #idea #${long}`)).toEqual(['Idea', 'a'.repeat(60)]);
  });
});

describe('syncInlineTags', () => {
  it('adds tags typed in the text and removes ones deleted from it', () => {
    expect(syncInlineTags('', 'Plan #trip', ['manual'])).toEqual(['manual', 'trip']);
    expect(syncInlineTags('Plan #trip', 'Plan', ['manual', 'trip'])).toEqual(['manual']);
  });

  it('keeps tags added another way and reuses their spelling', () => {
    const tags = ['Work'];
    expect(syncInlineTags('', 'about #work', tags)).toBe(tags);
    expect(syncInlineTags('', 'nothing', tags)).toBe(tags);
  });
});
