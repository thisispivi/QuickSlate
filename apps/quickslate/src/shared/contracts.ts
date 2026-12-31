import { z } from 'zod';

/** Field limits shared by the client, the server, imports and the database excerpt. */
export const limits = {
  title: 300,
  tag: 60,
  tags: 50,
  folderName: 100,
  username: 100,
  excerpt: 220,
  content: 2_000_000,
  tagRestoreNotes: 10_000,
} as const;

export const jsonBodyLimit = limits.content * 4 + 1_048_576;

export const uuid = z.uuid();
const timestamp = z.iso.datetime();
const noteFields = z.object({
  title: z.string().max(limits.title),
  content: z.string().max(limits.content),
  folderId: uuid.nullable(),
  tags: z.array(z.string().trim().min(1).max(limits.tag)).max(limits.tags),
  pinnedAt: timestamp.nullable(),
  archivedAt: timestamp.nullable(),
  deletedAt: timestamp.nullable(),
});
export const noteSchema = noteFields.extend({
  id: uuid,
  version: z.number().int().nonnegative(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
const noteSummarySchema = noteSchema.omit({ content: true }).extend({
  excerpt: z.string(),
});
export const saveNoteSchema = noteFields.extend({
  baseVersion: z.number().int().nonnegative(),
  mutationId: uuid,
  checkpoint: z.boolean().optional(),
});
export const saveResultSchema = z.object({
  note: noteSchema,
  conflict: noteSchema.nullable(),
});
export const folderSchema = z.object({
  id: uuid,
  name: z.string().trim().min(1).max(limits.folderName),
  parentId: uuid.nullable(),
  position: z.number().int(),
  deletedAt: timestamp.nullable(),
});
export const attachmentSchema = z.object({
  id: uuid,
  noteId: uuid.nullable(),
  name: z.string(),
  mime: z.string(),
  size: z.number(),
  checksum: z.string(),
  createdAt: timestamp,
});
export const revisionSchema = z.object({
  id: uuid,
  noteId: uuid,
  title: z.string(),
  content: z.string(),
  version: z.number(),
  createdAt: timestamp,
});
export const tagColourSchema = z.enum([
  'red',
  'orange',
  'yellow',
  'lime',
  'green',
  'teal',
  'cyan',
  'blue',
  'indigo',
  'purple',
  'pink',
  'brown',
  'grey',
]);
export type TagColour = z.infer<typeof tagColourSchema>;
const userSchema = z.object({ id: uuid, username: z.string() });
export const bootstrapSchema = z.object({
  user: userSchema,
  folders: z.array(folderSchema),
  tags: z.array(z.string()),
  noteCounts: z.record(uuid, z.number().int().nonnegative()).default({}),
  tagCounts: z.record(z.string(), z.number().int().nonnegative()).default({}),
  tagColours: z.record(z.string(), tagColourSchema).default({}),
});
export const noteSortSchema = z.enum(['modified', 'created', 'name']);
export type NoteSort = z.infer<typeof noteSortSchema>;
export const sidebarWidths = { min: 180, max: 420 } as const;
export const preferencesSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).default('system'),
  locale: z.enum(['en-GB', 'it-IT']).default('en-GB'),
  mode: z.enum(['visual', 'markdown']).default('visual'),
  lastNote: uuid.nullable().default(null),
  recentNotes: z.array(uuid).max(8).catch([]).default([]),
  collapsedFolders: z.array(uuid).default([]),
  sidebarHidden: z.boolean().default(false),
  sidebarWidth: z
    .number()
    .int()
    .min(sidebarWidths.min)
    .max(sidebarWidths.max)
    .nullable()
    .catch(null)
    .default(null),
  listLayout: z.enum(['list', 'details', 'grid']).catch('list').default('list'),
  sort: noteSortSchema.catch('modified').default('modified'),
  treeNotes: z.boolean().catch(true).default(true),
  tagSort: z.enum(['name', 'count']).catch('name').default('name'),
  tagsCollapsed: z.boolean().catch(false).default(false),
  shortcuts: z.record(z.string().max(40), z.string().max(40)).catch({}).default({}),
  tabs: z
    .object({
      open: z.array(uuid).max(50),
      pinned: z.array(uuid).max(50),
      preview: uuid.nullable(),
    })
    .catch({ open: [], pinned: [], preview: null })
    .default({ open: [], pinned: [], preview: null }),
});
export const idsSchema = z.object({ ids: z.array(uuid) });
export const importResultSchema = z.object({ count: z.number() });
export const backupStatusSchema = z.object({
  overdue: z.boolean(),
  last: z.looseObject({ completedAt: z.iso.datetime(), nextAt: z.string().optional() }).nullable(),
  retentionDays: z.number(),
  intervalHours: z.number(),
});
export type BackupStatus = z.infer<typeof backupStatusSchema>;
export const sessionsSchema = z.array(
  z.object({
    current: z.boolean(),
    lastSeenAt: timestamp,
    createdAt: z.string(),
    expiresAt: z.string(),
    agent: z.string(),
  }),
);
export type DeviceSession = z.infer<typeof sessionsSchema>[number];
export const tagRemovalSchema = z.object({
  name: z.string(),
  colour: tagColourSchema.nullable(),
  notes: z.array(
    z.object({ id: uuid, version: z.number(), tags: z.array(z.string()), content: z.string() }),
  ),
});
export const listSchema = z.object({
  notes: z.array(noteSummarySchema),
  next: z.number().nullable(),
});
export const treeListSchema = z.record(z.string(), listSchema);
export const treeBatch = 100;
export const workspaceSchema = z.object({
  format: z.literal('quickslate'),
  version: z.literal(1),
  exportedAt: timestamp,
  notes: z
    .array(noteSchema.extend({ kind: z.enum(['note', 'scratchpad']).optional() }))
    .max(100_000),
  folders: z.array(folderSchema).max(10_000),
  attachments: z.array(attachmentSchema).max(100_000),
});

