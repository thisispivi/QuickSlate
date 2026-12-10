import type { Preferences } from '../../shared/contracts';

export type Tabs = Preferences['tabs'];

const limit = 50;

function normalise(tabs: Tabs): Tabs {
  const open = [...new Set(tabs.open)];
  while (open.length > limit) {
    const oldest = open.findIndex((id) => !tabs.pinned.includes(id) && id !== tabs.preview);
    open.splice(oldest < 0 ? 0 : oldest, 1);
  }
  const pinned = tabs.pinned.filter((id) => open.includes(id));
  return {
    open: [...pinned, ...open.filter((id) => !pinned.includes(id))],
    pinned,
    preview:
      tabs.preview && open.includes(tabs.preview) && !pinned.includes(tabs.preview)
        ? tabs.preview
        : null,
  };
}

/**
 * Opens `id` in a tab. A preview opening replaces the current preview tab in place, so single
 * clicks don't pile up tabs; a permanent opening keeps the tab. Opening a tab that is already
 * there only makes it permanent when asked.
 */
export function openTab(tabs: Tabs, id: string, permanent: boolean, after?: string | null): Tabs {
  if (tabs.open.includes(id))
    return permanent && tabs.preview === id ? { ...tabs, preview: null } : tabs;
  if (!permanent && tabs.preview) {
    const open = tabs.open.map((tab) => (tab === tabs.preview ? id : tab));
    return normalise({ ...tabs, open, preview: id });
  }
  const at = after ? tabs.open.indexOf(after) + 1 : tabs.open.length;
  const open = [...tabs.open];
  open.splice(at > 0 ? at : open.length, 0, id);
  return normalise({ ...tabs, open, preview: permanent ? tabs.preview : id });
}

export function keepTab(tabs: Tabs, id: string): Tabs {
  return tabs.preview === id ? { ...tabs, preview: null } : tabs;
}

/** Closes the tabs in `ids` and returns the tab to show next when the active one closed. */
export function closeTabs(
  tabs: Tabs,
  ids: string[],
  active: string | null,
): { tabs: Tabs; next: string | null } {
  const remaining = tabs.open.filter((id) => !ids.includes(id));
  const next =
    active && ids.includes(active)
      ? (tabs.open.slice(tabs.open.indexOf(active) + 1).find((id) => remaining.includes(id)) ??
        [...tabs.open.slice(0, tabs.open.indexOf(active))]
          .reverse()
          .find((id) => remaining.includes(id)) ??
        null)
      : active;
  return { tabs: normalise({ ...tabs, open: remaining }), next };
}

export function othersOf(tabs: Tabs, id: string) {
  return tabs.open.filter((tab) => tab !== id && !tabs.pinned.includes(tab));
}

export function rightOf(tabs: Tabs, id: string) {
  return tabs.open.slice(tabs.open.indexOf(id) + 1).filter((tab) => !tabs.pinned.includes(tab));
}

export function togglePin(tabs: Tabs, id: string): Tabs {
  const pinned = tabs.pinned.includes(id)
    ? tabs.pinned.filter((tab) => tab !== id)
    : [...tabs.pinned, id];
  return normalise({ ...tabs, pinned, preview: tabs.preview === id ? null : tabs.preview });
}

/** Moves a tab to `index`, keeping pinned tabs before the others. */
export function moveTab(tabs: Tabs, id: string, index: number): Tabs {
  const group = tabs.pinned.includes(id) ? tabs.pinned : othersOf(tabs, '');
  const offset = tabs.pinned.includes(id) ? 0 : tabs.pinned.length;
  const order = group.filter((tab) => tab !== id);
  order.splice(Math.max(0, Math.min(index - offset, order.length)), 0, id);
  return tabs.pinned.includes(id)
    ? normalise({ ...tabs, pinned: order })
    : normalise({ ...tabs, open: [...tabs.pinned, ...order] });
}
