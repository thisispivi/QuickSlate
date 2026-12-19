import { randomUUID } from 'node:crypto';
import { strFromU8 } from 'fflate';
import { z } from 'zod';
import { attachmentPath, limits } from '../shared/contracts.js';
import { attachmentName, storeAttachment } from './attachments.js';
import type { ImportRun } from './transfer-routes.js';
import { ensureTags } from './note-service.js';
import { syncInlineTags } from '../shared/inline-tags.js';

const timestamp = z.number().int().positive().optional();
const keepNoteSchema = z.object({
  title: z.string().default(''),
  textContent: z.string().optional(),
  listContent: z
    .array(z.object({ text: z.string(), isChecked: z.boolean().optional() }))
    .optional(),
  labels: z.array(z.object({ name: z.string() })).optional(),
  attachments: z.array(z.object({ filePath: z.string(), mimetype: z.string() })).optional(),
  isPinned: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  isTrashed: z.boolean().optional(),
  createdTimestampUsec: timestamp,
  userEditedTimestampUsec: timestamp,
});

export interface KeepNote {
  title: string;
  content: string;
  tags: string[];
  pinnedAt: string | null;
  archivedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  attachments: string[];
}

function isoFrom(microseconds: number | undefined, fallback: string): string {
  if (!microseconds) return fallback;
  const date = new Date(Math.floor(microseconds / 1000));
  return Number.isNaN(date.valueOf()) ? fallback : date.toISOString();
}

/**
 * Reads the note files of a Google Keep Takeout archive.
 *
 * Keep stores one JSON document per note beside its attachment files; entries that do not
 * match that shape are ignored, so a mixed archive imports what it can. Attachment paths are
 * returned as archive keys for the caller to store.
 */
export function keepNotes(files: Record<string, Uint8Array>): KeepNote[] {
  const byName = new Map(
    Object.keys(files).map((path) => [path.split('/').pop()?.toLowerCase() ?? path, path]),
  );
  const notes: KeepNote[] = [];
  for (const [path, bytes] of Object.entries(files)) {
    if (!/\.json$/i.test(path) || path.toLowerCase().endsWith('quickslate.json')) continue;
    if (bytes.length > limits.content) continue;
    let parsed;
    try {
      parsed = keepNoteSchema.safeParse(JSON.parse(strFromU8(bytes)) as unknown);
    } catch {
      continue;
    }
    if (!parsed.success) continue;
    const keep = parsed.data;
    if (keep.userEditedTimestampUsec === undefined && keep.isArchived === undefined) continue;
    const now = new Date().toISOString();
    const createdAt = isoFrom(keep.createdTimestampUsec, now);
    const updatedAt = isoFrom(keep.userEditedTimestampUsec, createdAt);
    const checklist = (keep.listContent ?? []).map(
      (item) => `- [${item.isChecked ? 'x' : ' '}] ${item.text}`,
    );
    const attachments = (keep.attachments ?? [])
      .map((attachment) => byName.get(attachment.filePath.split('/').pop()?.toLowerCase() ?? ''))
      .filter((value): value is string => Boolean(value));
    notes.push({
      title: keep.title.slice(0, limits.title),
      content: [keep.textContent?.trim(), checklist.join('\n')].filter(Boolean).join('\n\n'),
      tags: (keep.labels ?? [])
        .map((label) => label.name.trim().slice(0, limits.tag))
        .filter(Boolean)
        .slice(0, limits.tags),
      pinnedAt: keep.isPinned ? updatedAt : null,
      archivedAt: keep.isArchived ? updatedAt : null,
      deletedAt: keep.isTrashed ? updatedAt : null,
      createdAt,
      updatedAt,
      attachments,
    });
  }
  return notes;
}

/** Stores the notes of a Google Keep Takeout archive; a count of 0 means it was not one. */
export async function importKeep({ client, userId, files, written, uploadDir }: ImportRun) {
  const notes = keepNotes(files);
  for (const note of notes) {
    const id = randomUUID();
    const stored = note.attachments.flatMap((path) => {
      const bytes = files[path];
      return bytes ? [{ id: randomUUID(), name: attachmentName(path), bytes }] : [];
    });
    const content = stored.reduce(
      (value, file) => `${value}\n\n![${file.name}](${attachmentPath(file.id)})\n`,
      note.content,
    );
    const tags = syncInlineTags('', content, note.tags);
    await client.query(
      'INSERT INTO notes(id,user_id,title,content,tags,pinned_at,archived_at,deleted_at,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [
        id,
        userId,
        note.title,
        content,
        tags,
        note.pinnedAt,
        note.archivedAt,
        note.deletedAt,
        note.createdAt,
        note.updatedAt,
      ],
    );
    await ensureTags(client, userId, tags);
    for (const file of stored)
      await storeAttachment(client, uploadDir, written, {
        ...file,
        userId,
        noteId: id,
        links: [id],
      });
  }
  return { count: notes.length };
}
