import { describe, expect, it } from 'vitest';
import { readUrl, urlFor } from '../../src/features/notes/url-state';
import type { NoteLocation } from '../../src/features/notes/note-location';

describe('URL state', () => {
  const folder = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const note = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

  it('round-trips views, folders, tags and the open note', () => {
    for (const [location, id] of [
      [{ view: 'inbox' }, null],
      [{ view: 'archive' as const }, note],
      [{ view: 'all' as const, folder }, note],
      [{ view: 'all' as const, tags: ['work notes'] }, null],
      [{ view: 'all' as const, folder, tags: ['a', 'b/c'] }, note],
      [{ view: 'pinned' as const, tags: ['a'] }, null],
    ] satisfies [NoteLocation, string | null][]) {
      const url = urlFor(location, id);
      expect(readUrl(url.slice(1))).toEqual({ location, note: id });
    }
    expect(urlFor({ view: 'inbox' }, null)).toBe('/');
    expect(readUrl('?tag=a').location).toEqual({ view: 'all', tags: ['a'] });
  });

  it('ignores invalid values', () => {
    expect(readUrl('?view=nope&folder=x&note=1')).toEqual({
      location: { view: 'inbox' },
      note: null,
    });
  });
});
