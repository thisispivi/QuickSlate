import { describe, expect, it } from 'vitest';
import { hasTag, inlineTags, renameTag, syncInlineTags } from '../../src/shared/inline-tags';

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
  it('handles a full note within one second per scan', () => {
    const tags = Array.from({ length: 250000 }, (_, i) => `#t${String(i).padStart(5, '0')} `)
      .join('')
      .slice(0, 2000000);
    for (const input of [tags, '<a:'.repeat(666665) + ' #end']) {
      const start = performance.now();
      const result = syncInlineTags('', input, []);
      expect(performance.now() - start).toBeLessThan(1000);
      expect(result).toHaveLength(input === tags ? 50 : 1);
    }
  });

  it('preserves a selected tag beyond the first fifty matches', () => {
    const text = Array.from({ length: 60 }, (_, i) => '#t' + i).join(' ');
    const result = syncInlineTags('#t59', text, ['T59']);
    expect(result[0]).toBe('T59');
    expect(result).toHaveLength(50);
  });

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

describe('renameTag', () => {
  const note = {
    tags: ['Work', 'work/meetings', 'home'],
    content:
      'Plan #Work and #work/meetings, not `#work` or [#work](x) or #workshop\n## #work\n```\n#work\n```',
  };

  it('renames a tag and its nested tags in the tags and the text', () => {
    expect(renameTag(note, 'work', 'job')).toEqual({
      tags: ['job', 'job/meetings', 'home'],
      content:
        'Plan #job and #job/meetings, not `#work` or [#work](x) or #workshop\n## #work\n```\n#work\n```',
    });
  });

  it('merges into an existing tag without duplicates', () => {
    expect(renameTag({ tags: ['a', 'b'], content: '#a #b' }, 'a', 'B')).toEqual({
      tags: ['B'],
      content: '#B #b',
    });
  });

  it('deletes only the exact tag and keeps its word in the text', () => {
    expect(renameTag(note, 'work', null)).toEqual({
      tags: ['work/meetings', 'home'],
      content:
        'Plan Work and #work/meetings, not `#work` or [#work](x) or #workshop\n## #work\n```\n#work\n```',
    });
  });
});

describe('hasTag', () => {
  it('matches the tag and its nested tags, ignoring case', () => {
    expect(hasTag(['Work/Meetings'], 'work')).toBe(true);
    expect(hasTag(['work'], 'Work')).toBe(true);
    expect(hasTag(['workshop'], 'work')).toBe(false);
    expect(hasTag(['home'], 'work')).toBe(false);
  });
});

it.each(['[', '`', 'a'])('processes a full line of %s promptly', (character) => {
  const content = character.repeat(2_000_000);
  const started = performance.now();
  expect(inlineTags(content)).toEqual([]);
  expect(renameTag({ tags: [], content }, 'a', 'b').content === content).toBe(true);
  expect(performance.now() - started).toBeLessThan(1000);
});
