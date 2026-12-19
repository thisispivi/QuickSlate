import { z } from 'zod';
import type { NoteLocation } from './note-location';
import { limits } from '../../shared/contracts';

const urlSchema = z.object({
  view: z.enum(['inbox', 'pinned', 'recent', 'all', 'archive', 'trash']).catch('inbox'),
  folder: z.uuid().optional().catch(undefined),
  tags: z.array(z.string().min(1).max(limits.tag)).max(10).catch([]),
  note: z.uuid().optional().catch(undefined),
});

/** Reads the view, folder, tags and open note from a query string, ignoring invalid values. */
export function readUrl(search: string): { location: NoteLocation; note: string | null } {
  const params = new URLSearchParams(search);
  const { view, folder, tags, note } = urlSchema.parse({
    view: params.get('view') ?? (params.has('folder') || params.has('tag') ? 'all' : undefined),
    folder: params.get('folder') ?? undefined,
    tags: params.getAll('tag'),
    note: params.get('note') ?? undefined,
  });
  const location: NoteLocation = {
    view: folder ? 'all' : view,
    ...(folder && { folder }),
    ...(tags.length && { tags }),
  };
  return { location, note: note ?? null };
}

export function urlFor(location: NoteLocation, note: string | null): string {
  const params = new URLSearchParams();
  if (location.folder) params.set('folder', location.folder);
  for (const tag of location.tags ?? []) params.append('tag', tag);
  if (location.view !== (location.folder || location.tags?.length ? 'all' : 'inbox'))
    params.set('view', location.view);
  if (note) params.set('note', note);
  const search = String(params);
  return search ? `/?${search}` : '/';
}
