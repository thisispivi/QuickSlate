import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { unpackArchive } from '../../src/server/transfer-routes';

describe('archive import', () => {
  it('rejects traversal paths in ZIP imports', () => {
    const archive = zipSync({ '../escape.md': strToU8('unsafe') });
    expect(() => unpackArchive(archive)).toThrow('invalidArchive');
  });
});
