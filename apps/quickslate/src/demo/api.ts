import { z } from 'zod';
import {
  folderSchema,
  blankNote,
  saveNoteSchema,
  noteTitle,
  noteExcerpt,
  limits,
  tagColourSchema,
  attachmentIds,
} from '../shared/contracts';
import type { Note, Folder, SaveResult } from '../shared/contracts';
import { renameTag, syncInlineTags } from '../shared/inline-tags';
import type { DemoWorkspace } from './seed';
import {
  exportWorkspace,
  importWorkspace,
  uploadAttachment,
  attachmentResponse,
  attachmentMetadata,
} from './transfer';

const now = () => new Date().toISOString();
const ok = () => Response.json({ ok: true });
const fail = (status: number, error: string) => Response.json({ error }, { status });

function descendants(folders: Folder[], id: string) {
  const ids = new Set([id]);
  for (let i = 0; i < folders.length; i++) {
    for (const folder of folders)
      if (folder.parentId && ids.has(folder.parentId)) ids.add(folder.id);
  }
  return ids;
}

function recordRevision(workspace: DemoWorkspace, note: Note) {
  workspace.revisions.unshift({
    id: crypto.randomUUID(),
    noteId: note.id,
    title: note.title,
    content: note.content,
    version: note.version,
    createdAt: now(),
  });
}

function updateNote(
  workspace: DemoWorkspace,
  note: Note,
  changes: Partial<Note>,
  checkpoint = false,
) {
  if (
    (changes.content !== undefined && changes.content !== note.content) ||
    (changes.title !== undefined && changes.title !== note.title)
  ) {
    const latest = workspace.revisions.find((r) => r.noteId === note.id);
    if (checkpoint || !latest || Date.now() - Date.parse(latest.createdAt) >= 600_000)
      recordRevision(workspace, note);
  }
  Object.assign(note, changes, { version: note.version + 1, updatedAt: now() });
}

