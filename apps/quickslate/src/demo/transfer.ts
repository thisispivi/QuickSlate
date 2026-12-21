import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate';
import {
  blankNote,
  workspaceSchema,
  attachmentPath,
  attachmentIds,
  replaceAttachmentReferences,
  noteTitle,
  limits,
} from '../shared/contracts';
import { syncInlineTags } from '../shared/inline-tags';
import { keepNotes } from '../shared/keep-notes';
import type { DemoWorkspace, DemoAttachment } from './seed';

const maxBytes = 25 * 1024 * 1024;
const safeName = (name: string) =>
  name
    .replace(/[\\/:*?"<>|]/g, '_')
    .split('')
    .filter((c) => c.charCodeAt(0) >= 32)
    .join('')
    .slice(0, 180) || 'Untitled';

async function fileFrom(request: Request) {
  const file = (await request.formData()).get('file');
  if (!(file instanceof File)) throw new Error('fileMissing');
  if (file.size > maxBytes) throw new Error('fileTooLarge');
  return file;
}

async function makeAttachment(
  name: string,
  noteId: string | null,
  data: Blob,
): Promise<DemoAttachment> {
  const bytes = await data.arrayBuffer();
  const checksum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  const header = new Uint8Array(bytes.slice(0, 16));
  const signature = (length: number) => String.fromCharCode(...header.slice(0, length));
  const mime =
    header[0] === 0xff && header[1] === 0xd8
      ? 'image/jpeg'
      : header[0] === 0x89 && signature(4).slice(1) === 'PNG'
        ? 'image/png'
        : signature(3) === 'GIF'
          ? 'image/gif'
          : signature(4) === 'RIFF' && signature(12).slice(8) === 'WEBP'
            ? 'image/webp'
            : signature(12).slice(4) === 'ftypavif'
              ? 'image/avif'
              : 'application/octet-stream';
  return {
    id: crypto.randomUUID(),
    name: safeName(name),
    noteId,
    data,
    mime,
    size: data.size,
    checksum,
    createdAt: new Date().toISOString(),
  };
}

export async function uploadAttachment(workspace: DemoWorkspace, noteId: string, request: Request) {
  const file = await fileFrom(request);
  const attachment = await makeAttachment(file.name, noteId, file);
  workspace.attachments.push(attachment);
  return attachmentMetadata(attachment);
}

export function attachmentMetadata({
  id,
  noteId,
  name,
  mime,
  size,
  checksum,
  createdAt,
}: DemoAttachment) {
  return { id, noteId, name, mime, size, checksum, createdAt };
}

export function attachmentResponse(attachment: DemoAttachment) {
  const inline = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'].includes(
    attachment.mime,
  );
  return new Response(attachment.data, {
    headers: {
      'Content-Type': inline ? attachment.mime : 'application/octet-stream',
      'Content-Disposition':
        (inline ? 'inline' : 'attachment') +
        "; filename*=UTF-8''" +
        encodeURIComponent(attachment.name),
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function exportWorkspace(workspace: DemoWorkspace, folderId: string | null) {
  const folderIds = new Set(folderId ? [folderId] : workspace.folders.map((f) => f.id));
  for (let i = 0; i < workspace.folders.length; i++)
    for (const f of workspace.folders)
      if (f.parentId && folderIds.has(f.parentId)) folderIds.add(f.id);
  const folders = workspace.folders
    .filter((f) => folderIds.has(f.id))
    .map((f) => ({ ...f, parentId: f.parentId && folderIds.has(f.parentId) ? f.parentId : null }));
  const notes = workspace.notes.filter(
    (n) => !folderId || (n.folderId && folderIds.has(n.folderId)),
  );
  const attachmentSet = new Set(notes.flatMap((note) => attachmentIds(note.content)));
  const attachments = workspace.attachments.filter(
    (a) => !folderId || notes.some((n) => n.id === a.noteId) || attachmentSet.has(a.id),
  );
  const manifest = {
    format: 'quickslate',
    version: 1,
    exportedAt: new Date().toISOString(),
    folders,
    notes,
    attachments: attachments.map(attachmentMetadata),
  };
  const entries: Record<string, Uint8Array> = {
    'quickslate.json': strToU8(JSON.stringify(manifest)),
  };
  for (const note of notes) {
    const folder = folders.find((f) => f.id === note.folderId);
    const path = folder ? safeName(folder.name) : 'Inbox';
    entries[
      path + '/' + safeName(noteTitle(note, 'Untitled')) + '-' + note.id.slice(0, 8) + '.md'
    ] = strToU8(replaceAttachmentReferences(note.content, (id) => '../attachments/' + id));
  }
  for (const file of attachments)
    entries['attachments/' + file.id] = new Uint8Array(await file.data.arrayBuffer());
  return new Response(new Uint8Array(zipSync(entries)), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="quickslate.zip"',
    },
  });
}

export async function importWorkspace(workspace: DemoWorkspace, request: Request) {
  const file = await fileFrom(request);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let total = 0;
  const entries = file.name.toLowerCase().endsWith('.zip')
    ? unzipSync(bytes, {
        filter: (entry) => {
          total += entry.originalSize;
          if (total > maxBytes * 4) throw Error('Archive too large');
          return !entry.name.endsWith('/') && !entry.name.split(/[\\/]/).includes('..');
        },
      })
    : { [file.name]: bytes };
  const files = Object.fromEntries(
    Object.entries(entries).map(([name, data]) => [name.replaceAll('\\', '/'), data]),
  );
  const manifest = files['quickslate.json'];
  if (manifest) {
    const snapshot = workspaceSchema.parse(JSON.parse(strFromU8(manifest)) as unknown);
    const folderIds = new Map(snapshot.folders.map((f) => [f.id, crypto.randomUUID()]));
    const noteIds = new Map(snapshot.notes.map((n) => [n.id, crypto.randomUUID()]));
    const attachments = new Map<string, DemoAttachment>();
    for (const meta of snapshot.attachments) {
      const data = files['attachments/' + meta.id];
      if (!data) throw Error('Missing attachment');
      const attachment = await makeAttachment(
        meta.name,
        meta.noteId ? (noteIds.get(meta.noteId) ?? null) : null,
        new Blob([new Uint8Array(data)]),
      );
      attachments.set(meta.id, attachment);
    }
    workspace.folders.push(
      ...snapshot.folders.map((f) => ({
        ...f,
        id: folderIds.get(f.id) ?? crypto.randomUUID(),
        parentId: f.parentId ? (folderIds.get(f.parentId) ?? null) : null,
      })),
    );
    workspace.notes.push(
      ...snapshot.notes.map((n) => ({
        ...n,
        id: noteIds.get(n.id) ?? crypto.randomUUID(),
        version: 1,
        folderId: n.folderId ? (folderIds.get(n.folderId) ?? null) : null,
        content: replaceAttachmentReferences(n.content, (id) =>
          attachmentPath(attachments.get(id)?.id ?? id),
        ),
      })),
    );
    workspace.attachments.push(...attachments.values());
    return snapshot.notes.length;
  }
  const keep = keepNotes(files);
  if (keep.length) {
    for (const entry of keep) {
      const { attachments, ...fields } = entry;
      const note = { ...blankNote(), ...fields, version: 1 };
      for (const path of attachments) {
        const data = files[path];
        if (!data) continue;
        const attachment = await makeAttachment(
          path.split('/').pop() ?? 'attachment',
          note.id,
          new Blob([new Uint8Array(data)]),
        );
        workspace.attachments.push(attachment);
        note.content += '\n\n![' + attachment.name + '](' + attachmentPath(attachment.id) + ')';
      }
      note.tags = syncInlineTags('', note.content, note.tags);
      workspace.notes.push(note);
    }
    return keep.length;
  }
  const folderPaths = new Map<string, string>();
  let count = 0;
  for (const [path, data] of Object.entries(files)) {
    if (!path.toLowerCase().endsWith('.md') || data.length > limits.content) continue;
    const parts = path.split('/');
    const name = parts.pop() ?? 'Untitled';
    let parentId = null;
    let key = '';
    for (const part of parts.filter(Boolean)) {
      key += '/' + part;
      let id = folderPaths.get(key);
      if (!id) {
        id = crypto.randomUUID();
        folderPaths.set(key, id);
        workspace.folders.push({
          id,
          name: part.slice(0, limits.folderName),
          parentId,
          deletedAt: null,
          position: workspace.folders.length,
        });
      }
      parentId = id;
    }
    const content = strFromU8(data);
    workspace.notes.push({
      ...blankNote(),
      title: name.slice(0, -3).slice(0, limits.title),
      content,
      version: 1,
      folderId: parentId,
      tags: syncInlineTags('', content, []),
    });
    count++;
  }
  if (!count) throw Error('No notes');
  return count;
}
