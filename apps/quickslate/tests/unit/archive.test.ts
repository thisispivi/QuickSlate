import { describe, it, expect, vi } from 'vitest';
import { zipSync, strToU8, UnzipInflate } from 'fflate';
import { randomUUID } from 'node:crypto';
import { attachmentPath } from '../../src/shared/contracts';
import { rewriteNoteAttachments, unpackArchive } from '../../src/server/transfer-routes';

function understate(archive: Uint8Array, size: number) {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  for (let offset = 0; offset < archive.length - 4; offset++) {
    const signature = view.getUint32(offset, true);
    if (signature === 0x04034b50) view.setUint32(offset + 22, size, true);
    if (signature === 0x02014b50) view.setUint32(offset + 24, size, true);
  }
  return archive;
}

describe('archive import', () => {
  it('rejects traversal paths in ZIP imports', () => {
    const archive = zipSync({ '../escape.md': strToU8('unsafe') });
    expect(() => unpackArchive(archive)).toThrow('invalidArchive');
  });
  it('unpacks every entry with its real content', () => {
    const files = unpackArchive(
      zipSync({ 'a.md': strToU8('first'), 'folder/b.md': new Uint8Array(70_000).fill(98) }),
    );
    expect(Object.keys(files).sort()).toEqual(['a.md', 'folder/b.md']);
    expect(Buffer.from(files['a.md'] ?? []).toString()).toBe('first');
    expect(files['folder/b.md']?.length).toBe(70_000);
  });
  it('reads Windows backslash paths as folders', () => {
    const files = unpackArchive(zipSync({ 'Work\\Roadmap.md': strToU8('plan') }));
    expect(Object.keys(files)).toEqual(['Work/Roadmap.md']);
  });
  it('rejects traversal written with backslashes', () => {
    const archive = zipSync({ 'notes\\..\\..\\escape.md': strToU8('unsafe') });
    expect(() => unpackArchive(archive)).toThrow('invalidArchive');
  });
  it('stops the decoder before feeding it the whole oversized entry', () => {
    const archive = understate(zipSync({ 'large.md': new Uint8Array(16_000_000) }), 1);
    using push = vi.spyOn(UnzipInflate.prototype, 'push');
    expect(() => unpackArchive(archive, 1_000_000)).toThrow('invalidArchive');
    expect(push.mock.calls.some(([, final]) => final)).toBe(false);
    expect(push).toHaveBeenCalled();
  });

  it('counts inflated bytes, not the sizes the archive declares', () => {
    const archive = understate(zipSync({ 'big.md': new Uint8Array(4_000_000) }), 10);
    expect(() => unpackArchive(archive, 1_000_000)).toThrow('invalidArchive');
    expect(unpackArchive(archive, 5_000_000)['big.md']?.length).toBe(4_000_000);
  });
  it('rejects data that is not a readable archive', () => {
    const archive = zipSync({ 'a.md': strToU8('x'.repeat(5000)) }, { level: 9 });
    archive.fill(255, 40, 60);
    expect(() => unpackArchive(archive)).toThrow('invalidArchive');
  });
});

it('reads a note once to rewrite and collect all its attachments', () => {
  const ids = [randomUUID(), randomUUID()];
  let reads = 0;
  const note = {
    get content() {
      reads++;
      return [...ids, ...ids].map(attachmentPath).join(' ');
    },
  };
  const result = rewriteNoteAttachments(note, (id) => id);
  expect(result.ids).toEqual(new Set(ids));
  expect(result.content).toBe([...ids, ...ids].join(' '));
  expect(reads).toBe(1);
});
