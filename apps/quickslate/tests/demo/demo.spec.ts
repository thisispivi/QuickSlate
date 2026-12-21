import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function openDemo(page: Page) {
  await page.goto('/');
  await expect(page.locator('.workspace')).toBeVisible({ timeout: 40_000 });
  await page.getByText('All notes', { exact: true }).first().click();
  await expect(page.locator('.note-list-panel')).toContainText('Launch checklist');
}

test('demo editor, checklist, storage, navigation and offline reload', async ({
  page,
  context,
}) => {
  await openDemo(page);
  await page.locator('.note-list-panel').getByText('Launch checklist', { exact: true }).click();
  const checklist = page.locator('.prose-editor').getByRole('checkbox').nth(2);
  await expect(checklist).toHaveAttribute('aria-checked', 'false');
  await checklist.click({ position: { x: 8, y: 8 } });
  await expect(checklist).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.reload();
  await expect(page.locator('.workspace')).toBeVisible();
  await expect(page.locator('.prose-editor').getByRole('checkbox').nth(2)).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Appearance' }).click();
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('tab', { name: 'Account' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('self-hosted');
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.workspace')).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'About', exact: true }).click();
  const portrait = page.locator('.about-author img');
  await expect(portrait).toBeVisible();
  await expect(portrait).toHaveJSProperty('naturalWidth', 128);
});

test('local API covers folders, editing, search, revisions, tags, files, transfers and trash', async ({
  page,
  browser,
}) => {
  await openDemo(page);
  const result = await page.evaluate(async () => {
    const call = async (path: string, method = 'GET', body?: unknown) => {
      const response = await fetch('/api' + path, {
        method,
        ...(body instanceof FormData
          ? { body }
          : body === undefined
            ? {}
            : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
      });
      if (!response.ok) throw new Error(path + ' returned ' + response.status);
      return response;
    };
    const folderId = crypto.randomUUID();
    await call('/folders/' + folderId, 'PUT', {
      name: 'Demo test folder',
      parentId: null,
      position: 99,
      deletedAt: null,
    });
    const id = crypto.randomUUID();
    const fields = {
      title: 'Demo test note',
      content: 'First version #sample',
      folderId,
      tags: ['sample'],
      pinnedAt: null,
      archivedAt: null,
      deletedAt: null,
    };
    await call('/notes/' + id, 'PUT', {
      ...fields,
      baseVersion: 0,
      mutationId: crypto.randomUUID(),
    });
    const update = await call('/notes/' + id, 'PUT', {
      ...fields,
      content: 'Second version #sample',
      baseVersion: 1,
      mutationId: crypto.randomUUID(),
      checkpoint: true,
    });
    const updated = (await update.json()) as { note: { version: number } };
    const revisions = (await (await call('/notes/' + id + '/revisions')).json()) as unknown[];
    const listing = (await (await call('/notes?q=Second')).json()) as { notes: { id: string }[] };
    await call('/tags/colour', 'PUT', { name: 'sample', colour: 'teal' });
    await call('/tags', 'PATCH', { name: 'sample', replacement: 'renamed' });
    const tagged = (await (await call('/notes?tag=renamed')).json()) as { notes: { id: string }[] };
    const removed: unknown = await (await call('/tags', 'DELETE', { name: 'renamed' })).json();
    await call('/tags/restore', 'POST', removed);
    const current = (await (await call('/notes/' + id)).json()) as typeof fields & {
      version: number;
    };
    await call('/notes/' + id, 'PUT', {
      ...fields,
      content: current.content,
      tags: current.tags,
      pinnedAt: new Date().toISOString(),
      archivedAt: new Date().toISOString(),
      baseVersion: current.version,
      mutationId: crypto.randomUUID(),
    });
    const archived = (await (await call('/notes?view=archive')).json()) as {
      notes: { id: string }[];
    };
    const archivedNote = (await (await call('/notes/' + id)).json()) as typeof current;
    await call('/notes/' + id, 'PUT', {
      ...fields,
      content: archivedNote.content,
      tags: archivedNote.tags,
      pinnedAt: archivedNote.pinnedAt,
      archivedAt: null,
      baseVersion: archivedNote.version,
      mutationId: crypto.randomUUID(),
    });
    const pinned = (await (await call('/notes?view=pinned')).json()) as { notes: { id: string }[] };
    const form = new FormData();
    form.append('file', new Blob(['hello demo'], { type: 'text/plain' }), 'hello.txt');
    const attachment = (await (
      await call('/notes/' + id + '/attachments', 'POST', form)
    ).json()) as { id: string };
    const downloaded = await (await call('/attachments/' + attachment.id)).text();
    const exported = await (await call('/export')).blob();
    const imported = new FormData();
    imported.append('file', new Blob(['# Imported note\n\nFictional content']), 'imported.md');
    const importResult = (await (await call('/import', 'POST', imported)).json()) as {
      count: number;
    };
    const archive = new FormData();
    archive.append('file', exported, 'quickslate.zip');
    const roundtrip = (await (await call('/import', 'POST', archive)).json()) as { count: number };
    await call('/folders/' + folderId, 'PUT', {
      name: 'Demo test folder',
      parentId: null,
      position: 99,
      deletedAt: new Date().toISOString(),
    });
    const trash = (await (await call('/notes?view=trash')).json()) as { notes: { id: string }[] };
    await call('/folders/' + folderId + '/restore', 'POST', {});
    const restored = (await (await call('/notes/' + id)).json()) as { deletedAt: string | null };
    return {
      version: updated.note.version,
      revisions: revisions.length,
      found: listing.notes.some((n) => n.id === id),
      downloaded,
      imported: importResult.count,
      roundtrip: roundtrip.count,
      trashed: trash.notes.some((n) => n.id === id),
      restored: restored.deletedAt,
      tagged: tagged.notes.some((n) => n.id === id),
      archived: archived.notes.some((n) => n.id === id),
      pinned: pinned.notes.some((n) => n.id === id),
      id,
    };
  });
  expect(result).toMatchObject({
    version: 2,
    revisions: 1,
    found: true,
    downloaded: 'hello demo',
    imported: 1,
    trashed: true,
    restored: null,
    tagged: true,
    archived: true,
    pinned: true,
  });
  expect(result.roundtrip).toBeGreaterThan(0);
  const independent = await browser.newContext();
  const other = await independent.newPage();
  await other.goto('http://localhost:15557/');
  await expect(other.locator('.workspace')).toBeVisible({ timeout: 40_000 });
  expect(
    await other.evaluate(async (id) => (await fetch('/api/notes/' + id)).status, result.id),
  ).toBe(404);
  await independent.close();
});
