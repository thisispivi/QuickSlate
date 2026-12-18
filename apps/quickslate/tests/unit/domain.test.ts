import { describe, it, expect } from 'vitest';
import {
  attachmentIds,
  attachmentPath,
  replaceAttachmentReferences,
  blankNote,
  noteTitle,
  noteExcerpt,
  saveNoteSchema,
  preferencesSchema,
} from '../../src/shared/contracts';
import { acknowledgeDraft } from '../../src/features/sync/draft-store';
import { applicationVersion, expiredBackups } from '../../scripts/backup';
import pkg from '../../package.json' with { type: 'json' };
import { unpackArchive } from '../../src/server/transfer-routes';
import { zipSync, strToU8 } from 'fflate';
import { translator } from '../../src/i18n/context';
import { readConfig } from '../../src/server/config';

describe('data safety contracts', () => {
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
  it('records the running application version in backups', async () => {
    expect(await applicationVersion()).toBe(pkg.version);
  });
  it('retains unrelated files and recent backups', () => {
    const now = Date.now();
    const expired = expiredBackups(
      [
        { name: 'quickslate-2020-01-01T00-00-00-000Z.tar.gz', modified: 0 },
        { name: 'notes.tar.gz', modified: 0 },
        { name: 'quickslate-2026-09-22T00-00-00-000Z.tar.gz', modified: now },
      ],
      now,
      14,
    );
    expect(expired).toEqual(['quickslate-2020-01-01T00-00-00-000Z.tar.gz']);
  });
  it('rejects traversal paths in ZIP imports', () => {
    const archive = zipSync({ '../escape.md': strToU8('unsafe') });
    expect(() => unpackArchive(archive)).toThrow('invalidArchive');
  });
  it('validates production origins and configuration', () => {
    expect(() =>
      readConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://user:pass@localhost/db',
        APP_URL: 'http://example.com',
        SETUP_TOKEN: 'x'.repeat(30),
      }),
    ).toThrow('HTTPS');
    expect(() => readConfig({})).toThrow('Invalid configuration');
    expect(preferencesSchema.parse({}).theme).toBe('system');
  });
  it('requires TRUST_PROXY behind an HTTPS proxy in production', () => {
    const production = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://user:pass@localhost/db',
      APP_URL: 'https://notes.example.com',
      SETUP_TOKEN: 'x'.repeat(30),
    };
    expect(() => readConfig(production)).toThrow('TRUST_PROXY');
    expect(() => readConfig({ ...production, TRUST_PROXY: '  ' })).toThrow('TRUST_PROXY');
    expect(readConfig({ ...production, TRUST_PROXY: '172.18.0.1' }).TRUST_PROXY).toBe('172.18.0.1');
    expect(readConfig({ ...production, APP_URL: 'http://localhost:15555' }).APP_URL).toBe(
      'http://localhost:15555',
    );
    expect(readConfig({ ...production, NODE_ENV: 'development' }).APP_URL).toBe(
      'https://notes.example.com',
    );
  });
  it('uses Italian and British translations with interpolation', () => {
    expect(translator('it-IT')('newNote')).toBe('Nuova nota');
    expect(translator('en-GB')('selected', { count: 2 })).toBe('2 selected');
    expect(translator('en-GB')('notes_other', { count: 1 })).toBe('1 note');
    expect(translator('en-GB')('notes_other', { count: 3 })).toBe('3 notes');
    expect(translator('it-IT')('notes_other', { count: 1 })).toBe('1 nota');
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
