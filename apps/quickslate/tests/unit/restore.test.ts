import { afterEach, describe, expect, it } from 'vitest';
import { readFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertRegularEntries, restoreUploads, restoreList } from '../../scripts/restore';

let directory = '';

async function extracted() {
  directory = await mkdtemp(join(tmpdir(), 'quickslate-restore-'));
  await writeFile(join(directory, 'database.dump'), 'dump');
  await writeFile(join(directory, 'manifest.json'), '{}');
  await mkdir(join(directory, 'uploads'));
  await writeFile(join(directory, 'uploads', '00000000-0000-4000-8000-000000000001'), 'file');
  return directory;
}

describe('backup restore', () => {
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('restores the sessions schema without restoring signed-in devices', () => {
    const schema = '226; 1259 16851 TABLE public sessions quickslate';
    const rows = '3500; 0 16851 TABLE DATA public sessions quickslate';
    const notes = '3501; 0 16852 TABLE DATA public notes quickslate';
    expect(restoreList([schema, rows, notes].join('\n'))).toBe([schema, notes].join('\n'));
    expect(() => restoreList(notes)).toThrow('Unexpected session table');
  });

  it('repairs changed uploads and preserves unrelated files', async () => {
    const root = await extracted();
    const source = join(root, 'uploads');
    const destination = join(root, 'live');
    const file = join(destination, '00000000-0000-4000-8000-000000000001');
    expect(await restoreUploads(source, destination)).toBe(0);
    await writeFile(file, 'bad!');
    await writeFile(join(destination, 'extra'), 'keep');
    expect(await restoreUploads(source, destination)).toBe(1);
    expect(await readFile(file, 'utf8')).toBe('file');
    expect(await readFile(join(destination, 'extra'), 'utf8')).toBe('keep');
    expect(await restoreUploads(source, destination)).toBe(0);
  });

  it('accepts regular files only', async () => {
    await expect(assertRegularEntries(await extracted())).resolves.toBeUndefined();
  });

  it('rejects a symbolic link among uploads', async () => {
    const root = await extracted();
    await symlink(
      join(root, 'manifest.json'),
      join(root, 'uploads', '00000000-0000-4000-8000-000000000002'),
    );
    await expect(assertRegularEntries(root)).rejects.toThrow('Unexpected archive entries');
  });

  it('rejects a linked database dump', async () => {
    const root = await extracted();
    await rm(join(root, 'database.dump'));
    await symlink(join(root, 'manifest.json'), join(root, 'database.dump'));
    await expect(assertRegularEntries(root)).rejects.toThrow('Unexpected archive entries');
  });
});
