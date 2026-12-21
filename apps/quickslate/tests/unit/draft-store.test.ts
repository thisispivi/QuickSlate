import { describe, it, expect } from 'vitest';
import { blankNote } from '../../src/shared/contracts';
import {
  acknowledgeDraft,
  applyEdit,
  moveToInbox,
  parseCache,
} from '../../src/features/sync/draft-store';

describe('draft acknowledgement', () => {
  it('does not overwrite typing with an older acknowledgement', () => {
    const note = blankNote();
    const sent = {
      key: 'tab:note',
      note: { ...note, content: 'first' },
      baseVersion: 0,
      mutationId: crypto.randomUUID(),
    };
    const current = {
      ...sent,
      note: { ...note, content: 'first and second' },
      mutationId: crypto.randomUUID(),
    };
    const result = acknowledgeDraft(current, sent, {
      note: { ...sent.note, version: 1 },
      conflict: null,
    });
    expect(result.note.content).toBe('first and second');
    expect(result.draft?.baseVersion).toBe(1);
    expect(result.draft?.mutationId).not.toBe(sent.mutationId);
  });
  it('rebases newer local typing onto a conflict copy without touching the remote side', () => {
    const note = blankNote();
    const sent = {
      key: 'tab:note',
      note: { ...note, content: 'local' },
      baseVersion: 1,
      mutationId: crypto.randomUUID(),
    };
    const current = {
      ...sent,
      note: { ...note, content: 'local newer' },
      mutationId: crypto.randomUUID(),
    };
    const conflict = { ...sent.note, id: crypto.randomUUID(), version: 1 };
    const result = acknowledgeDraft(current, sent, {
      note: { ...note, content: 'remote', version: 3 },
      conflict,
    });
    expect(result.note.id).toBe(conflict.id);
    expect(result.note.content).toBe('local newer');
  });
});

describe('local edits', () => {
  it('keeps a newer title when an editor reports content from an older copy', () => {
    const stale = { ...blankNote(), title: 'Alpha' };
    const latest = { ...stale, title: 'Alpha offline' };
    const next = applyEdit(new Map([[latest.id, latest]]), stale, { content: 'Body' });
    expect(next.title).toBe('Alpha offline');
    expect(next.content).toBe('Body');
  });
});

describe('cached records', () => {
  it('drops invalid notes by key and counts invalid drafts without failing', () => {
    const good = blankNote();
    const draft = { key: 'tab:a', note: good, mutationId: crypto.randomUUID(), baseVersion: 0 };
    const cache = parseCache(
      [
        [good.id, good],
        ['broken', { id: 'broken', title: 7 }],
      ],
      [draft, { key: 'tab:b', note: { id: 1 } }],
    );
    expect(cache.notes.map((note) => note.id)).toEqual([good.id]);
    expect(cache.stale).toEqual(['broken']);
    expect(cache.drafts).toEqual([draft]);
    expect(cache.unreadable).toBe(1);
  });

  it('moves a draft whose folder is gone to the Inbox with a new mutation id', () => {
    const note = { ...blankNote(), folderId: crypto.randomUUID(), content: 'keep me' };
    const draft = { key: 'tab:a', note, mutationId: crypto.randomUUID(), baseVersion: 2 };
    const moved = moveToInbox(draft);
    expect(moved.note).toEqual({ ...note, folderId: null });
    expect(moved.baseVersion).toBe(2);
    expect(moved.mutationId).not.toBe(draft.mutationId);
  });
});
