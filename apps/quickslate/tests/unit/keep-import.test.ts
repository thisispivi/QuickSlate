import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { keepNotes, prepareKeep } from '../../src/server/keep-import';

const file = (value: unknown) => strToU8(JSON.stringify(value));

describe('keepNotes', () => {
  it('reads text, labels, state and timestamps', () => {
    const notes = keepNotes({
      'Takeout/Keep/Boiler.json': file({
        title: 'Boiler',
        textContent: 'Call the landlord',
        labels: [{ name: 'Home' }, { name: '  ' }],
        isPinned: true,
        isArchived: false,
        createdTimestampUsec: 1_600_000_000_000_000,
        userEditedTimestampUsec: 1_600_000_060_000_000,
      }),
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      title: 'Boiler',
      content: 'Call the landlord',
      tags: ['Home'],
      createdAt: '2020-09-13T12:26:40.000Z',
      updatedAt: '2020-09-13T12:27:40.000Z',
      archivedAt: null,
      deletedAt: null,
    });
    expect(notes[0]?.pinnedAt).toBe('2020-09-13T12:27:40.000Z');
  });

  it('converts checklists to Markdown and resolves attachments', () => {
    const notes = keepNotes({
      'Takeout/Keep/Shopping.json': file({
        title: 'Shopping',
        listContent: [{ text: 'Paper', isChecked: true }, { text: 'Milk' }],
        attachments: [{ filePath: 'image.jpeg', mimetype: 'image/jpeg' }],
        isTrashed: true,
        userEditedTimestampUsec: 1_600_000_000_000_000,
      }),
      'Takeout/Keep/image.jpeg': new Uint8Array([1, 2, 3]),
    });
    expect(notes[0]?.content).toBe('- [x] Paper\n- [ ] Milk');
    expect(notes[0]?.attachments).toEqual(['Takeout/Keep/image.jpeg']);
    expect(notes[0]?.deletedAt).toBe('2020-09-13T12:26:40.000Z');
  });

  it('resolves a repeated attachment once per note', () => {
    const notes = keepNotes({
      'note.json': file({
        isArchived: false,
        attachments: Array.from({ length: 1000 }, () => ({
          filePath: 'a.txt',
          mimetype: 'text/plain',
        })),
      }),
      'a.txt': strToU8('text'),
    });
    expect(notes[0]?.attachments).toHaveLength(1);
  });

  it('counts shared uploads once for each note and checks the final text', () => {
    const entry = {
      isArchived: false,
      attachments: [{ filePath: 'a.txt', mimetype: 'text/plain' }],
    };
    const files = { 'a.json': file(entry), 'a.txt': new Uint8Array(1000) };
    expect(prepareKeep(files, 1600)).toHaveLength(1);
    expect(() => prepareKeep({ ...files, 'b.json': file(entry) }, 1600)).toThrow('fileTooLarge');
    const long = {
      ...entry,
      textContent: 'x'.repeat(1999450),
      attachments: Array.from({ length: 12 }, (_, i) => ({ filePath: String(i), mimetype: '' })),
    };
    const parts = Object.fromEntries(
      long.attachments.map(({ filePath }) => [filePath, new Uint8Array(1)]),
    );
    expect(() => prepareKeep({ ...parts, 'large.json': file(long) }, 3000000)).toThrow(
      'fileTooLarge',
    );
  });

  it('ignores files that are not Keep notes', () => {
    expect(
      keepNotes({
        'notes.json': file({ title: 'Something else' }),
        'broken.json': strToU8('{not json'),
        'readme.md': strToU8('# hello'),
      }),
    ).toEqual([]);
  });
});