export type Note = z.infer<typeof noteSchema>;
export type NoteFields = z.infer<typeof noteFields>;
export type NoteSummary = z.infer<typeof noteSummarySchema>;
export type SaveNote = z.infer<typeof saveNoteSchema>;
export type SaveResult = z.infer<typeof saveResultSchema>;
export type Folder = z.infer<typeof folderSchema>;
export type Attachment = z.infer<typeof attachmentSchema>;
export type Revision = z.infer<typeof revisionSchema>;
export type Preferences = z.infer<typeof preferencesSchema>;

export function noteTitle(note: Pick<Note, 'title' | 'content'>, untitled: string): string {
  if (note.title.trim()) return note.title.trim();
  const heading = /^#{1,6}[ \t]+(\S.*)$/m.exec(note.content)?.[1];
  const line = note.content.split('\n').find((value) => value.trim());
  return (heading ?? line?.replace(/^[>*\-\s]+/, '') ?? untitled).slice(0, 150);
}

function plainLine(line: string): string {
  return line
    .replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, '')
    .replace(/!?\[([^\][]*)\]\([^)[]*\)/g, '$1')
    .replace(/[*_~`]+/g, '')
    .trim();
}

/** Plain-text preview of a note that omits Markdown syntax and the line already shown as its title. */
export function noteExcerpt(note: Pick<Note, 'title' | 'content'>, untitled: string): string {
  const title = plainLine(noteTitle(note, untitled));
  const lines = note.content
    .split('\n')
    .filter((line) => !/^\s*(```|~~~|[-*_]{3,}\s*$)/.test(line))
    .map(plainLine)
    .filter(Boolean);
  if (lines[0] === title) lines.shift();
  return lines.join('\n');
}

export function blankNote(id = crypto.randomUUID()): Note {
  const now = new Date().toISOString();
  return {
    id,
    title: '',
    content: '',
    folderId: null,
    tags: [],
    pinnedAt: null,
    archivedAt: null,
    deletedAt: null,
    version: 0,
    createdAt: now,
    updatedAt: now,
  };
}

const attachmentReference = /\/api\/attachments\/([0-9a-f-]{36})/gi;

export const attachmentPath = (id: string) => `/api/attachments/${id}`;

/** Lower-cased IDs of the attachments a note's Markdown links to, each listed once. */
export function attachmentIds(content: string): string[] {
  return [
    ...new Set(
      [...content.matchAll(attachmentReference)].map((match) => (match[1] ?? '').toLowerCase()),
    ),
  ];
}

/** Replaces every attachment link in a note's Markdown with what `replace` returns for its lower-cased ID. */
export function replaceAttachmentReferences(
  content: string,
  replace: (id: string) => string,
): string {
  return content.replace(attachmentReference, (_match, id: string) => replace(id.toLowerCase()));
}

export function summarise(note: Note): NoteSummary {
  const { content, ...rest } = note;
  return { ...rest, excerpt: content.slice(0, limits.excerpt) };
}
