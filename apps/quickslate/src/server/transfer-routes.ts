import { randomUUID, createHash } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { zip, unzipSync, strToU8, strFromU8 } from 'fflate';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Database } from './db.js';
import type { Config } from './config.js';
import type { Note, Folder, Attachment } from '../shared/contracts.js';
import {
  attachmentIds,
  attachmentPath,
  replaceAttachmentReferences,
  workspaceSchema,
  noteTitle,
  uuid,
} from '../shared/contracts.js';
import { transaction } from './db.js';
import { keepNotes } from './keep-import.js';
import { noteColumns, folderColumns, attachmentColumns, HttpError } from './rows.js';
import { limits } from '../shared/contracts.js';

const MAX_ARCHIVE_BYTES = 250 * 1024 * 1024;
const safeName = (name: string) =>
  name
    .split('')
    .filter((character) => character.charCodeAt(0) >= 32)
    .join('')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 100) || 'Untitled';

export function unpackArchive(data: Uint8Array) {
  let total = 0;
  let files = 0;
  return unzipSync(data, {
    filter: (entry) => {
      total += entry.originalSize;
      files++;
      if (
        total > MAX_ARCHIVE_BYTES ||
        files > 20_000 ||
        /(^|[\\/])\.\.([\\/]|$)/.test(entry.name) ||
        /^(?:[\\/]|[A-Za-z]:)/.test(entry.name)
      )
        throw new HttpError(400, 'invalidArchive');
      return true;
    },
  });
}

