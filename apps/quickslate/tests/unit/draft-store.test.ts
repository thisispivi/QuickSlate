import { describe, it, expect } from 'vitest';
import { blankNote } from '../../src/shared/contracts';
import { acknowledgeDraft } from '../../src/features/sync/draft-store';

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
