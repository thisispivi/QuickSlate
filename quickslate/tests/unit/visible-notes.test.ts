import { describe, expect, it } from 'vitest';
import { blankNote, summarise } from '../../src/shared/contracts';
import type { Note } from '../../src/shared/contracts';
import { visibleNotes } from '../../src/features/notes/visible-notes';

function note(fields: Partial<Note>): Note {
  return { ...blankNote(), ...fields };
}

describe('visibleNotes', () => {
  it('prefers a local draft unless the server copy is newer', () => {
    const server = note({ content: 'server', updatedAt: '2026-01-02T00:00:00.000Z' });
    const staleDraft = { ...server, content: 'stale', updatedAt: '2026-01-01T00:00:00.000Z' };
    const freshDraft = { ...server, content: 'fresh', updatedAt: '2026-01-03T00:00:00.000Z' };
    const rows = [summarise(server)];
    expect(visibleNotes(rows, [staleDraft], { view: 'all' }, '', [])[0]?.excerpt).toBe('server');
    expect(visibleNotes(rows, [freshDraft], { view: 'all' }, '', [])[0]?.excerpt).toBe('fresh');
  });

  it('removes drafts that no longer belong to the view', () => {
    const server = note({ updatedAt: '2026-01-01T00:00:00.000Z' });
    const trashed = {
      ...server,
      deletedAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    };
    expect(visibleNotes([summarise(server)], [trashed], { view: 'inbox' }, '', [])).toEqual([]);
    expect(visibleNotes([], [trashed], { view: 'trash' }, '', [])).toHaveLength(1);
  });

  it('matches unsynced drafts against the query including folder names', () => {
    const folder = {
      id: crypto.randomUUID(),
      name: 'Homelab',
      parentId: null,
      position: 0,
      deletedAt: null,
    };
    const draft = note({ content: 'jellyfin', folderId: folder.id });
    expect(visibleNotes([], [draft], { view: 'all' }, 'homelab', [folder])).toHaveLength(1);
    expect(visibleNotes([], [draft], { view: 'all' }, 'docker', [folder])).toEqual([]);
  });

  it('never lists the Scratchpad and sorts by most recent update', () => {
    const older = note({ updatedAt: '2026-01-01T00:00:00.000Z' });
    const newer = note({ updatedAt: '2026-01-02T00:00:00.000Z' });
    const scratchpad = note({ kind: 'scratchpad' });
    const result = visibleNotes([], [older, scratchpad, newer], { view: 'all' }, '', []);
    expect(result.map(({ id }) => id)).toEqual([newer.id, older.id]);
  });
});
