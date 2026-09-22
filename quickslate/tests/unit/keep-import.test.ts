import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { keepNotes } from '../../src/server/keep-import';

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
