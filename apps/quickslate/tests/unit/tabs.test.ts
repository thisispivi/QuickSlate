import { describe, expect, it } from 'vitest';
import {
  closeTabs,
  keepTab,
  moveTab,
  openTab,
  othersOf,
  rightOf,
  togglePin,
} from '../../src/features/editor/tabs';
import type { Tabs } from '../../src/features/editor/tabs';

const empty: Tabs = { open: [], pinned: [], preview: null };

describe('tabs', () => {
  it('replaces the preview tab and keeps permanent ones', () => {
    let tabs = openTab(empty, 'a', true);
    tabs = openTab(tabs, 'b', false, 'a');
    expect(tabs).toEqual({ open: ['a', 'b'], pinned: [], preview: 'b' });
    tabs = openTab(tabs, 'c', false, 'b');
    expect(tabs).toEqual({ open: ['a', 'c'], pinned: [], preview: 'c' });
    tabs = keepTab(tabs, 'c');
    tabs = openTab(tabs, 'd', false, 'a');
    expect(tabs).toEqual({ open: ['a', 'd', 'c'], pinned: [], preview: 'd' });
    expect(openTab(tabs, 'd', true).preview).toBeNull();
    expect(openTab(tabs, 'a', false)).toBe(tabs);
  });

  it('closes tabs and picks the neighbour to show', () => {
    const tabs: Tabs = { open: ['a', 'b', 'c'], pinned: [], preview: null };
    expect(closeTabs(tabs, ['b'], 'b')).toEqual({
      tabs: { open: ['a', 'c'], pinned: [], preview: null },
      next: 'c',
    });
    expect(closeTabs(tabs, ['c'], 'c').next).toBe('b');
    expect(closeTabs(tabs, ['a'], 'c').next).toBe('c');
    expect(closeTabs(tabs, ['a', 'b', 'c'], 'a').next).toBeNull();
  });

  it('keeps pinned tabs first and out of close others or close to the right', () => {
    let tabs: Tabs = { open: ['a', 'b', 'c', 'd'], pinned: [], preview: 'd' };
    tabs = togglePin(tabs, 'c');
    expect(tabs.open).toEqual(['c', 'a', 'b', 'd']);
    expect(othersOf(tabs, 'a')).toEqual(['b', 'd']);
    expect(rightOf(tabs, 'a')).toEqual(['b', 'd']);
    tabs = togglePin(tabs, 'd');
    expect(tabs).toEqual({ open: ['c', 'd', 'a', 'b'], pinned: ['c', 'd'], preview: null });
    expect(togglePin(tabs, 'c').open).toEqual(['d', 'c', 'a', 'b']);
  });

  it('reorders within the pinned or unpinned group', () => {
    const tabs: Tabs = { open: ['p', 'a', 'b', 'c'], pinned: ['p'], preview: null };
    expect(moveTab(tabs, 'c', 1).open).toEqual(['p', 'c', 'a', 'b']);
    expect(moveTab(tabs, 'a', 0).open).toEqual(['p', 'a', 'b', 'c']);
    expect(moveTab(tabs, 'a', 9).open).toEqual(['p', 'b', 'c', 'a']);
  });

  it('drops the oldest unpinned tab past fifty', () => {
    let tabs: Tabs = { open: ['p'], pinned: ['p'], preview: null };
    for (let index = 0; index < 60; index += 1) tabs = openTab(tabs, `n${index}`, true);
    expect(tabs.open).toHaveLength(50);
    expect(tabs.open[0]).toBe('p');
    expect(tabs.open[1]).toBe('n11');
  });
});