function list(workspace: DemoWorkspace, query: URLSearchParams) {
  const view = query.get('view') ?? 'all';
  const raw = query.get('q') ?? '';
  const scoped = !raw.trim() || query.get('scope') === 'view';
  const trash = view === 'trash' || raw.includes('is:trash');
  const archived = view === 'archive' || raw.includes('is:archived');
  const folderId = query.get('folder');
  const nested = folderId && raw ? descendants(workspace.folders, folderId) : null;
  const tagMatches = (note: Note, name: string) =>
    note.tags.some(
      (tag) =>
        tag.toLowerCase() === name.toLowerCase() ||
        tag.toLowerCase().startsWith(name.toLowerCase() + '/'),
    );
  const filters = [...raw.matchAll(/(?:^|\s)(folder|tag|before|after):("[^"]+"|\S+)/g)];
  const terms = raw
    .replace(/(?:^|\s)(folder|tag|before|after):("[^"]+"|\S+)/g, '')
    .replace(/is:(pinned|archived|trash)/g, '')
    .trim()
    .toLowerCase();
  const notes = workspace.notes.filter((note) => {
    if (Boolean(note.deletedAt) !== trash || (!trash && Boolean(note.archivedAt) !== archived))
      return false;
    if (scoped && view === 'inbox' && note.folderId !== null) return false;
    if (((scoped && view === 'pinned') || raw.includes('is:pinned')) && !note.pinnedAt)
      return false;
    if (
      scoped &&
      folderId &&
      !(nested ? note.folderId && nested.has(note.folderId) : note.folderId === folderId)
    )
      return false;
    if (!query.getAll('tag').every((tag) => tagMatches(note, tag))) return false;
    const folder = workspace.folders.find((f) => f.id === note.folderId);
    for (const [, key, value] of filters) {
      const term = (value ?? '').replace(/^"|"$/g, '').toLowerCase();
      if (key === 'folder' && folder?.name.toLowerCase() !== term) return false;
      if (key === 'tag' && !tagMatches(note, term)) return false;
      if (key === 'before' && note.updatedAt >= term) return false;
      if (key === 'after' && note.updatedAt <= term) return false;
    }
    return (
      !terms ||
      [note.title, note.content, note.tags.join(' '), folder?.name ?? '']
        .join(' ')
        .toLowerCase()
        .includes(terms)
    );
  });
  const sort = query.get('sort');
  notes.sort((a, b) =>
    sort === 'name'
      ? noteTitle(a, 'Untitled').localeCompare(noteTitle(b, 'Untitled'))
      : sort === 'created'
        ? b.createdAt.localeCompare(a.createdAt)
        : b.updatedAt.localeCompare(a.updatedAt),
  );
  const offset = Math.max(0, Number(query.get('offset')) || 0);
  return {
    notes: notes.slice(offset, offset + 50).map(({ content, ...note }) => ({
      ...note,
      excerpt: noteExcerpt({ ...note, content }, 'Untitled').slice(0, limits.excerpt),
    })),
    next: notes.length > offset + 50 ? offset + 50 : null,
  };
}

function bootstrap(workspace: DemoWorkspace) {
  const noteCounts: Record<string, number> = {};
  const tagCounts: Record<string, number> = {};
  for (const note of workspace.notes.filter((n) => !n.deletedAt)) {
    if (note.folderId && !note.archivedAt)
      noteCounts[note.folderId] = (noteCounts[note.folderId] ?? 0) + 1;
    for (const tag of note.tags) tagCounts[tag] = (tagCounts[tag] ?? 0) + 1;
  }
  return {
    user: workspace.user,
    folders: workspace.folders,
    tags: [...new Set([...Object.keys(tagCounts), ...Object.keys(workspace.colours)])].sort(),
    noteCounts,
    tagCounts,
    tagColours: workspace.colours,
  };
}

async function noteRoute(
  workspace: DemoWorkspace,
  request: Request,
  id: string,
  sub: string | undefined,
  query: URLSearchParams,
) {
  const note = workspace.notes.find((n) => n.id === id);
  if (sub === 'attachments') {
    if (!note) return fail(404, 'notFound');
    if (request.method === 'POST')
      return Response.json(await uploadAttachment(workspace, note.id, request));
    return Response.json(
      workspace.attachments
        .filter((a) => a.noteId === id || attachmentIds(note.content).includes(a.id))
        .map(attachmentMetadata),
    );
  }
  if (sub === 'revisions') {
    const offset = Number(query.get('offset')) || 0;
    return Response.json(
      workspace.revisions.filter((r) => r.noteId === id).slice(offset, offset + 30),
    );
  }
  if (request.method === 'PUT') {
    const { baseVersion, mutationId, checkpoint, ...fields } = saveNoteSchema.parse(
      await request.json(),
    );
    const previous = workspace.mutations[mutationId];
    if (previous) return Response.json(previous);
    let result: SaveResult;
    if (!note || note.version !== baseVersion) {
      const created = {
        ...blankNote(),
        id: note ? crypto.randomUUID() : id,
        ...fields,
        version: 1,
        tags: syncInlineTags('', fields.content, fields.tags),
      };
      workspace.notes.push(created);
      result = note ? { note, conflict: created } : { note: created, conflict: null };
    } else {
      updateNote(
        workspace,
        note,
        { ...fields, tags: syncInlineTags(note.content, fields.content, fields.tags) },
        checkpoint,
      );
      result = { note, conflict: null };
    }
    workspace.mutations[mutationId] = structuredClone(result);
    return Response.json(result);
  }
  if (!note) return fail(404, 'notFound');
  if (request.method === 'DELETE') {
    const input = z
      .object({ confirmation: z.literal('DELETE'), version: z.number() })
      .parse(await request.json());
    if (!note.deletedAt) return fail(400, 'trashOnly');
    if (note.version !== input.version) return fail(409, 'versionConflict');
    purgeNotes(workspace, new Set([id]));
    return ok();
  }
  return Response.json(note);
}

function purgeNotes(workspace: DemoWorkspace, ids: Set<string>) {
  workspace.notes = workspace.notes.filter((note) => !ids.has(note.id));
  workspace.revisions = workspace.revisions.filter((revision) => !ids.has(revision.noteId));
  workspace.attachments = workspace.attachments.filter(
    (attachment) =>
      !attachment.noteId ||
      !ids.has(attachment.noteId) ||
      workspace.notes.some((note) => attachmentIds(note.content).includes(attachment.id)),
  );
  workspace.mutations = {};
}

async function folderRoute(
  workspace: DemoWorkspace,
  request: Request,
  id: string | undefined,
  sub: string | undefined,
) {
  const folder = workspace.folders.find((f) => f.id === id);
  if (request.method === 'PUT' && id) {
    const next = folderSchema.parse({ ...(await request.json()), id });
    if (next.parentId && descendants(workspace.folders, id).has(next.parentId))
      return fail(400, 'invalidParent');
    if (folder) Object.assign(folder, next);
    else workspace.folders.push(next);
    if (next.deletedAt) {
      const ids = descendants(workspace.folders, id);
      for (const f of workspace.folders) if (ids.has(f.id)) f.deletedAt = next.deletedAt;
      for (const note of workspace.notes)
        if (note.folderId && ids.has(note.folderId) && !note.deletedAt)
          updateNote(workspace, note, { deletedAt: next.deletedAt });
    }
    return Response.json(next);
  }
  if (sub === 'move' && folder) {
    const { parentId, index } = z
      .object({ parentId: z.uuid().nullable(), index: z.number().int().nonnegative() })
      .parse(await request.json());
    if (parentId && descendants(workspace.folders, folder.id).has(parentId))
      return fail(400, 'invalidParent');
    const siblings = workspace.folders
      .filter((f) => f.id !== folder.id && !f.deletedAt && f.parentId === parentId)
      .sort((a, b) => a.position - b.position);
    siblings.splice(index, 0, folder);
    siblings.forEach((f, position) => Object.assign(f, { parentId, position }));
    return ok();
  }
  if (sub === 'restore' && folder) {
    const ids = descendants(workspace.folders, folder.id);
    const deletedAt = folder.deletedAt;
    if (workspace.folders.find((f) => f.id === folder.parentId)?.deletedAt) folder.parentId = null;
    for (const f of workspace.folders)
      if (ids.has(f.id) && f.deletedAt === deletedAt) f.deletedAt = null;
    for (const note of workspace.notes)
      if (note.folderId && ids.has(note.folderId) && note.deletedAt === deletedAt)
        updateNote(workspace, note, { deletedAt: null });
    return ok();
  }
  if (!id && request.method === 'POST') {
    const { name } = z
      .object({ name: z.string().trim().min(1).max(limits.folderName) })
      .parse(await request.json());
    const created = {
      id: crypto.randomUUID(),
      name,
      parentId: null,
      deletedAt: null,
      position: workspace.folders.length,
    };
    workspace.folders.push(created);
    return Response.json(created);
  }
  return fail(404, 'notFound');
}

async function tagRoute(workspace: DemoWorkspace, request: Request, sub: string | undefined) {
  if (sub === 'colour') {
    const { name, colour } = z
      .object({ name: z.string(), colour: tagColourSchema.nullable() })
      .parse(await request.json());
    if (colour) workspace.colours[name] = colour;
    else delete workspace.colours[name];
    return ok();
  }
  if (sub === 'restore') {
    const input = z
      .object({
        name: z.string(),
        colour: tagColourSchema.nullable(),
        notes: z.array(
          z.object({
            id: z.uuid(),
            version: z.number(),
            tags: z.array(z.string()),
            content: z.string(),
          }),
        ),
      })
      .parse(await request.json());
    if (input.colour) workspace.colours[input.name] = input.colour;
    const ids: string[] = [];
    for (const entry of input.notes) {
      const note = workspace.notes.find((n) => n.id === entry.id && n.version === entry.version);
      if (note) {
        updateNote(workspace, note, { tags: entry.tags, content: entry.content }, true);
        ids.push(note.id);
      }
    }
    return Response.json({ ids });
  }
  const input = z
    .object({ name: z.string(), replacement: z.string().optional() })
    .parse(await request.json());
  const colour = workspace.colours[input.name] ?? null;
  const replacement = request.method === 'PATCH' ? (input.replacement ?? input.name) : null;
  const changed = [];
  for (const note of workspace.notes) {
    const next = renameTag(note, input.name, replacement);
    if (next.content === note.content && JSON.stringify(next.tags) === JSON.stringify(note.tags))
      continue;
    const before = {
      id: note.id,
      tags: [...note.tags],
      content: note.content,
      version: note.version + 1,
    };
    updateNote(workspace, note, next, true);
    changed.push(before);
  }
  for (const key of Object.keys(workspace.colours)) {
    if (key === input.name || (replacement && key.startsWith(input.name + '/'))) {
      const value = workspace.colours[key];
      delete workspace.colours[key];
      if (replacement && value)
        workspace.colours[replacement + key.slice(input.name.length)] = value;
    }
  }
  return Response.json(
    replacement
      ? { ids: changed.map((entry) => entry.id) }
      : { name: input.name, colour, notes: changed },
  );
}

export async function demoApi(workspace: DemoWorkspace, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const [, , route, id, sub] = url.pathname.split('/');
  try {
    switch (route) {
      case 'bootstrap':
        return Response.json(bootstrap(workspace));
      case 'notes':
        if (id === 'tree') {
          const lists = Object.fromEntries(
            url.searchParams
              .getAll('folder')
              .map((folder) => [
                folder,
                list(workspace, new URLSearchParams({ folder, sort: 'name' })),
              ]),
          );
          if (url.searchParams.get('inbox') === 'true')
            lists.inbox = list(workspace, new URLSearchParams({ view: 'inbox', sort: 'name' }));
          return Response.json(lists);
        }
        return id
          ? await noteRoute(workspace, request, id, sub, url.searchParams)
          : Response.json(list(workspace, url.searchParams));
      case 'folders':
        return await folderRoute(workspace, request, id, sub);
      case 'tags':
        return await tagRoute(workspace, request, id);
      case 'trash': {
        z.object({ confirmation: z.literal('DELETE') }).parse(await request.json());
        const ids = new Set(
          workspace.notes.filter((note) => note.deletedAt).map((note) => note.id),
        );
        purgeNotes(workspace, ids);
        const folders = new Set(workspace.folders.filter((f) => f.deletedAt).map((f) => f.id));
        workspace.folders = workspace.folders.filter((f) => !folders.has(f.id));
        for (const note of workspace.notes)
          if (note.folderId && folders.has(note.folderId))
            updateNote(workspace, note, { folderId: null });
        for (const folder of workspace.folders)
          if (folder.parentId && folders.has(folder.parentId)) folder.parentId = null;
        return Response.json({ ids: [...ids] });
      }
      case 'attachments': {
        const attachment = workspace.attachments.find((a) => a.id === id);
        if (!attachment) return fail(404, 'notFound');
        if (request.method === 'DELETE') {
          if (workspace.notes.some((note) => attachmentIds(note.content).includes(attachment.id)))
            return fail(409, 'attachmentInUse');
          workspace.attachments = workspace.attachments.filter((a) => a.id !== id);
          return ok();
        }
        return attachmentResponse(attachment);
      }
      case 'export':
        return await exportWorkspace(workspace, url.searchParams.get('folder'));
      case 'import':
        return Response.json({ count: await importWorkspace(workspace, request) });
      default:
        return fail(404, 'notFound');
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'fileMissing') return fail(400, 'fileMissing');
    if (error instanceof Error && error.message === 'fileTooLarge')
      return fail(413, 'fileTooLarge');
    if (error instanceof z.ZodError) return fail(400, 'invalidInput');
    return fail(400, 'invalidArchive');
  }
}
