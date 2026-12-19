import { describe, expect, it } from 'vitest';
import { ancestors, descendants } from '../../src/shared/folders';

const folder = (id: string, parentId: string | null) => ({ id, parentId, name: id });
const tree = [
  folder('root', null),
  folder('a', 'root'),
  folder('b', 'a'),
  folder('c', 'b'),
  folder('other', null),
];

describe('folder hierarchy', () => {
  it('lists a folder then its ancestors, nearest first', () => {
    expect(ancestors('c', tree).map(({ id }) => id)).toEqual(['c', 'b', 'a', 'root']);
    expect(ancestors('root', tree).map(({ id }) => id)).toEqual(['root']);
    expect(ancestors('missing', tree)).toEqual([]);
    expect(ancestors(null, tree)).toEqual([]);
  });

  it('stops at a missing parent', () => {
    expect(ancestors('x', [folder('x', 'gone')]).map(({ id }) => id)).toEqual(['x']);
  });

  it('lists a folder and everything below it', () => {
    expect([...descendants('a', tree)].sort()).toEqual(['a', 'b', 'c']);
    expect([...descendants('other', tree)]).toEqual(['other']);
    expect([...descendants('missing', tree)]).toEqual(['missing']);
  });

  it('terminates on a cycle', () => {
    const cycle = [folder('p', 'q'), folder('q', 'r'), folder('r', 'p')];
    expect(ancestors('p', cycle).map(({ id }) => id)).toEqual(['p', 'q', 'r']);
    expect([...descendants('p', cycle)].sort()).toEqual(['p', 'q', 'r']);
  });
});