export function transferRoutes(app: FastifyInstance, db: Database, config: Config) {
  app.get('/api/export', async (request, reply) => {
    const query = z.object({ folder: uuid.optional() }).parse(request.query);
    const snapshot = await transaction(db, async (client) => {
      const notes = await client.query<Note>(
        `SELECT ${noteColumns} FROM notes WHERE user_id=$1 ORDER BY created_at`,
        [request.userId],
      );
      const folders = await client.query<Folder>(
        `SELECT ${folderColumns} FROM folders WHERE user_id=$1`,
        [request.userId],
      );
      const attachments = await client.query<Attachment>(
        `SELECT ${attachmentColumns} FROM attachments WHERE user_id=$1`,
        [request.userId],
      );
      return { notes: notes.rows, folders: folders.rows, attachments: attachments.rows };
    });
    if (query.folder) {
      const selected = new Set([query.folder]);
      for (let depth = 0; depth < snapshot.folders.length; depth++)
        for (const folder of snapshot.folders)
          if (folder.parentId && selected.has(folder.parentId)) selected.add(folder.id);
      snapshot.folders = snapshot.folders
        .filter((folder) => selected.has(folder.id))
        .map((folder) => ({
          ...folder,
          parentId: folder.parentId && selected.has(folder.parentId) ? folder.parentId : null,
        }));
      snapshot.notes = snapshot.notes.filter(
        (note) => note.folderId && selected.has(note.folderId),
      );
      snapshot.attachments = snapshot.attachments.filter((file) =>
        snapshot.notes.some(
          (note) => note.id === file.noteId || attachmentIds(note.content).includes(file.id),
        ),
      );
    }
    const files: Record<string, Uint8Array> = {};
    const folderPath = (id: string | null): string => {
      const names: string[] = [];
      const seen = new Set<string>();
      while (id && !seen.has(id)) {
        seen.add(id);
        const folder = snapshot.folders.find((folder) => folder.id === id);
        if (!folder) break;
        names.unshift(`${safeName(folder.name)}-${folder.id.slice(0, 8)}`);
        id = folder.parentId;
      }
      return names.join('/') || 'Inbox';
    };
    const manifest = {
      format: 'quickslate',
      version: 1,
      exportedAt: new Date().toISOString(),
      ...snapshot,
    };
    files['quickslate.json'] = strToU8(JSON.stringify(manifest, null, 2));
    let size = files['quickslate.json'].length;
    for (const note of snapshot.notes) {
      const path = `${folderPath(note.folderId)}/${safeName(noteTitle(note, 'Untitled'))}-${note.id.slice(0, 8)}.md`;
      const prefix = '../'.repeat(path.split('/').length - 1);
      files[path] = strToU8(
        replaceAttachmentReferences(note.content, (id) => `${prefix}attachments/${id}`),
      );
      size += files[path].length;
    }
    for (const attachment of snapshot.attachments) {
      size += attachment.size;
      if (size > MAX_ARCHIVE_BYTES) throw new HttpError(413, 'exportTooLarge');
      files[`attachments/${attachment.id}`] = await readFile(
        join(config.UPLOAD_DIR, attachment.id),
      );
    }
    const buffer = await new Promise<Uint8Array>((resolve, reject) =>
      zip(files, { level: 6 }, (error, data) => (error ? reject(error) : resolve(data))),
    );
    return reply
      .type('application/zip')
      .header('Content-Disposition', 'attachment; filename="quickslate.zip"')
      .send(Buffer.from(buffer));
  });

  app.post('/api/import', async (request) => {
    const file = await request.file();
    if (!file) throw new HttpError(400, 'fileMissing');
    const data = await file.toBuffer();
    const files: Record<string, Uint8Array> = file.filename.toLowerCase().endsWith('.zip')
      ? unpackArchive(data)
      : { [safeName(file.filename)]: data };
    const manifestFile = files['quickslate.json'];
    const written: string[] = [];
    try {
      return await transaction(db, async (client) => {
        if (manifestFile) {
          const manifest = workspaceSchema.parse(JSON.parse(strFromU8(manifestFile)) as unknown);
          const folderIds = new Map(manifest.folders.map((folder) => [folder.id, randomUUID()]));
          const notes = manifest.notes.filter(
            (note) => note.kind !== 'scratchpad' || note.title.trim() || note.content.trim(),
          );
          const noteIds = new Map(notes.map((note) => [note.id, randomUUID()]));
          const newAttachmentIds = new Map(
            manifest.attachments.map((attachment) => [attachment.id, randomUUID()]),
          );
          const remaining = [...manifest.folders];
          const inserted = new Set<string>();
          while (remaining.length) {
            const index = remaining.findIndex(
              (folder) => !folder.parentId || inserted.has(folder.parentId),
            );
            if (index < 0) throw new HttpError(400, 'invalidArchive');
            const folder = remaining.splice(index, 1)[0];
            if (!folder) throw new HttpError(400, 'invalidArchive');
            await client.query(
              'INSERT INTO folders(id,user_id,name,parent_id,position,deleted_at) VALUES($1,$2,$3,$4,$5,$6)',
              [
                folderIds.get(folder.id),
                request.userId,
                folder.name,
                folder.parentId ? folderIds.get(folder.parentId) : null,
                folder.position,
                folder.deletedAt,
              ],
            );
            inserted.add(folder.id);
          }
          for (const note of notes) {
            if (note.folderId && !folderIds.has(note.folderId))
              throw new HttpError(400, 'invalidArchive');
            const content = replaceAttachmentReferences(note.content, (id) =>
              attachmentPath(newAttachmentIds.get(id) ?? id),
            );
            await client.query(
              'INSERT INTO notes(id,user_id,title,content,folder_id,tags,pinned_at,archived_at,deleted_at,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
              [
                noteIds.get(note.id),
                request.userId,
                note.kind === 'scratchpad' && !note.title.trim() ? 'Scratchpad' : note.title,
                content,
                note.folderId ? folderIds.get(note.folderId) : null,
                note.tags,
                note.pinnedAt,
                note.archivedAt,
                note.deletedAt,
                note.createdAt,
                note.updatedAt,
              ],
            );
            for (const tag of note.tags)
              await client.query(
                'INSERT INTO tags(user_id,name) VALUES($1,$2) ON CONFLICT DO NOTHING',
                [request.userId, tag],
              );
          }
          for (const attachment of manifest.attachments) {
            const bytes = files[`attachments/${attachment.id}`];
            const id = newAttachmentIds.get(attachment.id);
            if (
              !bytes ||
              !id ||
              bytes.length !== attachment.size ||
              createHash('sha256').update(bytes).digest('hex') !== attachment.checksum
            )
              throw new HttpError(400, 'invalidArchive');
            const path = join(config.UPLOAD_DIR, id);
            await writeFile(path, bytes, { flag: 'wx' });
            written.push(path);
            await client.query(
              'INSERT INTO attachments(id,user_id,note_id,name,mime,size,checksum,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
              [
                id,
                request.userId,
                attachment.noteId ? (noteIds.get(attachment.noteId) ?? null) : null,
                attachment.name,
                attachment.mime,
                attachment.size,
                attachment.checksum,
                attachment.createdAt,
              ],
            );
            for (const note of notes.filter(
              (note) =>
                note.id === attachment.noteId ||
                attachmentIds(note.content).includes(attachment.id),
            ))
              await client.query(
                'INSERT INTO attachment_links(note_id,attachment_id) VALUES($1,$2)',
                [noteIds.get(note.id), id],
              );
          }
          return { count: notes.length };
        }
        const keep = keepNotes(files);
        if (keep.length) {
          for (const note of keep) {
            const id = randomUUID();
            const stored = note.attachments.flatMap((path) => {
              const bytes = files[path];
              return bytes
                ? [
                    {
                      id: randomUUID(),
                      name: safeName(path.split('/').pop() ?? 'attachment'),
                      bytes,
                    },
                  ]
                : [];
            });
            const content = stored.reduce(
              (value, file) => `${value}\n\n![${file.name}](${attachmentPath(file.id)})\n`,
              note.content,
            );
            await client.query(
              'INSERT INTO notes(id,user_id,title,content,tags,pinned_at,archived_at,deleted_at,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
              [
                id,
                request.userId,
                note.title,
                content,
                note.tags,
                note.pinnedAt,
                note.archivedAt,
                note.deletedAt,
                note.createdAt,
                note.updatedAt,
              ],
            );
            for (const tag of note.tags)
              await client.query(
                'INSERT INTO tags(user_id,name) VALUES($1,$2) ON CONFLICT DO NOTHING',
                [request.userId, tag],
              );
            for (const file of stored) {
              const target = join(config.UPLOAD_DIR, file.id);
              await writeFile(target, file.bytes, { flag: 'wx' });
              written.push(target);
              const detected = await fileTypeFromBuffer(file.bytes);
              await client.query(
                'INSERT INTO attachments(id,user_id,note_id,name,mime,size,checksum) VALUES($1,$2,$3,$4,$5,$6,$7)',
                [
                  file.id,
                  request.userId,
                  id,
                  file.name,
                  detected?.mime ?? 'application/octet-stream',
                  file.bytes.length,
                  createHash('sha256').update(file.bytes).digest('hex'),
                ],
              );
              await client.query(
                'INSERT INTO attachment_links(note_id,attachment_id) VALUES($1,$2)',
                [id, file.id],
              );
            }
          }
          return { count: keep.length };
        }
        const folderIds = new Map<string, string>();
        let count = 0;
        for (const [path, bytes] of Object.entries(files)) {
          if (!path.toLowerCase().endsWith('.md')) continue;
          if (bytes.length > 2_000_000) throw new HttpError(413, 'fileTooLarge');
          const parts = path.split('/').filter(Boolean);
          const filename = parts.pop() ?? 'Untitled.md';
          let parent: string | null = null;
          let prefix = '';
          for (const part of parts) {
            prefix += `/${part}`;
            let id = folderIds.get(prefix);
            if (!id) {
              id = randomUUID();
              await client.query(
                'INSERT INTO folders(id,user_id,name,parent_id) VALUES($1,$2,$3,$4)',
                [id, request.userId, part.slice(0, limits.folderName), parent],
              );
              folderIds.set(prefix, id);
            }
            parent = id;
          }
          await client.query(
            'INSERT INTO notes(id,user_id,title,content,folder_id) VALUES($1,$2,$3,$4,$5)',
            [
              randomUUID(),
              request.userId,
              filename.replace(/\.md$/i, '').slice(0, limits.title),
              strFromU8(bytes),
              parent,
            ],
          );
          count++;
        }
        if (!count) throw new HttpError(400, 'invalidArchive');
        return { count };
      });
    } catch (error) {
      await Promise.all(written.map((path) => unlink(path).catch(() => undefined)));
      throw error;
    }
  });
}
