import { blankNote } from '../shared/contracts';
import type { Note, Folder, Revision, Attachment, SaveResult } from '../shared/contracts';
import type { z } from 'zod';
import type { tagColourSchema } from '../shared/contracts';

export type DemoAttachment = Attachment & { data: Blob };
export interface DemoWorkspace {
  user: { id: string; username: string };
  folders: Folder[];
  notes: Note[];
  revisions: Revision[];
  attachments: DemoAttachment[];
  colours: Record<string, z.infer<typeof tagColourSchema>>;
  mutations: Record<string, SaveResult>;
}

export function seedWorkspace(): DemoWorkspace {
  const folders = ['Projects', 'Personal', 'Ideas', 'Travel'].map((name, position) => ({
    id: crypto.randomUUID(),
    name,
    position,
    parentId: null,
    deletedAt: null,
  }));
  const items = [
    {
      title: 'Launch checklist',
      content:
        '## Release checklist\n\n- [x] Review the latest changes\n- [x] Update the documentation\n- [ ] Verify mobile layouts\n- [ ] Publish the release\n\n## Schedule\n\n| Day | Task | Owner |\n| --- | --- | --- |\n| Monday | Final review | Team |\n| Tuesday | Test build | QA |\n| Wednesday | Release | Team |',
      folder: 0,
      tags: ['work', 'release'],
    },
    {
      title: 'Weekend in Lisbon',
      content:
        'Four days, mostly on foot. Explore Alfama and the old town.\n\n## Packing\n\n- [ ] Passport\n- [ ] Headphones\n- [ ] A good book',
      folder: 3,
      tags: ['travel'],
    },
    {
      title: 'Reading list',
      content: '- The Creative Act — Rick Rubin\n- Thinking in Systems — Donella Meadows',
      folder: 1,
      tags: ['reading'],
    },
    {
      title: 'Release flow',
      content:
        'How a change reaches users.\n\n```mermaid\nflowchart LR\nA[PR] --> B[CI]\nB --> C[Main]\nC --> D[Release]\n```\n\n## Before publishing\n\n- [x] Review the changes\n- [ ] Verify the build',
      folder: 0,
      tags: ['work'],
    },
    {
      title: 'Ideas for the next sprint',
      content: 'Try a simpler capture workflow. Sketch three designs.',
      folder: 2,
      tags: ['ideas', 'work'],
    },
    {
      title: 'Garden notes',
      content: 'Plant lavender near the path. Move pots to the sunny side.',
      folder: 1,
      tags: ['home'],
    },
    {
      title: 'Meeting notes',
      content: 'Discuss the roadmap and agree on responsibilities.',
      folder: 0,
      tags: ['work'],
    },
    {
      title: 'Lemon risotto',
      content: 'Arborio rice, lemon zest, parmesan and fresh basil.',
      folder: 1,
      tags: ['recipes'],
    },
    {
      title: 'Packing list',
      content: 'Passport, headphones, book, charging cable.',
      folder: 3,
      tags: ['travel'],
    },
    {
      title: 'Quick thought',
      content: 'Write the useful things down before they slip away.',
      folder: null,
      tags: ['ideas'],
    },
  ];
  const notes = items.map(({ folder, ...item }, i) => ({
    ...blankNote(),
    ...item,
    version: 1,
    folderId: folder === null ? null : (folders[folder]?.id ?? null),
    pinnedAt: i === 0 ? new Date().toISOString() : null,
    updatedAt: new Date(Date.now() - i * 3600000).toISOString(),
  }));
  return {
    user: { id: crypto.randomUUID(), username: 'Demo' },
    folders,
    notes,
    revisions: [],
    attachments: [],
    colours: { work: 'teal', release: 'green', travel: 'blue', ideas: 'purple' },
    mutations: {},
  };
}
