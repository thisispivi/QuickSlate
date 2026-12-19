import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { attachmentName, removeAttachmentFiles } from '../../src/server/attachments';

describe('attachmentName', () => {
  it('drops control characters and DEL and strips directories', () => {
    expect(attachmentName('Takeout/Keep/ph\u007foto\u0001.png')).toBe('photo.png');
    expect(attachmentName('C:\\Users\\me\\report.pdf')).toBe('report.pdf');
  });
  it('keeps at most 200 characters and falls back to attachment', () => {
    expect(attachmentName(`${'a'.repeat(250)}.txt`)).toHaveLength(200);
    expect(attachmentName('folder/\u007f')).toBe('attachment');
  });
});

describe('removeAttachmentFiles', () => {
  it('deletes files, ignores missing ones and logs any other failure', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'quickslate-uploads-'));
    try {
      await writeFile(join(dir, 'present'), 'x');
      await mkdir(join(dir, 'directory'));
      const lines: string[] = [];
      const { log } = Fastify({ logger: { stream: { write: (line) => lines.push(line) } } });
      await removeAttachmentFiles(dir, ['present', 'missing', 'directory'], log);
      await expect(stat(join(dir, 'present'))).rejects.toThrow();
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({
        level: 40,
        event: 'upload_unlink_failed',
        attachmentId: 'directory',
        code: expect.stringMatching(/^E[A-Z]+$/) as unknown,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
