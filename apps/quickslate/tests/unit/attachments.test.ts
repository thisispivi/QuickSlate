import { describe, expect, it } from 'vitest';
import { attachmentName } from '../../src/server/attachments';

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
