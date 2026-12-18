import { describe, expect, it } from 'vitest';
import { blankNote, summarise } from '../../src/shared/contracts';
import type { Note } from '../../src/shared/contracts';
import { folderNotes } from '../../src/features/notes/tree-notes';

const folder = crypto.randomUUID();
const note = (fields: Partial<Note>): Note => ({ ...blankNote(), folderId: folder, ...fields });

describe('folderNotes', () => {
  it('layers local drafts over loaded rows and sorts by title', () => {
    const loaded = note({ title: 'beta', updatedAt: '2026-01-01T00:00:00.000Z' });
    const renamed = { ...loaded, title: 'Zulu', updatedAt: '2026-01-02T00:00:00.000Z' };
    const added = note({ title: 'alpha' });
    const moved = note({ title: 'Gone', folderId: crypto.randomUUID() });
    const archived = note({ title: 'Archived', archivedAt: '2026-01-01T00:00:00.000Z' });
    const rows = [summarise(loaded), summarise({ ...moved, folderId: folder })];
    const result = folderNotes(
      rows,
      [renamed, added, moved, archived],
      folder,
      (row) => row.title,
      'en-GB',
    );
    expect(result.map((row) => row.title)).toEqual(['alpha', 'Zulu']);
  });

  it('keeps the server copy when it is newer than the draft', () => {
    const server = note({ title: 'Server', updatedAt: '2026-01-03T00:00:00.000Z' });
    const stale = { ...server, title: 'Stale', updatedAt: '2026-01-01T00:00:00.000Z' };
    expect(
      folderNotes([summarise(server)], [stale], folder, (row) => row.title, 'en-GB')[0]?.title,
    ).toBe('Server');
  });

  it('lists notes in no folder for the Inbox and drops a draft moved into a folder', () => {
    const loose = note({ title: 'Loose', folderId: null });
    const filed = note({ title: 'Filed', folderId: null, updatedAt: '2026-01-01T00:00:00.000Z' });
    const moved = { ...filed, folderId: folder, updatedAt: '2026-01-02T00:00:00.000Z' };
    const result = folderNotes(
      [summarise(filed)],
      [loose, moved],
      null,
      (row) => row.title,
      'en-GB',
    );
    expect(result.map((row) => row.title)).toEqual(['Loose']);
  });
});
