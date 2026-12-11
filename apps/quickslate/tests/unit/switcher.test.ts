import { describe, expect, it } from 'vitest';
import { folderPath, rankItems, score, snippet } from '../../src/features/notes/switcher';
import type { SwitcherItem } from '../../src/features/notes/switcher';

const item = (kind: SwitcherItem['kind'], label: string, detail?: string): SwitcherItem => ({
  id: `${kind}-${label}`,
  kind,
  label,
  detail,
  run: () => undefined,
});

describe('quick switcher', () => {
  it('scores in-order subsequences and prefers word starts', () => {
    expect(score('jf', 'Jellyfin setup')).not.toBeNull();
    expect(score('fj', 'Jellyfin setup')).toBeNull();
    expect(score('', 'anything')).toBe(0);
    expect(score('set', 'Jellyfin setup')!).toBeGreaterThan(score('set', 'unsettled')!);
  });

  it('groups results by kind and honours prefixes', () => {
    const items = [
      item('recent', 'Meeting notes'),
      item('note', 'Meeting notes'),
      item('folder', 'Meetings', 'Work › Meetings'),
      item('tag', 'meeting'),
      item('view', 'Inbox'),
      item('action', 'Toggle theme'),
    ];
    expect(rankItems('', items).map((group) => group.kind)).toEqual(['recent', 'view', 'action']);
    expect(rankItems('meet', items).map((group) => group.kind)).toEqual(['note', 'folder', 'tag']);
    expect(rankItems('>theme', items).map((group) => group.kind)).toEqual(['action']);
    expect(rankItems('#meet', items).map((group) => group.kind)).toEqual(['tag']);
    expect(rankItems('/work', items)[0]?.items[0]?.label).toBe('Meetings');
    const views = ['Inbox', 'Trash', 'All notes'].map((label) => item('view', label));
    expect(rankItems('', views)[0]?.items.map((view) => view.label)).toEqual([
      'Inbox',
      'Trash',
      'All notes',
    ]);
  });

  it('finds notes by their body and quotes the match', () => {
    const body = {
      ...item('note', 'Groceries'),
      text: 'Buy milk.\nThen call the plumber about the sink.',
    };
    const results = rankItems('plumber', [body, item('note', 'Holidays')]);
    expect(results[0]?.items.map((note) => note.label)).toEqual(['Groceries']);
    expect(snippet('PLUMBER', body.text, 10)).toBe('…call the plumber about the…');
    expect(snippet('plumber', 'plumber')).toBe('plumber');
    expect(snippet('absent', body.text)).toBeNull();
    expect(snippet(' ', body.text)).toBeNull();
  });

  it('builds folder paths from parents', () => {
    const work = { id: 'a', name: 'Work', parentId: null, position: 0, deletedAt: null };
    const projects = { id: 'b', name: 'Projects', parentId: 'a', position: 0, deletedAt: null };
    expect(folderPath(projects, [work, projects])).toBe('Work › Projects');
  });
});
