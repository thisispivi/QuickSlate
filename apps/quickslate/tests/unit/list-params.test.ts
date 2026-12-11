import { describe, expect, it } from 'vitest';
import { listParams } from '../../src/features/notes/use-note-list';

describe('listParams', () => {
  it('builds the note-list query for a location, search and page', () => {
    const scope = {
      location: { view: 'all' as const, folder: 'f1', tags: ['work', 'work/q3'] },
      query: 'plan',
      scoped: true,
      sort: 'name' as const,
    };
    expect(String(listParams(scope))).toBe(
      'view=all&q=plan&scope=view&sort=name&folder=f1&tag=work&tag=work%2Fq3',
    );
    expect(listParams(scope, 50).get('offset')).toBe('50');
    expect(
      String(
        listParams({ location: { view: 'inbox' }, query: '', scoped: false, sort: 'modified' }),
      ),
    ).toBe('view=inbox&q=&scope=all&sort=modified');
  });
});
