import { describe, expect, it } from 'vitest';
import { blankNote, summarise } from '../../src/shared/contracts';
import type { Note } from '../../src/shared/contracts';
import { sortName, visibleNotes } from '../../src/features/notes/visible-notes';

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

  it('sorts by modified, created or name', () => {
    const older = note({
      content: '# Zebra',
      createdAt: '2026-01-03T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const newer = note({
      content: 'apple pie',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    const rows = [summarise(older), summarise(newer)];
    const order = (sort: 'modified' | 'created' | 'name') =>
      visibleNotes(rows, [], { view: 'all' }, '', [], false, sort).map((row) => row.id);
    expect(order('modified')).toEqual([newer.id, older.id]);
    expect(order('created')).toEqual([older.id, newer.id]);
    expect(order('name')).toEqual([newer.id, older.id]);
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

  it('sorts by most recent update', () => {
    const older = note({ updatedAt: '2026-01-01T00:00:00.000Z' });
    const newer = note({ updatedAt: '2026-01-02T00:00:00.000Z' });
    const result = visibleNotes([], [older, newer], { view: 'all' }, '', []);
    expect(result.map(({ id }) => id)).toEqual([newer.id, older.id]);
  });

  it('searches every note unless limited to the folder, and always applies tag filters', () => {
    const folder = (name: string, parentId: string | null) => ({
      id: crypto.randomUUID(),
      name,
      parentId,
      position: 0,
      deletedAt: null,
    });
    const work = folder('Work', null);
    const projects = folder('Projects', work.id);
    const home = folder('Home', null);
    const folders = [work, projects, home];
    const inProjects = note({ content: 'plan', folderId: projects.id });
    const inHome = note({ content: 'plan', folderId: home.id });
    const inInbox = note({ content: 'plan', tags: ['meeting'] });
    const archived = note({ content: 'plan', archivedAt: '2026-01-01T00:00:00.000Z' });
    const drafts = [inProjects, inHome, inInbox, archived];
    const ids = (result: { id: string }[]) => result.map(({ id }) => id).sort();
    expect(ids(visibleNotes([], drafts, { view: 'inbox' }, 'plan', folders))).toEqual(
      ids([inProjects, inHome, inInbox]),
    );
    expect(ids(visibleNotes([], drafts, { view: 'inbox' }, '', folders))).toEqual(ids([inInbox]));
    const inWork = { view: 'all' as const, folder: work.id };
    expect(ids(visibleNotes([], drafts, inWork, 'plan', folders))).toHaveLength(3);
    expect(ids(visibleNotes([], drafts, inWork, 'plan', folders, true))).toEqual(ids([inProjects]));
    expect(visibleNotes([], drafts, inWork, '', folders)).toEqual([]);
    const meeting = { view: 'all' as const, tags: ['meeting'] };
    expect(ids(visibleNotes([], drafts, meeting, 'plan', folders))).toEqual(ids([inInbox]));
    const both = { view: 'all' as const, tags: ['meeting', 'other'] };
    expect(visibleNotes([], drafts, both, '', folders)).toEqual([]);
    const rows = drafts.map(summarise);
    expect(ids(visibleNotes(rows, [], { view: 'all' }, 'plan', folders))).toHaveLength(3);
    expect(ids(visibleNotes(rows, [], { view: 'all' }, 'is:archived plan', folders))).toEqual(
      ids([archived]),
    );
  });

  it('names untitled notes like the server and breaks ties by id', () => {
    const summary = (content: string, title = '') => summarise(note({ title, content }));
    expect(sortName(summary('intro\n# Heading'))).toBe('intro\n# heading');
    expect(sortName(summary('- [ ] list item'))).toBe('[ ] list item');
    expect(sortName(summary('> quoted'))).toBe('quoted');
    expect(sortName(summary('ignored', '  Title '))).toBe('title');
    const [a, b] = [note({ id: 'a', content: 'same' }), note({ id: 'b', content: 'same' })];
    const ids = visibleNotes(
      [summarise(b), summarise(a)],
      [],
      { view: 'all' },
      '',
      [],
      false,
      'name',
    ).map((row) => row.id);
    expect(ids).toEqual(['a', 'b']);
  });
});

it('excludes sent notes missing from the server page while keeping queued drafts', () => {
  const sent = { ...blankNote(), version: 1 };
  const draft = { ...blankNote(), version: 1 };
  expect(
    visibleNotes(
      [],
      [sent, draft],
      { view: 'all' },
      '',
      [],
      false,
      'modified',
      new Set([draft.id]),
    ),
  ).toEqual([summarise(draft)]);
});

it('shows a new unsaved note before its first edit', () => {
  const fresh = blankNote();
  expect(
    visibleNotes([], [fresh], { view: 'inbox' }, '', [], false, 'modified', new Set()),
  ).toEqual([summarise(fresh)]);
});
