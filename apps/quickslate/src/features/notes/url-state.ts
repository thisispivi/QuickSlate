import { z } from 'zod';
import type { Location } from './sidebar';

const urlSchema = z.object({
  view: z
    .enum(['scratchpad', 'inbox', 'pinned', 'recent', 'all', 'archive', 'trash'])
    .catch('inbox'),
  folder: z.uuid().optional().catch(undefined),
  tag: z.string().min(1).max(60).optional().catch(undefined),
  note: z.uuid().optional().catch(undefined),
});

/** Reads the view, folder, tag and open note from a query string, ignoring invalid values. */
export function readUrl(search: string): { location: Location; note: string | null } {
  const params = new URLSearchParams(search);
  const { view, folder, tag, note } = urlSchema.parse({
    view: params.get('view') ?? undefined,
    folder: params.get('folder') ?? undefined,
    tag: params.get('tag') ?? undefined,
    note: params.get('note') ?? undefined,
  });
  const location: Location = folder
    ? { view: 'all', folder }
    : tag
      ? { view: 'all', tag }
      : { view };
  return { location, note: note ?? null };
}

export function urlFor(location: Location, note: string | null): string {
  const params = new URLSearchParams();
  if (location.folder) params.set('folder', location.folder);
  else if (location.tag) params.set('tag', location.tag);
  else if (location.view !== 'inbox') params.set('view', location.view);
  if (note) params.set('note', note);
  const search = String(params);
  return search ? `/?${search}` : '/';
}
