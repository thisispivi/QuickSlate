import { describe, expect, it } from 'vitest';
import type { Folder } from '../../src/shared/contracts';
import { folderOptions } from '../../src/features/notes/folder-options';

function folder(name: string, parentId: string | null = null, deletedAt: string | null = null) {
  return { id: crypto.randomUUID(), name, parentId, position: 0, deletedAt } satisfies Folder;
}

describe('folderOptions', () => {
  it('lists sub-folders beneath their parents with their depth', () => {
    const work = folder('Work');
    const personal = folder('Personal');
    const projects = folder('Projects', work.id);
    const alpha = folder('Alpha', projects.id);
    const options = folderOptions([alpha, personal, projects, work], () => true);
    expect(options.map(({ folder, depth }) => [folder.name, depth])).toEqual([
      ['Personal', 0],
      ['Work', 0],
      ['Projects', 1],
      ['Alpha', 2],
    ]);
  });

  it('keeps a folder whose parent is excluded at the top level', () => {
    const trashed = folder('Old', null, '2026-01-01T00:00:00.000Z');
    const child = folder('Kept', trashed.id);
    const options = folderOptions([trashed, child], (item) => !item.deletedAt);
    expect(options.map(({ folder, depth }) => [folder.name, depth])).toEqual([['Kept', 0]]);
  });
});
