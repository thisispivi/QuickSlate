import { randomUUID } from 'node:crypto';
import { Unzip, UnzipInflate, zip, strToU8, strFromU8 } from 'fflate';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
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
import { importKeep } from './keep-import.js';
import {
  openAttachment,
  removeAttachmentFiles,
  sha256,
  readUpload,
  storeAttachment,
} from './attachments.js';
import { noteColumns, folderColumns, attachmentColumns } from './sql-columns.js';
import { HttpError } from './http-error.js';
import { ancestors, descendants } from '../shared/folders.js';
import { ensureTags, linkAttachments } from './note-service.js';
import { syncInlineTags } from '../shared/inline-tags.js';
import { limits } from '../shared/contracts.js';

const MAX_ARCHIVE_BYTES = 250 * 1024 * 1024;
const safeName = (name: string) =>
  name
    .split('')
    .filter((character) => character.charCodeAt(0) >= 32)
    .join('')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/^\.+|(?<!\.)\.+$/g, '')
    .slice(0, 100) || 'Untitled';

/** One import inside its transaction; `written` collects stored attachment ids for cleanup. */
export interface ImportRun {
  client: PoolClient;
  userId: string;
  files: Record<string, Uint8Array>;
  written: string[];
  uploadDir: string;
}

/**
 * Unpacks a ZIP upload, rejecting it with `invalidArchive` when an entry escapes the archive
 * root, there are more than 20,000 entries, or the bytes actually inflated pass `limit`. Sizes
 * declared in the archive are not trusted. Check actual output after each bounded input chunk
 * and discard the chunk that crosses the limit.
 */
export function unpackArchive(data: Uint8Array, limit = MAX_ARCHIVE_BYTES) {
  const invalid = () => new HttpError(400, 'invalidArchive');
  const files: Record<string, Uint8Array> = {};
  let total = 0;
  let count = 0;
  const unzip = new Unzip((entry) => {
    count++;
    if (
      count > 20_000 ||
      /(^|[\\/])\.\.([\\/]|$)/.test(entry.name) ||
      /^(?:[\\/]|[A-Za-z]:)/.test(entry.name)
    )
      throw invalid();
    const chunks: Uint8Array[] = [];
    entry.ondata = (error, chunk, final) => {
      if (error) throw invalid();
      total += chunk.length;
      if (total > limit) throw invalid();
      chunks.push(chunk);
      if (final)
        files[entry.name.replaceAll('\\', '/')] =
          chunks.length === 1 ? chunk : Buffer.concat(chunks);
    };
    entry.start();
  });
  unzip.register(UnzipInflate);
  try {
    const chunkSize = 4096;
    for (let offset = 0; offset < data.length; offset += chunkSize) {
      const end = offset + chunkSize;
      unzip.push(data.subarray(offset, end), end >= data.length);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw invalid();
  }
  return files;
}

function parseManifest(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(strFromU8(bytes));
  } catch {
    throw new HttpError(400, 'invalidArchive');
  }
}

export function rewriteNoteAttachments(note: Pick<Note, 'content'>, path: (id: string) => string) {
  const ids = new Set<string>();
  const content = replaceAttachmentReferences(note.content, (id) => {
    ids.add(id);
    return path(id);
  });
  return { content, ids };
}

