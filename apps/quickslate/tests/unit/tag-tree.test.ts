import { describe, expect, it } from 'vitest';
import { tagTree } from '../../src/features/notes/tag-tree';

const shape = (nodes: ReturnType<typeof tagTree>): unknown =>
  nodes.map((node) => [node.label, node.total, node.isTag, shape(node.children)]);

describe('tagTree', () => {
  const counts = { work: 1, 'work/meetings': 3, 'work/plans': 1, home: 4, 'travel/japan': 2 };
  const names = Object.keys(counts);

  it('nests tags by slash and sums counts into parents', () => {
    expect(shape(tagTree(names, counts, 'name', 'en-GB'))).toEqual([
      ['home', 4, true, []],
      ['travel', 2, false, [['japan', 2, true, []]]],
      [
        'work',
        5,
        true,
        [
          ['meetings', 3, true, []],
          ['plans', 1, true, []],
        ],
      ],
    ]);
  });

  it('sorts by use, then by name', () => {
    expect(tagTree(names, counts, 'count', 'en-GB').map((node) => node.label)).toEqual([
      'work',
      'home',
      'travel',
    ]);
  });
});
