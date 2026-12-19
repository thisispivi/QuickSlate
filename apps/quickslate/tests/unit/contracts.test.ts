import { describe, it, expect } from 'vitest';
import {
  attachmentIds,
  attachmentPath,
  replaceAttachmentReferences,
  blankNote,
  noteTitle,
  noteExcerpt,
  saveNoteSchema,
} from '../../src/shared/contracts';

describe('note contracts', () => {
  it('finds attachment links but not bare IDs', () => {
    const first = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const second = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
    const content = [
      `![photo](${attachmentPath(first)})`,
      `[file](/api/attachments/${second.toUpperCase()})`,
      `again ${attachmentPath(first)}`,
      `just an ID: ${second}`,
    ].join('\n');
    expect(attachmentIds(content)).toEqual([first, second]);
    expect(attachmentIds(`mentions ${first} without a link`)).toEqual([]);
    expect(replaceAttachmentReferences(content, (id) => `attachments/${id}`)).toBe(
      [
        `![photo](attachments/${first})`,
        `[file](attachments/${second})`,
        `again attachments/${first}`,
        `just an ID: ${second}`,
      ].join('\n'),
    );
  });
  it('infers headings before first lines and respects explicit titles', () => {
    expect(noteTitle({ title: '', content: 'intro\n\n# Heading\nbody' }, 'Untitled')).toBe(
      'Heading',
    );
    expect(noteTitle({ title: 'Chosen', content: '# Heading' }, 'Untitled')).toBe('Chosen');
    expect(noteTitle({ title: '', content: '\n\n' }, 'Senza titolo')).toBe('Senza titolo');
  });
  it('rejects oversized content, invalid folder IDs, and invalid versions', () => {
    const note = blankNote();
    const save = { ...note, baseVersion: 0, mutationId: crypto.randomUUID() };
    expect(saveNoteSchema.safeParse(save).success).toBe(true);
    expect(saveNoteSchema.safeParse({ ...save, folderId: '../etc' }).success).toBe(false);
    expect(saveNoteSchema.safeParse({ ...save, baseVersion: -1 }).success).toBe(false);
    expect(saveNoteSchema.safeParse({ ...save, content: 'x'.repeat(2_000_001) }).success).toBe(
      false,
    );
  });
});

describe('noteExcerpt', () => {
  it('drops Markdown syntax and the heading used as the title', () => {
    const content =
      '# Jellyfin\n\nUses the **iGPU**.\n\n- [x] Mount media\n```yaml\nimage: jellyfin\n```';
    expect(noteExcerpt({ title: '', content }, 'Untitled')).toBe(
      'Uses the iGPU.\nMount media\nimage: jellyfin',
    );
  });

  it('does not repeat the first line of an untitled note', () => {
    expect(noteExcerpt({ title: '', content: 'Buy printer paper' }, 'Untitled')).toBe('');
  });

  it('keeps the first line when an explicit title differs', () => {
    expect(
      noteExcerpt({ title: 'Trip', content: '> Pack a [jacket](https://x.test)' }, 'Untitled'),
    ).toBe('Pack a jacket');
  });
});