async function importWorkspace({ client, userId, files, written, uploadDir }: ImportRun) {
  const manifest = workspaceSchema.parse(
    parseManifest(files['quickslate.json'] ?? new Uint8Array()),
  );
  for (const entries of [manifest.notes, manifest.folders, manifest.attachments]) {
    if (new Set(entries.map((entry) => entry.id.toLowerCase())).size !== entries.length)
      throw new HttpError(400, 'invalidArchive');
  }
  const links = new Map<string, Set<string>>();
  const folderIds = new Map(manifest.folders.map((folder) => [folder.id, randomUUID()]));
  const notes = manifest.notes.filter(
    (note) => note.kind !== 'scratchpad' || note.title.trim() || note.content.trim(),
  );
  const noteIds = new Map(notes.map((note) => [note.id, randomUUID()]));
  const newAttachmentIds = new Map(
    manifest.attachments.map((attachment) => [attachment.id.toLowerCase(), randomUUID()]),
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
        userId,
        folder.name,
        folder.parentId ? folderIds.get(folder.parentId) : null,
        folder.position,
        folder.deletedAt,
      ],
    );
    inserted.add(folder.id);
  }
  for (const note of notes) {
    if (note.folderId && !folderIds.has(note.folderId)) throw new HttpError(400, 'invalidArchive');
    const id = noteIds.get(note.id);
    if (!id) throw new HttpError(400, 'invalidArchive');
    const { content, ids } = rewriteNoteAttachments(note, (file) =>
      attachmentPath(newAttachmentIds.get(file) ?? file),
    );
    const existing: string[] = [];
    for (const file of ids) {
      if (!newAttachmentIds.has(file)) {
        existing.push(file);
        continue;
      }
      const linked = links.get(file) ?? new Set<string>();
      linked.add(id);
      links.set(file, linked);
    }
    const tags = syncInlineTags('', content, note.tags);
    await client.query(
      'INSERT INTO notes(id,user_id,title,content,folder_id,tags,pinned_at,archived_at,deleted_at,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [
        id,
        userId,
        note.kind === 'scratchpad' && !note.title.trim() ? 'Scratchpad' : note.title,
        content,
        note.folderId ? folderIds.get(note.folderId) : null,
        tags,
        note.pinnedAt,
        note.archivedAt,
        note.deletedAt,
        note.createdAt,
        note.updatedAt,
      ],
    );
    await linkAttachments(client, userId, id, existing);
    await ensureTags(client, userId, tags);
  }
  for (const attachment of manifest.attachments) {
    const bytes = files[`attachments/${attachment.id}`];
    const key = attachment.id.toLowerCase();
    const id = newAttachmentIds.get(key);
    const noteId = attachment.noteId ? (noteIds.get(attachment.noteId) ?? null) : null;
    const linked = links.get(key) ?? new Set<string>();
    if (noteId) linked.add(noteId);
    if (!bytes || !id || bytes.length !== attachment.size || sha256(bytes) !== attachment.checksum)
      throw new HttpError(400, 'invalidArchive');
    await storeAttachment(client, uploadDir, written, {
      id,
      userId,
      noteId,
      links: [...linked],
      name: attachment.name,
      bytes,
      createdAt: attachment.createdAt,
    });
  }
  return { count: notes.length };
}

async function importMarkdown({ client, userId, files }: ImportRun) {
  const folderIds = new Map<string, string>();
  let count = 0;
  for (const [path, bytes] of Object.entries(files)) {
    if (!path.toLowerCase().endsWith('.md')) continue;
    if (bytes.length > limits.content) throw new HttpError(413, 'fileTooLarge');
    const parts = path.split('/').filter(Boolean);
    const filename = parts.pop() ?? 'Untitled.md';
    let parent: string | null = null;
    let prefix = '';
    for (const part of parts) {
      prefix += `/${part}`;
      let id = folderIds.get(prefix);
      if (!id) {
        id = randomUUID();
        await client.query('INSERT INTO folders(id,user_id,name,parent_id) VALUES($1,$2,$3,$4)', [
          id,
          userId,
          part.slice(0, limits.folderName),
          parent,
        ]);
        folderIds.set(prefix, id);
      }
      parent = id;
    }
    const id = randomUUID();
    const content = strFromU8(bytes);
    const tags = syncInlineTags('', content, []);
    await client.query(
      'INSERT INTO notes(id,user_id,title,content,folder_id,tags) VALUES($1,$2,$3,$4,$5,$6)',
      [id, userId, filename.replace(/\.md$/i, '').slice(0, limits.title), content, parent, tags],
    );
    await ensureTags(client, userId, tags);
    await linkAttachments(client, userId, id, attachmentIds(content));
    count++;
  }
  if (!count) throw new HttpError(400, 'invalidArchive');
  return { count };
}

export function transferRoutes(app: FastifyInstance, db: Database, config: Config) {
  app.get('/api/export', async (request, reply) => {
    const query = z.object({ folder: uuid.optional() }).parse(request.query);
    const snapshot = await transaction(db, async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const folders = await client.query<Folder>(
        `SELECT ${folderColumns} FROM folders WHERE user_id=$1`,
        [request.userId],
      );
      const selected = query.folder ? descendants(query.folder.toLowerCase(), folders.rows) : null;
      const params = [request.userId, selected ? [...selected] : null];
      const scope = 'user_id=$1 AND ($2::uuid[] IS NULL OR folder_id=ANY($2::uuid[]))';
      const size = await client.query<{ too_large: boolean }>(
        `SELECT sum(octet_length(content))>$3 AS too_large FROM notes WHERE ${scope}`,
        [...params, MAX_ARCHIVE_BYTES],
      );
      if (size.rows[0]?.too_large) throw new HttpError(413, 'exportTooLarge');
      const notes = await client.query<Note>(
        `SELECT ${noteColumns} FROM notes WHERE ${scope} ORDER BY created_at`,
        params,
      );
      const attachments = await client.query<Attachment>(
        `SELECT ${attachmentColumns} FROM attachments WHERE user_id=$1`,
        [request.userId],
      );
      const included = selected
        ? folders.rows
            .filter((folder) => selected.has(folder.id))
            .map((folder) => ({
              ...folder,
              parentId: folder.parentId && selected.has(folder.parentId) ? folder.parentId : null,
            }))
        : folders.rows;
      return { notes: notes.rows, folders: included, attachments: attachments.rows };
    });
    const noteIds = new Set(snapshot.notes.map((note) => note.id));
    const referenced = new Set<string>();
    const files: Record<string, Uint8Array> = {};
    const folderPath = (id: string | null): string =>
      ancestors(id, snapshot.folders)
        .reverse()
        .map((folder) => `${safeName(folder.name)}-${folder.id.slice(0, 8)}`)
        .join('/') || 'Inbox';
    const attachments: Attachment[] = [];
    const missingAttachments: Attachment[] = [];
    const manifest = {
      format: 'quickslate',
      version: 1,
      exportedAt: new Date().toISOString(),
      ...snapshot,
      attachments,
      missingAttachments,
    };
    let size = 0;
    for (const note of snapshot.notes) {
      const path = `${folderPath(note.folderId)}/${safeName(noteTitle(note, 'Untitled'))}-${note.id.slice(0, 8)}.md`;
      const prefix = '../'.repeat(path.split('/').length - 1);
      const { content, ids } = rewriteNoteAttachments(note, (id) => `${prefix}attachments/${id}`);
      for (const id of ids) referenced.add(id);
      files[path] = strToU8(content);
      size += files[path].length;
      if (size > MAX_ARCHIVE_BYTES) throw new HttpError(413, 'exportTooLarge');
    }
    for (const attachment of snapshot.attachments) {
      if (
        query.folder &&
        !(attachment.noteId && noteIds.has(attachment.noteId)) &&
        !referenced.has(attachment.id)
      )
        continue;
      const file = await openAttachment(config.UPLOAD_DIR, attachment.id);
      if (!file) {
        missingAttachments.push(attachment);
        continue;
      }
      try {
        size += attachment.size;
        if (size > MAX_ARCHIVE_BYTES) throw new HttpError(413, 'exportTooLarge');
        files[`attachments/${attachment.id}`] = await file.readFile();
        attachments.push(attachment);
      } finally {
        await file.close();
      }
    }
    files['quickslate.json'] = strToU8(JSON.stringify(manifest, null, 2));
    if (size + files['quickslate.json'].length > MAX_ARCHIVE_BYTES)
      throw new HttpError(413, 'exportTooLarge');
    const buffer = await new Promise<Uint8Array>((resolve, reject) =>
      zip(files, { level: 6 }, (error, data) => (error ? reject(error) : resolve(data))),
    );
    return reply
      .type('application/zip')
      .header('Content-Disposition', 'attachment; filename="quickslate.zip"')
      .send(Buffer.from(buffer));
  });

  app.post('/api/import', async (request) => {
    const { filename, data } = await readUpload(request);
    const files: Record<string, Uint8Array> = filename.toLowerCase().endsWith('.zip')
      ? unpackArchive(data)
      : { [safeName(filename)]: data };
    const written: string[] = [];
    try {
      return await transaction(db, async (client) => {
        const run = {
          client,
          userId: request.userId,
          files,
          written,
          uploadDir: config.UPLOAD_DIR,
        };
        if (files['quickslate.json']) return importWorkspace(run);
        const keep = await importKeep(run, MAX_ARCHIVE_BYTES);
        return keep.count ? keep : importMarkdown(run);
      });
    } catch (error) {
      await removeAttachmentFiles(config.UPLOAD_DIR, written);
      throw error;
    }
  });
}
