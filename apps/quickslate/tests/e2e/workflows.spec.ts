import { test, expect } from '@playwright/test';
import { zipSync, strToU8 } from 'fflate';
import AxeBuilder from '@axe-core/playwright';
import type { Cookie, Locator, Page, Route } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { blankNote, noteSchema, saveResultSchema } from '../../src/shared/contracts';

const username = process.env.E2E_USERNAME ?? 'verification';
const password = process.env.E2E_PASSWORD ?? 'verification-password-only';

let cookies: Cookie[] = [];

async function newFolder(page: Page, name: string) {
  await page.getByRole('button', { name: 'New folder', exact: true }).click();
  await page.getByLabel('Folder name').fill(name);
  await page.getByLabel('Folder name').press('Enter');
  await expect(page.getByRole('treeitem', { name, exact: true })).toBeFocused();
}

async function login(page: Page) {
  await page.context().addCookies(cookies);
  await page.goto('/');
  const signIn = page.getByRole('button', { name: /^(Create account|Sign in)$/ });
  await expect(page.locator('.workspace').or(signIn)).toBeVisible();
  if (await page.locator('.workspace').isVisible()) return;
  if (await page.getByLabel('Setup token', { exact: true }).isVisible()) {
    await page.getByLabel('Username', { exact: true }).fill(username);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Setup token', { exact: true }).fill(process.env.SETUP_TOKEN ?? '');
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
  } else {
    await page.getByLabel('Username', { exact: true }).fill(username);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  }
  await expect(page.locator('.workspace')).toBeVisible();
  cookies = await page.context().cookies();
}

async function journalled(page: Page, text: string) {
  return page.evaluate(
    (needle) =>
      Object.keys(localStorage).some(
        (key) =>
          key.startsWith('quickslate-journal:') &&
          (key.endsWith(`:${needle}`) || (localStorage.getItem(key) ?? '').includes(needle)),
      ),
    text,
  );
}

async function showList(page: Page) {
  const list = page.locator('.note-list-panel');
  if (!(await list.isVisible())) await page.locator('.list-tab[aria-pressed="false"]').click();
  await expect(list).toBeVisible();
}

async function newMarkdownNote(page: Page, title: string, content: string) {
  await page.locator('.new-note').click();
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  await page.getByLabel('Give it a title, if you like').fill(title);
  await page.getByRole('textbox', { name: 'Markdown', exact: true }).fill(content);
  await expect(page.locator('.sync-state')).toHaveText('Saved');
}

test('capture, reload, search, organise, revision, archive and Trash', async ({ page }) => {
  await login(page);
  const title = `Capture ${Date.now()}`;
  await newMarkdownNote(page, title, '# A useful thought\n\nFirst saved version.');
  const pin = page.getByRole('button', { name: 'Pin note', exact: true });
  await expect(pin).not.toHaveAttribute('title');
  await expect(page.locator('[title]')).toHaveCount(0);
  await pin.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Pin note');
  await showList(page);
  await page.locator('.search-field').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Search words, folder:name or tag:name');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Markdown', exact: true })).toHaveValue(
    '# A useful thought\n\nFirst saved version.',
  );
  await page
    .getByRole('textbox', { name: 'Markdown', exact: true })
    .fill('# A useful thought\n\nSecond saved version.');
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  const folderName = `Projects ${title}`;
  await newFolder(page, folderName);
  await page.getByRole('combobox', { name: 'Move to folder', exact: true }).click();
  await page.getByRole('option', { name: folderName }).click();
  await page
    .locator('.sidebar-scroll')
    .getByRole('treeitem', { name: folderName, exact: true })
    .click();
  await page
    .locator('.note-list-panel .list-heading')
    .getByRole('button', { name: 'New note', exact: true })
    .click();
  await expect(page.getByRole('combobox', { name: 'Move to folder', exact: true })).toHaveText(
    folderName,
  );
  await page.getByLabel('Give it a title, if you like').fill(`Folder note ${Date.now()}`);
  await page.getByRole('textbox', { name: 'Markdown', exact: true }).fill('Created in folder');
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.getByRole('combobox', { name: 'Add a tag', exact: true }).fill('ideas');
  await page.getByRole('combobox', { name: 'Add a tag', exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Pin note', exact: true }).click();
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page
    .locator('.main-navigation')
    .getByRole('button', { name: 'All notes', exact: true })
    .click();
  await page.getByRole('searchbox', { name: 'Search in All notes', exact: true }).fill(title);
  await expect(page.locator('.note-row-title').filter({ hasText: title })).toBeVisible();
  await page.locator('.note-row').filter({ hasText: title }).locator('.note-row-content').click();
  await page.getByRole('button', { name: 'Version history', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('Close');
  await page.locator('.history-list button').first().click();
  await expect(page.locator('.revision-preview pre')).toContainText('First saved version');
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Archive note', exact: true }).click();
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page
    .locator('.sidebar-bottom')
    .getByRole('button', { name: 'Archive', exact: true })
    .click();
  await expect(page.locator('.note-row-title').filter({ hasText: title })).toBeVisible();
  await page.locator('.note-row').filter({ hasText: title }).locator('.note-row-content').click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.locator('.sidebar-bottom').getByRole('button', { name: 'Trash', exact: true }).click();
  await expect(page.locator('.note-row-title').filter({ hasText: title })).toBeVisible();
  await page.locator('.note-row').filter({ hasText: title }).locator('.note-row-content').click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete permanently' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete permanently', exact: true })
    .click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.locator('.note-row-title').filter({ hasText: title })).toHaveCount(0);
});

test('an abandoned empty note leaves nothing behind and a written one is kept', async ({
  page,
}) => {
  await login(page);
  const noteId = () => new URL(page.url()).searchParams.get('note') ?? '';
  await page.locator('.new-note').click();
  await expect.poll(noteId).not.toBe('');
  const empty = noteId();
  expect(await journalled(page, empty)).toBe(false);
  expect((await page.request.get(`/api/notes/${empty}`)).status()).toBe(404);
  await page.keyboard.press('Alt+w');
  await expect(page.locator(`[data-tab="${empty}"]`)).toHaveCount(0);
  await expect(page.locator(`[data-note="${empty}"]`)).toHaveCount(0);

  await page.locator('.new-note').click();
  await expect.poll(noteId).not.toBe(empty);
  const written = noteId();
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Markdown', exact: true })
    .fill('## Weekend list\n\n- [ ] Walk outside\n- [x] Back up notes\n\n**Remember this.**');
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.prose-editor')).toContainText('Weekend list');
  await expect(page.locator('.prose-editor strong')).toHaveText('Remember this.');
  await expect(page.locator('.prose-editor [role="checkbox"]')).toHaveCount(2);
  await page.keyboard.press('Alt+w');
  await expect(page.locator(`[data-tab="${written}"]`)).toHaveCount(0);
  expect((await page.request.get(`/api/notes/${written}`)).status()).toBe(200);
  await expect(page.locator(`.note-list-panel [data-note="${written}"]`)).toBeVisible();
  await expect(page.locator('.main-navigation')).not.toContainText('Scratchpad');
});

test('offline edits survive reload and sync after reconnect', async ({ page, context }) => {
  await login(page);
  await newMarkdownNote(page, `Offline ${Date.now()}`, 'Before going offline');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page
    .getByRole('textbox', { name: 'Markdown', exact: true })
    .fill('Written without a connection');
  await expect(page.locator('.sync-state')).toContainText('Offline');
  await expect(page.locator('.sync-state')).toHaveClass(/\boffline\b/);
  await expect(page.locator('.sync-state')).toHaveCSS('font-size', '12px');
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Markdown', exact: true })).toHaveValue(
    'Written without a connection',
  );
  const latest = 'Written without a connection and edited again';
  const editor = page.getByRole('textbox', { name: 'Markdown', exact: true });
  await editor.fill(latest);
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'PUT' && response.url().includes('/api/notes/'),
  );
  await context.setOffline(false);
  expect(await (await saved).json()).toMatchObject({ note: { content: latest }, conflict: null });
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await expect(editor).toHaveValue(latest);
  await page.reload();
  await expect(editor).toHaveValue(latest);
});

test('two live tabs keep both edits after reconnect', async ({ page, context }) => {
  await login(page);
  await newMarkdownNote(page, `Two tabs ${Date.now()}`, 'Original');
  const other = await context.newPage();
  await other.goto(page.url());
  const editor = (tab: Page) => tab.getByRole('textbox', { name: 'Markdown', exact: true });
  await expect(editor(other)).toHaveValue('Original');
  await context.setOffline(true);
  await editor(page).fill('First tab');
  await editor(other).fill('Second tab');
  const saves = [page, other].map((tab) =>
    tab.waitForResponse(
      (response) => response.request().method() === 'PUT' && response.url().includes('/api/notes/'),
    ),
  );
  await context.setOffline(false);
  const results = await Promise.all(
    saves.map(async (response) => saveResultSchema.parse(await (await response).json())),
  );
  const conflict = results.find((result) => result.conflict);
  expect([conflict?.note.content, conflict?.conflict?.content].sort()).toEqual([
    'First tab',
    'Second tab',
  ]);
});

test('static assets negotiate compression and revalidate the app shell', async ({ request }) => {
  for (const path of ['/', '/share', '/sw.js', '/manifest.webmanifest', '/icon.svg']) {
    const response = await request.head(path);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-cache');
  }
  const html = await (await request.get('/')).text();
  const script = html.match(/src="(\/assets\/index-[\w-]+\.js)"/)?.[1];
  if (!script) throw new Error('Missing entry script');
  for (const encoding of ['gzip', 'br', 'identity']) {
    const response = await request.get(script, { headers: { 'accept-encoding': encoding } });
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers['content-type']).toContain('javascript');
    expect(headers['content-encoding']).toBe(encoding === 'identity' ? undefined : encoding);
    expect(headers.vary).toMatch(/accept-encoding/i);
    expect(headers['cache-control']).toBe('public, max-age=31536000, immutable');
  }
  const missing = await request.get('/assets/missing.js');
  expect(missing.status()).toBe(404);
  expect(missing.headers()['content-type']).not.toContain('html');
});

test('failed lists and searches offer a retry', async ({ page }) => {
  const pattern = /\/api\/notes\?/;
  await page.route(pattern, (route) => route.fulfill({ status: 503, json: { error: 'server' } }));
  await login(page);
  await showList(page);
  const list = page.locator('.note-list-panel');
  const retry = list.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();
  const failed = page.waitForResponse((response) =>
    response.url().includes('q=absent-search-term'),
  );
  await list.getByRole('searchbox').fill('absent-search-term');
  await failed;
  await expect(retry).toBeVisible();
  await expect(list.locator('.list-empty')).toHaveCount(0);
  await page.unroute(pattern);
  await retry.click();
  await expect(list.locator('.list-empty')).toBeVisible();
});

test('images attached together share one Markdown paragraph and one row', async ({ page }) => {
  await login(page);
  await newMarkdownNote(page, `Gallery ${Date.now()}`, 'Photos');
  const pixel = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC',
    'base64',
  );
  await page.locator('input[type=file]').setInputFiles([
    { name: 'first.png', mimeType: 'image/png', buffer: pixel },
    { name: 'second.png', mimeType: 'image/png', buffer: pixel },
  ]);
  const source = page.getByRole('textbox', { name: 'Markdown', exact: true });
  await expect(source).toHaveValue(
    /^Photos\n\n!\[first\.png\]\(\/api\/attachments\/[\w-]+\) !\[second\.png\]\(\/api\/attachments\/[\w-]+\)\n$/,
  );
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const images = page.locator('.prose-editor img');
  await expect(images).toHaveCount(2);
  const [first, second] = await images.evaluateAll((items) =>
    items.map((item) => item.getBoundingClientRect().top),
  );
  expect(first).toBe(second);
});

test('images dropped on the visual editor are inserted once', async ({ page }) => {
  await login(page);
  await newMarkdownNote(page, `Dropped ${Date.now()}`, 'Dropped photos');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const editor = page.locator('.prose-editor');
  await editor.click();
  await editor.dispatchEvent('drop', {
    dataTransfer: await page.evaluateHandle(() => {
      const pixel = Uint8Array.from(
        atob(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC',
        ),
        (character) => character.charCodeAt(0),
      );
      const transfer = new DataTransfer();
      for (const name of ['one.png', 'two.png'])
        transfer.items.add(new File([pixel], name, { type: 'image/png' }));
      return transfer;
    }),
  });
  await expect(page.locator('.prose-editor img')).toHaveCount(2);
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  const source = await page.getByRole('textbox', { name: 'Markdown', exact: true }).inputValue();
  expect(source.match(/\/api\/attachments\//g)).toHaveLength(2);
});

test('wide tables stay readable and scroll within the editor', async ({ page }) => {
  await login(page);
  const headers = Array.from({ length: 10 }, (_, index) => `Column ${index + 1}`);
  const values = [
    'Amsterdam Paesi Bassi',
    'Departure and arrival details',
    'Booking reference ABC12345678901234567890',
    'Train leaves at 12:30',
    'Platform and carriage information',
    'Hotel address and check-in time',
    'Tickets for two passengers',
    'Emergency contact number',
    'Return journey on Sunday',
    'Final notes for the itinerary',
  ];
  await newMarkdownNote(
    page,
    `Wide table ${Date.now()}`,
    `| ${headers.join(' | ')} |\n| ${headers.map(() => '---').join(' | ')} |\n| ${values.join(' | ')} |`,
  );
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const wrapper = page.locator('.prose-editor > [data-lexical-decorator]:has(> table)');
  await expect(wrapper).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [2200, 1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const dimensions = await wrapper.evaluate((element) => ({
      viewport: document.documentElement.clientWidth,
      page: document.documentElement.scrollWidth,
      visible: element.clientWidth,
      total: element.scrollWidth,
      editor: element.closest('.visual-editor')?.getBoundingClientRect().width ?? 0,
      cells: Array.from(element.querySelectorAll('tbody td:not([data-tool-cell])')).map(
        (cell) => cell.getBoundingClientRect().width,
      ),
      rowHeight:
        element.querySelector('tbody tr:nth-child(2)')?.getBoundingClientRect().height ?? 0,
    }));
    expect(dimensions.page).toBe(dimensions.viewport);
    if (width === 2200) expect(dimensions.editor).toBeGreaterThan(1200);
    expect(dimensions.total).toBeGreaterThan(dimensions.visible);
    expect(Math.min(...dimensions.cells)).toBeGreaterThanOrEqual(80);
    expect(dimensions.rowHeight).toBeLessThan(60);
    if (width === 390) {
      const scrollLeft = await wrapper.evaluate((element) => {
        element.scrollLeft = element.scrollWidth;
        return element.scrollLeft;
      });
      expect(scrollLeft).toBeGreaterThan(0);
      await wrapper.evaluate((element) => {
        element.scrollLeft = 0;
      });
    }
    if (width === 2200 || width === 390)
      await page.screenshot({ path: `test-results/table-${width}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 844 });
  await wrapper.locator("thead button[class*='tableColumnEditorTrigger']").first().click();
  const columnMenu = page.locator("[class*='tableColumnEditorPopoverContent']");
  await expect(columnMenu).toBeVisible();
  await expect(columnMenu).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(columnMenu.locator("[class*='popoverArrow']")).toHaveCSS('display', 'none');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: /^Search notes/ }).fill('>theme');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await wrapper.locator("thead button[class*='tableColumnEditorTrigger']").first().click();
  await expect(columnMenu).toHaveCSS('background-color', 'rgb(33, 37, 41)');
  await page.keyboard.press('Escape');
  await page.locator('.note-title').hover();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/table-390-dark.png' });
  await page.setViewportSize({ width: 2200, height: 844 });
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  const markdownWidth = await page
    .getByRole('textbox', { name: 'Markdown', exact: true })
    .evaluate((element) => element.getBoundingClientRect().width);
  expect(markdownWidth).toBeGreaterThan(1200);
});

test('tables and checklists in the visual editor have accessible names', async ({ page }) => {
  await login(page);
  await newMarkdownNote(
    page,
    `Accessible table ${Date.now()}`,
    '| Day | Plan |\n| --- | --- |\n| Monday | Train |\n\n- [ ] Pack\n- [x] Book',
  );
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const editor = page.locator('.editor-panel .visual-editor');
  await expect(editor.getByRole('button', { name: 'Add column' })).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Add row' })).toBeVisible();
  await expect(editor.getByRole('textbox', { name: 'Row 2, column 2' })).toBeVisible();
  await expect(editor.getByRole('group').getByRole('checkbox')).toHaveCount(2);
  const results = await new AxeBuilder({ page }).include('.editor-panel .visual-editor').analyze();
  expect(
    results.violations
      .filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
      .flatMap((violation) =>
        violation.nodes.map((node) => `${violation.id} ${node.target.join(' ')}`),
      ),
  ).toEqual([]);
});

test('the folder tree loads the notes of many open folders in a few requests', async ({ page }) => {
  await page.clock.install();
  await login(page);
  const headers = { Origin: new URL(page.url()).origin, 'X-QuickSlate': '1' };
  const word = `Open${Date.now()}`;
  for (let index = 0; index < 30; index += 1) {
    const folder = (await (
      await page.request.post('/api/folders', { headers, data: { name: `${word} ${index}` } })
    ).json()) as { id: string };
    const id = crypto.randomUUID();
    const response = await page.request.put(`/api/notes/${id}`, {
      headers,
      data: {
        ...blankNote(),
        id,
        title: `${word} note ${index}`,
        folderId: folder.id,
        baseVersion: 0,
        mutationId: crypto.randomUUID(),
      },
    });
    expect(response.ok()).toBe(true);
  }
  const loads = { perFolder: 0, tree: 0 };
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/notes/tree') loads.tree += 1;
    if (
      url.pathname === '/api/notes' &&
      url.searchParams.get('folder')?.length &&
      url.searchParams.get('offset') === '0' &&
      url.searchParams.get('sort') === 'name'
    )
      loads.perFolder += 1;
  });
  await page.reload();
  const toggle = page.getByRole('button', { name: 'Show notes in folders', exact: true });
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
  const tree = page.getByRole('tree', { name: 'Folders' });
  for (const index of [0, 29])
    await expect(tree.getByRole('treeitem', { name: `${word} note ${index}` })).toBeAttached();
  expect(loads.perFolder).toBe(0);
  expect(loads.tree).toBeGreaterThan(0);
  expect(loads.tree).toBeLessThanOrEqual(3);
  const before = loads.tree;
  const refreshed = page.waitForResponse((response) => response.url().includes('/api/notes/tree'));
  await page.clock.fastForward(21_000);
  await refreshed;
  expect(loads.tree - before).toBeLessThanOrEqual(3);
  expect(loads.perFolder).toBe(0);
});

test('the sidebar resizes by drag and keyboard and keeps its width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  const sidebar = page.locator('.sidebar');
  const handle = page.getByRole('separator', { name: 'Resize sidebar' });
  const width = () =>
    sidebar.evaluate((element) => Math.round(element.getBoundingClientRect().width));
  await expect.poll(width).toBe(224);
  const box = await handle.boundingBox();
  if (!box) throw new Error('The resize handle has no box');
  const middle = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, middle);
  await page.mouse.down();
  await page.mouse.move(280, middle, { steps: 4 });
  await page.mouse.move(320, middle, { steps: 4 });
  await page.mouse.up();
  await expect.poll(width).toBe(320);
  await expect(handle).toHaveAttribute('aria-valuenow', '320');
  await page.reload();
  await expect.poll(width).toBe(320);
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(width).toBe(304);
  await page.keyboard.press('Home');
  await expect.poll(width).toBe(180);
  await page.keyboard.press('End');
  await expect.poll(width).toBe(420);
  await handle.dblclick();
  await expect.poll(width).toBe(224);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect.poll(width).toBe(224);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(handle).toHaveCount(0);
});

test('an upload over the size limit explains the limit', async ({ page }) => {
  await login(page);
  await newMarkdownNote(page, `Large upload ${Date.now()}`, 'Large upload');
  await page.locator('input[type=file]').setInputFiles([
    {
      name: 'large.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.alloc(26 * 1024 * 1024),
    },
  ]);
  await expect(
    page.locator('.toast-region .toast', {
      hasText: 'This file exceeds the configured upload limit.',
    }),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Markdown', exact: true })).not.toHaveValue(
    /large\.bin/,
  );
});

test('attachments removed from a note can be deleted permanently', async ({ page }) => {
  await login(page);
  await newMarkdownNote(page, `Receipts ${Date.now()}`, 'Receipts');
  await page
    .locator('input[type=file]')
    .setInputFiles([{ name: 'receipt.txt', mimeType: 'text/plain', buffer: Buffer.from('Paid') }]);
  const source = page.getByRole('textbox', { name: 'Markdown', exact: true });
  await expect(source).toHaveValue(/receipt\.txt/);
  const row = page.locator('.attachment-row', { hasText: 'receipt.txt' });
  await expect(row.getByRole('button', { name: /Delete attachment/ })).toHaveCount(0);
  await source.fill('Receipts');
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await expect(row).toContainText('Not in this note');
  await row.getByRole('button', { name: /Delete attachment/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete permanently' }).click();
  await expect(
    page.locator('.toast-region .toast', { hasText: 'Attachment deleted' }),
  ).toBeVisible();
  await expect(row).toHaveCount(0);
});

test('copy Markdown and export share the note source', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await login(page);
  const content = `# Prompt ${Date.now()}

- Keep **this** formatting`;
  await newMarkdownNote(page, 'Saved prompt', content);
  await page.getByRole('button', { name: 'Copy Markdown', exact: true }).click();
  await expect(
    page.locator('.toast-region .toast', { hasText: 'Copied to clipboard' }),
  ).toBeVisible();
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')).toBe(
    content,
  );
  await page.getByRole('textbox', { name: 'Markdown', exact: true }).fill(`${content}

Some **bold** text <script>alert(1)</script>`);
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  const exportAs = async (format: RegExp) => {
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Export…', exact: true }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('dialog').getByRole('button', { name: format }).click();
    return download;
  };
  expect((await exportAs(/^Markdown/)).suggestedFilename()).toBe('Saved prompt.md');
  const web = await exportAs(/^Web page/);
  expect(web.suggestedFilename()).toBe('Saved prompt.html');
  const html = await readFile(await web.path(), 'utf8');
  expect(html).toContain('<strong>bold</strong>');
  expect(html).not.toContain('<script>alert');
  const word = await exportAs(/^Word document/);
  expect(word.suggestedFilename()).toBe('Saved prompt.docx');
  expect((await readFile(await word.path())).subarray(0, 2).toString()).toBe('PK');
});

test('shared text becomes a note only after confirmation', async ({ page }) => {
  await login(page);
  const saves: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().includes('/api/notes/'))
      saves.push(request.url());
  });
  const text = `Shared ${Date.now()}`;
  const dialog = page.getByRole('dialog', { name: 'Create a note from shared text?' });
  await page.goto(`/share?text=${encodeURIComponent(text)}`);
  await expect(dialog).toContainText(text);
  expect(await journalled(page, text)).toBe(false);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await journalled(page, text)).toBe(false);
  expect(saves).toHaveLength(0);
  await page.goto(`/share?text=${encodeURIComponent(text)}`);
  await dialog.getByRole('button', { name: 'Create note', exact: true }).click();
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  expect(saves.length).toBeGreaterThan(0);
});

test('desktop and mobile visual review, dark theme, Italian and commands', async ({ page }) => {
  await login(page);
  await newMarkdownNote(
    page,
    'A place for the little things',
    'Some thoughts are worth keeping. Others just need a place to land.\n\n## Before the day gets busy\n\n- [x] Make a little space to think\n- [ ] Take a walk without a screen\n- [ ] Write down the idea from yesterday\n\n## Something to remember\n\nCapture it now. You can organise it later.\n\n> Keep the useful things close. Leave room for the next thought.',
  );
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.prose-editor')).toContainText('Some thoughts');
  await page.screenshot({ path: 'test-results/desktop-light.png', fullPage: true });
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('combobox', { name: /^Search notes/ }).fill('>theme');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: 'test-results/desktop-dark.png', fullPage: true });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Language', exact: true }).click();
  await page.getByRole('option', { name: 'Italiano' }).click();
  await expect(page.getByRole('heading', { name: 'Impostazioni' })).toBeVisible();
  await page.getByRole('button', { name: 'Chiudi', exact: true }).click();
  const label = page.locator('.metadata-select > span').first();
  await expect(label).toHaveText('Posta in arrivo · nessuna cartella');
  expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Torna alle note' })).toBeVisible();
  await page.screenshot({ path: 'test-results/mobile-dark-it.png', fullPage: true });
  await page.getByRole('button', { name: 'Torna alle note' }).click();
  await page.getByRole('button', { name: 'Apri navigazione' }).click();
  await page.getByRole('button', { name: 'Impostazioni', exact: true }).click();
  await page.getByRole('combobox', { name: 'Lingua', exact: true }).click();
  await page.getByRole('option', { name: 'English (UK)' }).click();
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.workspace.nav-open')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/mobile-list.png', fullPage: true });
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 390);
  await page.locator('.mobile-capture').click();
  await expect(page.locator('.prose-editor[contenteditable]')).toBeFocused();
});

test('dialogs focus their first field and return focus to the opener', async ({ page }) => {
  await login(page);
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox', { name: /^Search notes/ })).toBeFocused();
  await page.keyboard.type('theme');
  await expect(page.getByRole('combobox', { name: /^Search notes/ })).toHaveValue('theme');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const newFolderButton = page.getByRole('button', { name: 'New folder', exact: true });
  await newFolderButton.click();
  await expect(page.getByLabel('Folder name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(newFolderButton).toBeFocused();
  await expect(page.locator('dialog')).toHaveCount(0);
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  await settings.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(settings).toBeFocused();
});

test('mobile editor keeps long tags, code and formatting within the viewport', async ({ page }) => {
  await login(page);
  await newMarkdownNote(
    page,
    `Mobile width ${Date.now()}`,
    `#${'m'.repeat(60)}\n\nA #${'w'.repeat(60)}\n\n\`\`\`javascript\nconst text = '${'x'.repeat(300)}';\n\`\`\`\n\n\`\`\`mermaid\nflowchart LR\nA[Start] --> B[Finish]\n\`\`\``,
  );
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await expect(page.locator('.mermaid-preview svg')).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const toolbar = page.locator('.mdxeditor-toolbar');
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
    await expect(page.locator('.editor-scroll')).toHaveJSProperty('scrollWidth', width);
    await expect(toolbar).toHaveCSS('flex-wrap', 'nowrap');
    expect(await toolbar.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
      true,
    );
    const buttons = toolbar.locator('button');
    for (const button of await buttons.all()) {
      const bounds = await button.boundingBox();
      expect(bounds?.width).toBeGreaterThanOrEqual(44);
      expect(bounds?.height).toBeGreaterThanOrEqual(44);
    }
    await buttons.last().scrollIntoViewIfNeeded();
    expect(await toolbar.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Markdown', exact: true }).click();
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
    await expect(page.locator('.editor-scroll')).toHaveJSProperty('scrollWidth', width);
    await page.getByRole('button', { name: 'Visual', exact: true }).click();
  }
});

test('long mobile notes keep the caret above the keyboard in both editor modes', async ({
  page,
}) => {
  await login(page);
  await newMarkdownNote(
    page,
    `Long mobile note ${Date.now()}`,
    Array.from({ length: 250 }, () => 'word '.repeat(20).trim()).join('\n\n'),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const editor = page.locator('.prose-editor[contenteditable]');
  await editor.focus();
  await page.keyboard.press('Control+End');
  await page.evaluate(() => {
    const viewport = window.visualViewport;
    if (!viewport) throw new Error('Visual viewport unavailable');
    Object.defineProperty(viewport, 'height', { configurable: true, value: 420 });
    Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 20 });
    viewport.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('.editor-panel')).toHaveCSS('height', '420px');
  await expect(page.locator('.workspace')).toHaveCSS('top', '20px');
  const caretVisible = () =>
    page.evaluate(() => {
      const bounds = document.querySelector('.editor-scroll')?.getBoundingClientRect();
      const selection = document.getSelection();
      if (!bounds || !selection?.rangeCount) return false;
      const caret = selection.getRangeAt(0).getBoundingClientRect();
      return caret.height > 0 && caret.top >= bounds.top && caret.bottom <= bounds.bottom;
    });
  await expect.poll(caretVisible).toBe(true);
  await page.keyboard.insertText(' keyboard test');
  await expect.poll(caretVisible).toBe(true);
  await expect(editor).toContainText('keyboard test');
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  const source = page.getByRole('textbox', { name: 'Markdown', exact: true });
  await source.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(' source test');
  await expect(source).toHaveValue(/keyboard test source test$/);
  await expect.poll(() => source.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.evaluate(() => {
    const viewport = window.visualViewport;
    if (viewport) {
      Reflect.deleteProperty(viewport, 'height');
      Reflect.deleteProperty(viewport, 'offsetTop');
      viewport.dispatchEvent(new Event('resize'));
    }
  });
  await expect(page.locator('.editor-panel')).toHaveCSS('height', '844px');
  await page.setViewportSize({ width: 390, height: 420 });
  await expect(page.locator('.editor-panel')).toHaveCSS('height', '420px');
  await expect(source).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.editor-panel')).toHaveCSS('height', '844px');
});

test('the mobile navigation drawer is out of the tab order until opened', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await login(page);
  const menu = page.getByRole('button', { name: 'Open navigation', exact: true });
  for (let step = 0; step < 6; step++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.sidebar')))).toBe(
      false,
    );
  }
  await menu.click();
  const drawer = page.locator('.sidebar');
  await expect(drawer).toHaveJSProperty('offsetWidth', 375);
  const close = drawer.getByRole('button', { name: 'Close navigation' });
  await expect(close).toBeVisible();
  expect((await close.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await expect(page.locator('.sidebar').getByRole('button', { name: 'Inbox' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.nav-open')).toHaveCount(0);
  await expect(menu).toBeFocused();
  await menu.click();
  await close.click();
  await expect(page.locator('.nav-open')).toHaveCount(0);
  await expect(menu).toBeFocused();
  await page.setViewportSize({ width: 768, height: 390 });
  await menu.click();
  await expect(drawer).toHaveJSProperty('offsetWidth', 300);
  await expect(page.locator('.nav-backdrop')).toBeVisible();
  await expect(close).toBeVisible();
  await close.click();
  await expect(menu).toBeFocused();
});

test('the note menu works from the keyboard and closes on an outside click', async ({ page }) => {
  await login(page);
  await newMarkdownNote(page, `Menu ${Date.now()}`, 'Menu body');
  const more = page.getByRole('button', { name: 'More actions', exact: true });
  await more.focus();
  await page.keyboard.press('Enter');
  const items = page.getByRole('menu').getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(items.last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  await page.getByRole('combobox', { name: 'Move to folder', exact: true }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('listbox')).toBeVisible();
});

test('current views, toggles and messages are exposed to assistive technology', async ({
  page,
}) => {
  await login(page);
  const navigation = page.locator('.main-navigation');
  await expect(navigation.locator('[aria-current="page"]')).toHaveText('Inbox');
  await navigation.getByRole('button', { name: 'Pinned', exact: true }).click();
  await expect(navigation.locator('[aria-current="page"]')).toHaveText('Pinned');
  await navigation.getByRole('button', { name: 'Inbox', exact: true }).click();
  await newMarkdownNote(page, `Status ${Date.now()}`, 'Announced');
  await expect(page.getByRole('button', { name: 'Markdown', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.note-row-content[aria-selected="true"]')).toHaveCount(1);
  const region = page.locator('.toast-region');
  await expect(region).toHaveRole('status');
  await expect(region).toBeEmpty();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: /^Search notes/ }).fill('>Move to Trash');
  await page.keyboard.press('Enter');
  await expect(region).toContainText('Note moved to Trash');
});

test('a failed sign-in keeps focus in the form', async ({ page }) => {
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Sign in', exact: true });
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill('not-the-right-password');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(button).toBeFocused();
});

test('dialogs play an exit transition unless reduced motion is requested', async ({ page }) => {
  await login(page);
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  const close = () =>
    page.evaluate(() => {
      const dialog = document.querySelector('dialog');
      dialog?.close();
      return dialog?.getAnimations().length ?? -1;
    });
  await settings.click();
  await expect(page.locator('dialog[open]')).toBeVisible();
  expect(await close()).toBeGreaterThan(0);
  await expect(settings).toBeFocused();
  await expect(page.locator('dialog')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await settings.click();
  await expect(page.locator('dialog[open]')).toBeVisible();
  expect(await close()).toBe(0);
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(settings).toBeFocused();
});

test('signing out removes offline notes from the browser', async ({ page }) => {
  await login(page);
  await newMarkdownNote(page, `Private ${Date.now()}`, 'Only on the server after sign-out');
  const stored = () =>
    page.evaluate(async () => ({
      databases: (await indexedDB.databases()).filter(({ name }) => name?.startsWith('quickslate-'))
        .length,
      journal: Object.keys(localStorage).filter((key) => key.startsWith('quickslate-journal:'))
        .length,
    }));
  expect((await stored()).databases).toBe(1);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('dialog').getByRole('tab', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  await expect.poll(stored).toEqual({ databases: 0, journal: 0 });
});

test('sessions on the same day show sign-in and activity times', async ({ page }) => {
  await login(page);
  await page.route('**/api/auth/sessions', (route) =>
    route.fulfill({
      json: [1, 2].map((hour) => ({
        current: false,
        agent: 'Test browser',
        createdAt: `2026-01-02T0${hour}:00:00.000Z`,
        lastSeenAt: `2026-01-02T0${hour}:15:00.000Z`,
        expiresAt: '2026-02-01T01:00:00.000Z',
      })),
    }),
  );
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Account', exact: true }).click();
  const times = page.locator('.session-list small');
  await expect(times).toHaveCount(2);
  await expect(times.first()).toContainText('Signed in');
  await expect(times.first()).toContainText('Last active');
  expect(new Set(await times.allTextContents()).size).toBe(2);
});

test('failed loads show an error with Retry instead of empty lists', async ({ page }) => {
  await login(page);
  await newMarkdownNote(page, `Load errors ${Date.now()}`, 'Load errors');
  await page
    .locator('input[type=file]')
    .setInputFiles([{ name: 'kept.txt', mimeType: 'text/plain', buffer: Buffer.from('Kept') }]);
  const row = page.locator('.attachment-row', { hasText: 'kept.txt' });
  await expect(row).toBeVisible();
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  const fail = (route: Route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"server"}' });
  await page.route('**/api/notes/*/attachments', fail);
  await page.reload();
  const attachments = page.locator('.attachments');
  await expect(attachments.getByRole('alert')).toContainText(
    'The server could not complete the request.',
  );
  await expect(row).toHaveCount(0);
  await page.unroute('**/api/notes/*/attachments');
  await attachments.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(row).toBeVisible();
  await expect(attachments.getByRole('alert')).toHaveCount(0);

  await page.route('**/api/backup-status', fail);
  await page.route('**/api/auth/sessions', fail);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Backups', exact: true }).click();
  const backup = dialog.getByRole('tabpanel');
  await expect(backup.getByRole('alert')).toBeVisible();
  await expect(backup).not.toContainText('No successful backup recorded yet');
  await dialog.getByRole('tab', { name: 'Account', exact: true }).click();
  const sessions = dialog.locator('.settings-section', { hasText: 'Active sessions' });
  await expect(sessions.getByRole('alert')).toBeVisible();
  await expect(sessions.locator('.session-list > li')).toHaveCount(0);
  await page.unroute('**/api/backup-status');
  await page.route('**/api/backup-status', (route) =>
    route.fulfill({ json: { last: null, overdue: true, intervalHours: 24, retentionDays: 14 } }),
  );
  await page.unroute('**/api/auth/sessions');
  await sessions.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(sessions.getByText('This device')).toBeVisible();
  await expect(sessions.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('tab', { name: 'Backups', exact: true }).click();
  await expect(backup.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await expect(backup.getByRole('alert')).toContainText('No recent backup');
  await expect(backup.locator('.settings-status')).toBeVisible();
});

test('shortcuts work from the editor, the list and the page, and hints match them', async ({
  page,
}) => {
  await login(page);
  await expect(page.locator('.new-note kbd')).toHaveText('Alt N');
  await expect(page.locator('.commands-button kbd')).toHaveText('Ctrl K');
  await page.locator('.new-note').click();
  const visual = page.locator('.mdxeditor [contenteditable="true"]');
  await visual.click();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('combobox', { name: /^Search notes/ });
  await expect(palette).toBeVisible();
  await expect(page.getByRole('option', { name: /New note\s*Alt N/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  await expect(page.locator("[class*='linkDialog']")).toHaveCount(0);
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  const source = page.getByRole('textbox', { name: 'Markdown', exact: true });
  await source.fill('Shortcut ');
  await source.press('End');
  await page.keyboard.type('a/b?');
  await expect(source).toHaveValue('Shortcut a/b?');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  const openNote = () => new URL(page.url()).searchParams.get('note');
  const previous = openNote();
  expect(previous).toBeTruthy();
  await source.press('Alt+n');
  await expect(source).toHaveValue('');
  await expect.poll(openNote).not.toBe(previous);
  expect((await page.request.get(`/api/notes/${previous}`)).status()).toBe(200);
  await showList(page);
  await page.locator('.note-list-panel .list-heading').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('/');
  await expect(palette).toBeFocused();
  await page.keyboard.press('Escape');
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await page.keyboard.press('Shift+?');
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(help).toBeVisible();
  await expect(help).toContainText('Alt N');
  await expect(help).toContainText('is:archived');
});

test('search finds filed notes from any view and can be limited to a folder', async ({ page }) => {
  await login(page);
  const word = `findme${Date.now()}`;
  const filed = `Filed ${word}`;
  await newMarkdownNote(page, filed, `${word} lives in a folder`);
  const folderName = `Scope ${word}`;
  await newFolder(page, folderName);
  await page.getByRole('combobox', { name: 'Move to folder', exact: true }).click();
  await page.getByRole('option', { name: folderName }).click();
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await newMarkdownNote(page, `Loose ${word}`, `${word} stays in the Inbox`);
  await page.locator('.main-navigation').getByRole('button', { name: 'Inbox' }).click();
  const list = page.locator('.note-list-panel');
  await page.locator('#note-search').fill(word);
  await expect(list.getByRole('listbox').getByText(filed)).toBeVisible();
  await expect(list.getByRole('listbox').getByText(`Loose ${word}`)).toBeVisible();
  await expect(list.locator('.search-scope')).toHaveCount(0);
  await page.locator('#note-search').fill('');
  await page
    .locator('.sidebar-scroll')
    .getByRole('treeitem', { name: folderName, exact: true })
    .click();
  await page.locator('#note-search').fill(word);
  await expect(list.getByRole('listbox').getByText(`Loose ${word}`)).toBeVisible();
  await list.getByRole('button', { name: `Only in ${folderName}` }).click();
  await expect(list.getByRole('listbox').getByText(`Loose ${word}`)).toBeHidden();
  await expect(list.getByRole('listbox').getByText(filed)).toBeVisible();
  await page.locator('#note-search').fill(`${word} nothing-here`);
  await expect(list.getByText(`Nothing in ${folderName} matches.`)).toBeVisible();
  await list.getByRole('button', { name: 'Search all notes', exact: true }).click();
  await expect(list.getByRole('button', { name: `Only in ${folderName}` })).toBeVisible();
  await page.locator('#note-search').fill(word);
  await expect(list.getByRole('listbox').getByText(`Loose ${word}`)).toBeVisible();
});

test('the last visual key survives immediately closing the tab', async ({ page, context }) => {
  await login(page);
  const title = 'Close ' + Date.now();
  await newMarkdownNote(page, title, 'start');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const editor = page.locator('.prose-editor[contenteditable]');
  await editor.click();
  await page.keyboard.press('End');
  const url = page.url();
  await context.setOffline(true);
  await page.keyboard.type('XYZ');
  await page.close();
  await context.setOffline(false);
  const reopened = await context.newPage();
  await reopened.goto(url);
  await expect(reopened.locator('.prose-editor[contenteditable]')).toHaveText('startXYZ');
});

test('visual typing never writes whitespace entities into the Markdown', async ({ page }) => {
  await login(page);
  await page.locator('.new-note').click();
  const toggle = page.getByRole('button', { name: 'Visual', exact: true });
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
  await page.locator('.mdxeditor [contenteditable="true"]').click();
  await page.keyboard.type('check ');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('two ');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- item ');
  await page.keyboard.press('Enter');
  await page.keyboard.type(' second');
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  const source = page.getByRole('textbox', { name: 'Markdown', exact: true });
  const markdown = await source.inputValue();
  expect(markdown).not.toContain('&#x');
  expect(markdown).toContain('check');
  expect(markdown).toContain('second');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  await expect(source).toHaveValue(markdown);
});

test('attachments and note links are inserted at the cursor in both modes', async ({ page }) => {
  await login(page);
  const target = `Target ${Date.now()}`;
  await newMarkdownNote(page, target, 'Linked from elsewhere');
  await newMarkdownNote(page, `Host ${Date.now()}`, 'alpha\n\nomega');
  const source = page.getByRole('textbox', { name: 'Markdown', exact: true });
  const caretAfterAlpha = () =>
    source.evaluate((area: HTMLTextAreaElement) => {
      area.focus();
      area.setSelectionRange(5, 5);
    });
  const chooseTarget = async () => {
    const dialog = page.getByRole('dialog', { name: 'Link to a note' });
    await dialog.getByRole('textbox').fill(target);
    await dialog.getByRole('button', { name: target }).click();
    await expect(dialog).toBeHidden();
  };
  await caretAfterAlpha();
  await page
    .locator('input[type=file]')
    .setInputFiles([{ name: 'mid.txt', mimeType: 'text/plain', buffer: Buffer.from('Mid') }]);
  await expect(source).toHaveValue(/^alpha\n\n\[mid\.txt\]\(\/api\/attachments\/[^)]+\)\n\nomega$/);
  await caretAfterAlpha();
  await page.keyboard.type(' [[');
  await chooseTarget();
  await expect(source).toHaveValue(
    new RegExp(`^alpha \\[${target}\\]\\(/\\?note=[^)]+\\)\\n\\n\\[mid`),
  );
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const visual = page.locator('.mdxeditor [contenteditable="true"]');
  await visual.getByText('omega').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' [[');
  await chooseTarget();
  await visual.getByText('alpha').click();
  await page.keyboard.press('Home');
  await page
    .locator('input[type=file]')
    .setInputFiles([{ name: 'top.txt', mimeType: 'text/plain', buffer: Buffer.from('Top') }]);
  await expect(visual.getByRole('link', { name: 'top.txt' })).toBeVisible();
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  const markdown = await source.inputValue();
  expect(markdown).not.toMatch(/\\?\[\\?\[/);
  expect(markdown).toMatch(new RegExp(`omega \\[${target}\\]\\(/\\?note=[^)]+\\)\\s*$`));
  expect(markdown.indexOf('top.txt')).toBeLessThan(markdown.indexOf('mid.txt'));
});

test('Skip to editor waits for a linked note to load', async ({ page, browser }) => {
  await login(page);
  await newMarkdownNote(page, 'Slow restore', 'Editor focus');
  const id = new URL(page.url()).searchParams.get('note');
  const other = await browser.newPage({ storageState: { cookies, origins: [] } });
  try {
    await other.route(
      `**/api/notes/${id}`,
      async (route) => {
        await other.getByRole('link', { name: 'Skip to editor' }).press('Enter');
        await route.continue();
      },
      { times: 1 },
    );
    await other.goto(page.url());
    await expect(other.locator('.markdown-editor, .prose-editor').first()).toBeFocused();
  } finally {
    await other.close();
  }
});

test('keyboard users reach every area quickly and assistive technology hears names', async ({
  page,
}) => {
  await login(page);
  const word = `keys${Date.now()}`;
  for (const name of ['Alpha', 'Beta', 'Gamma'])
    await newMarkdownNote(page, `${name} ${word}`, `${name} body`);
  for (const name of [`Folder one ${word}`, `Folder two ${word}`]) {
    await newFolder(page, name);
  }
  await page.getByRole('combobox', { name: 'Move to folder', exact: true }).click();
  await page.getByRole('option', { name: `Folder two ${word}` }).click();
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  const tree = page.locator('.folder-tree');
  await expect(tree.locator('[tabindex="0"]')).toHaveCount(1);
  await expect(tree.getByRole('treeitem', { name: `Folder two ${word}` })).toHaveAttribute(
    'aria-description',
    /^1 note\. /,
  );
  const first = tree.getByRole('treeitem', { name: `Folder one ${word}`, exact: true });
  await first.focus();
  await page.keyboard.press('ArrowDown');
  await expect(first).not.toBeFocused();
  await expect(tree.locator('[role="treeitem"]:focus')).toHaveCount(1);
  await page.keyboard.press('ArrowUp');
  await expect(first).toBeFocused();
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'New note here' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(first).toBeFocused();
  await page.locator('.main-navigation').getByRole('button', { name: 'Inbox' }).click();
  await page.locator('#note-search').fill(word);
  const list = page.getByRole('listbox', { name: 'Inbox' });
  await expect(list.getByRole('option')).toHaveCount(3);
  await expect(list.getByRole('option', { name: `Gamma ${word}`, exact: true })).toBeVisible();
  await expect(list.locator('[role="option"][tabindex="0"]')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.workspace')).toBeVisible();
  let presses = 0;
  do {
    await page.keyboard.press('Tab');
    presses += 1;
  } while (
    presses < 10 &&
    !(await page.evaluate(() => document.activeElement?.textContent === 'Skip to editor'))
  );
  await page.keyboard.press('Enter');
  await expect(
    page.locator('.markdown-editor, .prose-editor, .empty-editor .primary').first(),
  ).toBeFocused();
  expect(presses).toBeLessThanOrEqual(10);
  await showList(page);
  await page.locator('#note-search').fill(word);
  await expect(list.getByRole('option')).toHaveCount(3);
  await list.getByRole('option').first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(list.getByRole('option', { name: `Beta ${word}` })).toBeFocused();
  await page.keyboard.press('End');
  await expect(list.getByRole('option', { name: `Alpha ${word}` })).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.type('b');
  await expect(list.getByRole('option', { name: `Beta ${word}` })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Give it a title, if you like')).toHaveValue(`Beta ${word}`);
  await expect(page.getByLabel('Give it a title, if you like')).toBeFocused();
  await expect(page).toHaveTitle(`Beta ${word} – QuickSlate`);
  await expect(
    page.getByRole('heading', { level: 1, name: `Beta ${word}`, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('group', { name: 'Toggle editor mode' })).toBeVisible();
  const editor = await new AxeBuilder({ page })
    .include('.editor-panel')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(editor.violations).toEqual([]);
  expect(editor.incomplete).toEqual([]);
  await page.locator('.list-tab[aria-pressed="false"]').press('Enter');
  await expect(page).toHaveTitle('Inbox – QuickSlate');
  await expect(list.getByRole('option', { name: `Beta ${word}` })).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(list.getByRole('option')).toHaveCount(2);
  await expect(list.getByRole('option', { name: `Alpha ${word}` })).toBeFocused();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(list.getByRole('option')).toHaveCount(3);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('>Settings');
  await page.keyboard.press('Enter');
  const tabs = page.getByRole('dialog').getByRole('tablist');
  const general = tabs.getByRole('tab', { name: 'General' });
  await expect(general).toHaveAttribute('aria-selected', 'true');
  await expect(general).toHaveAttribute('aria-controls', 'settings-panel');
  await general.focus();
  await page.keyboard.press('ArrowDown');
  const appearance = tabs.getByRole('tab', { name: 'Appearance' });
  await expect(appearance).toBeFocused();
  await expect(appearance).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Appearance' })).toBeVisible();
  await page.keyboard.press('End');
  await expect(tabs.getByRole('tab', { name: 'About' })).toHaveAttribute('aria-selected', 'true');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  }
  await page.keyboard.press('Escape');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  }
});

test('back and forward move between notes and views, and changes can be undone', async ({
  page,
}) => {
  await page.clock.install();
  await login(page);
  const word = `hist${Date.now()}`;
  const title = page.getByLabel('Give it a title, if you like');
  const heading = page.locator('.list-heading h1');
  const source = page.getByRole('textbox', { name: 'Markdown', exact: true });
  await newMarkdownNote(page, `First ${word}`, 'one');
  await source.fill('one, edited');
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await newMarkdownNote(page, `Second ${word}`, 'two');
  await page.goBack();
  await expect(title).toHaveValue(`First ${word}`);
  await page.goForward();
  await expect(title).toHaveValue(`Second ${word}`);
  await page
    .locator('.sidebar-bottom')
    .getByRole('button', { name: 'Archive', exact: true })
    .click();
  await expect(heading).toHaveText('Archive');
  await page.reload();
  await expect(heading).toHaveText('Archive');
  await expect(title).toHaveValue(`Second ${word}`);
  await page.goBack();
  await expect(heading).toHaveText('Inbox');
  await expect(title).toHaveValue(`Second ${word}`);
  const toast = page.locator('.toast');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Archive note', exact: true }).click();
  await expect(toast).toContainText('Note archived');
  await toast.hover();
  await page.clock.runFor(10_500);
  await expect(toast).toBeVisible();
  await toast.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(toast).toBeHidden();
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await showList(page);
  await page.locator('#note-search').fill(word);
  const list = page.getByRole('listbox', { name: 'Inbox' });
  await expect(list.getByRole('option')).toHaveCount(2);
  const selectNotes = page.getByRole('button', { name: 'Select notes', exact: true });
  await selectNotes.click();
  await expect(selectNotes).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Move selected notes to Trash', exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Select all', exact: true }).click();
  await expect(page.locator('.list-caption > span').first()).toHaveText('2 selected');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(selectNotes).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.note-checkbox')).toHaveCount(0);
  await selectNotes.click();
  await list.getByRole('option').first().click();
  await page.getByRole('button', { name: 'Move selected notes to Trash', exact: true }).click();
  await expect(toast).toContainText('1 note moved to Trash');
  await expect(list.getByRole('option')).toHaveCount(1);
  await toast.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(list.getByRole('option')).toHaveCount(2);
  await expect(selectNotes).toHaveAttribute('aria-pressed', 'false');
  await selectNotes.click();
  await list.getByRole('option').first().click();
  await page.getByRole('button', { name: 'Archive selected notes', exact: true }).click();
  await expect(toast).toContainText('1 note archived');
  await toast.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(list.getByRole('option')).toHaveCount(2);
  await list.getByRole('option', { name: `First ${word}` }).click();
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  await expect(source).toHaveValue('one, edited');
  await page.getByRole('button', { name: 'Version history', exact: true }).click();
  await page.locator('.history-list button').first().click();
  await expect(page.locator('.revision-preview pre')).toContainText('one');
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await expect(source).toHaveValue('one');
  await toast.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(source).toHaveValue('one, edited');
  await expect(page.locator('.sync-state')).toHaveText('Saved');
});

test('motion stays quiet: no list replay, delayed tooltips, an editor skeleton without layout shift', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const target = window as unknown as { layoutShift: number };
    target.layoutShift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as unknown as { value: number; sources: { node?: Node }[] };
        const inEditor = shift.sources.some(
          (source) =>
            source.node instanceof Element &&
            source.node.closest('.editor-panel') &&
            !source.node.closest('.sync-state'),
        );
        if (inEditor) target.layoutShift += shift.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.route('**/assets/visual-editor-*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await page.clock.install();
  await login(page);
  await expect(page.locator('.note-list')).toHaveAttribute('aria-busy', 'false');
  await page.evaluate(() => {
    (window as unknown as { layoutShift: number }).layoutShift = 0;
  });
  await page.locator('.new-note').click();
  const toggle = page.getByRole('button', { name: 'Visual', exact: true });
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
  await expect(page.locator('.skeleton-toolbar')).toBeVisible();
  await expect(page.locator('.mdxeditor')).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { layoutShift: number }).layoutShift),
  ).toBeLessThan(0.01);
  await expect(page.locator('.note-row.is-new')).toHaveCount(1);
  const rowAnimations = () =>
    page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(
            (animation) =>
              animation.effect instanceof KeyframeEffect &&
              animation.effect.target instanceof Element &&
              animation.effect.target.closest('.note-row'),
          ).length,
    );
  await page.locator('.main-navigation').getByRole('button', { name: 'All notes' }).click();
  await expect(page.locator('.list-heading h1')).toHaveText('All notes');
  await expect(page.locator('.note-row').first()).toBeVisible();
  expect(await rowAnimations()).toBe(0);
  await page.locator('.note-list-panel').getByRole('tab').first().click();
  const history = page.getByRole('button', { name: 'Version history', exact: true });
  await page.mouse.move(0, 0);
  await page.clock.runFor(500);
  await history.hover();
  await page.clock.runFor(200);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await expect(page.getByRole('tooltip')).toHaveText('Version history');
  await page.mouse.move(0, 0);
  await page.clock.runFor(500);
  await page.getByRole('button', { name: 'More actions', exact: true }).focus();
  await expect(page.getByRole('tooltip')).toHaveText('More actions', { timeout: 300 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.main-navigation').getByRole('button', { name: 'Inbox' }).click();
  await expect(page.locator('.list-heading h1')).toHaveText('Inbox');
  await expect(page.locator('.loading-state')).toHaveCount(0);
  await page.locator('.new-note').click();
  await expect(page.locator('.note-row.is-new')).toHaveCount(1);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('the quick switcher opens notes, folders, tags and views by name', async ({
  page,
  context,
}) => {
  await login(page);
  const word = `switch${Date.now()}`;
  const palette = page.getByRole('combobox', { name: /^Search notes/ });
  const open = async (query: string) => {
    await page.keyboard.press('Control+k');
    await palette.fill(query);
  };
  await newMarkdownNote(page, `Quarterly plan ${word}`, `Budget ${word}`);
  await page.getByRole('combobox', { name: 'Add a tag', exact: true }).fill(word);
  await page.getByRole('combobox', { name: 'Add a tag', exact: true }).press('Enter');
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await newFolder(page, `Plans ${word}`);
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('group', { name: 'Recent notes' })).toContainText(
    `Quarterly plan ${word}`,
  );
  await palette.fill(`qplan ${word}`.slice(0, 5));
  await expect(
    page.getByRole('group', { name: 'Notes' }).getByRole('option').first(),
  ).toBeVisible();
  await palette.fill(`Quarterly plan ${word}`);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Give it a title, if you like')).toHaveValue(
    `Quarterly plan ${word}`,
  );
  await open(`/Plans ${word}`);
  await expect(page.getByRole('group', { name: 'Notes' })).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('.list-heading h1')).toHaveText(`Plans ${word}`);
  await open(`#${word}`);
  await page.keyboard.press('Enter');
  await expect(page.locator('.list-heading h1')).toHaveText(`# ${word}`);
  await open('Archive');
  await page.getByRole('group', { name: 'Go to' }).getByRole('option', { name: 'Archive' }).click();
  await expect(page.locator('.list-heading h1')).toHaveText('Archive');
  await open(`Budget ${word}`);
  await expect(page.getByRole('option', { name: `Quarterly plan ${word}` })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await context.setOffline(true);
  await open(`Quarterly plan ${word}`);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Give it a title, if you like')).toHaveValue(
    `Quarterly plan ${word}`,
  );
  await context.setOffline(false);
});

test('menus, commands and settings carry decorative icons next to their labels', async ({
  page,
}) => {
  await login(page);
  await newMarkdownNote(page, `Icons ${Date.now()}`, 'Body');
  const unlabelled = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('button, a[href]')]
        .filter((element) => (element as HTMLElement).offsetParent !== null)
        .filter((element) => !element.textContent?.trim() && !element.getAttribute('aria-label'))
        .map((element) => element.outerHTML.slice(0, 80)),
    );
  expect(await unlabelled()).toEqual([]);
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  const items = page.getByRole('menuitem');
  await expect(items.first()).toBeVisible();
  for (const item of await items.all()) {
    await expect(item.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  }
  await expect(page.getByRole('menuitem', { name: 'Duplicate note', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: /^Search notes/ }).fill('>');
  await expect(page.getByRole('dialog').getByRole('option').first()).toBeVisible();
  for (const option of await page.getByRole('dialog').getByRole('option').all()) {
    await expect(option.locator('svg.palette-icon')).toHaveCount(1);
  }
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  for (const tab of await page.getByRole('tab').all()) {
    await expect(tab.locator('svg[aria-hidden="true"]')).toHaveCount(1);
  }
  await expect(page.getByRole('tab', { name: 'Appearance', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await showList(page);
  await page.getByRole('button', { name: 'Select notes' }).click();
  const move = page.getByRole('button', { name: 'Move selected notes', exact: true });
  await expect(move).toBeVisible();
  await expect(move.locator('.bulk-label')).toHaveText('Move');
  expect(await unlabelled()).toEqual([]);
});

test('folders behave like an Explorer tree with inline rename and a context menu', async ({
  page,
}) => {
  await login(page);
  const word = `tree${Date.now()}`;
  const tree = page.getByRole('tree', { name: 'Folders' });
  const item = (name: string) => tree.getByRole('treeitem', { name, exact: true });
  await newFolder(page, `Work ${word}`);
  await newFolder(page, `Home ${word}`);
  await page.getByRole('button', { name: 'New folder', exact: true }).click();
  await page.getByLabel('Folder name').fill(`work ${word}`);
  await page.getByLabel('Folder name').press('Enter');
  await expect(page.getByRole('alert')).toHaveText('A folder with this name is already here.');
  await page.getByLabel('Folder name').press('Escape');
  await expect(page.getByLabel('Folder name')).toHaveCount(0);

  await item(`Work ${word}`).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New subfolder' }).click();
  await page.getByLabel('Folder name').fill(`Projects ${word}`);
  await page.getByLabel('Folder name').press('Enter');
  await expect(item(`Projects ${word}`)).toBeFocused();
  await expect(item(`Projects ${word}`)).toHaveAttribute('aria-level', '2');
  await expect(item(`Work ${word}`)).toHaveAttribute('aria-expanded', 'true');

  await page.keyboard.press('F2');
  await page.getByLabel('Folder name').fill(`Plans ${word}`);
  await page.getByLabel('Folder name').press('Enter');
  await expect(item(`Plans ${word}`)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(item(`Work ${word}`)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(item(`Work ${word}`)).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(item(`Plans ${word}`)).toBeFocused();

  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Move to…' }).click();
  await page.getByRole('combobox', { name: 'Parent folder' }).click();
  await page.getByRole('option', { name: `Home ${word}` }).click();
  await page.getByRole('button', { name: 'Apply changes', exact: true }).click();
  await expect(item(`Plans ${word}`)).toHaveAttribute('aria-level', '2');
  await expect(item(`Home ${word}`)).toHaveAttribute('aria-expanded', 'true');

  await item(`Plans ${word}`).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New note here' }).click();
  await expect(page.getByRole('combobox', { name: 'Move to folder', exact: true })).toContainText(
    `Plans ${word}`,
  );

  await item(`Home ${word}`).focus();
  await page.keyboard.press('Delete');
  await expect(item(`Home ${word}`)).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('Folder moved to Trash');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(item(`Home ${word}`)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('folders reorder and nest by drag and drop or with Alt and the arrow keys', async ({
  page,
}) => {
  await login(page);
  const word = `order${Date.now()}`;
  const tree = page.getByRole('tree', { name: 'Folders' });
  const item = (name: string) => tree.getByRole('treeitem', { name, exact: true });
  const [a, b, c] = ['A', 'B', 'C'].map((letter) => `${letter} ${word}`) as [
    string,
    string,
    string,
  ];
  for (const name of [a, b, c]) await newFolder(page, name);
  const order = async () =>
    (await tree.getByRole('treeitem').allTextContents()).filter((text) => text.includes(word));
  await expect.poll(order).toEqual([a, b, c]);

  const drag = async (source: Locator, zone: 'before' | 'inside') => {
    const target = item(a);
    const points = await target.evaluate(
      (row, { name, zone }) => {
        const start = Array.from(row.parentElement?.querySelectorAll('[data-name]') ?? []).find(
          (element) => element.getAttribute('data-name') === name,
        );
        if (!start) throw new Error('missing drag source');
        row.scrollIntoView({ block: 'center', behavior: 'instant' });
        const point = (element: Element, before = false) => {
          const box = element.getBoundingClientRect();
          const x = box.left + box.width / 2;
          const y = box.top + (before ? 3 : box.height / 2);
          if (!element.contains(document.elementFromPoint(x, y)))
            throw new Error('covered folder row');
          return { x, y };
        };
        return { from: point(start), to: point(row, zone === 'before') };
      },
      { name: await source.getAttribute('data-name'), zone },
    );
    await page.mouse.move(points.from.x, points.from.y);
    await page.mouse.down();
    await page.mouse.move(points.to.x, points.to.y, { steps: 8 });
    await expect(target).toHaveAttribute('data-drop', zone);
    await page.mouse.up();
  };
  await drag(item(c), 'before');
  await expect.poll(order).toEqual([c, a, b]);

  await item(c).focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect.poll(order).toEqual([a, c, b]);
  await expect(item(c)).toBeFocused();

  await drag(item(b), 'inside');
  await expect(item(b)).toHaveAttribute('aria-level', '2');
  await expect(item(a)).toHaveAttribute('aria-expanded', 'true');
  await page.reload();
  await expect.poll(order).toEqual([a, b, c]);
  await expect(item(b)).toHaveAttribute('aria-level', '2');
});

test('folder contents show a breadcrumb, subfolders, layouts and sorting', async ({ page }) => {
  await login(page);
  const word = `browse${Date.now()}`;
  const tree = page.getByRole('tree', { name: 'Folders' });
  const parent = `Parent ${word}`;
  const child = `Child ${word}`;
  await newFolder(page, parent);
  await tree.getByRole('treeitem', { name: parent }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'New subfolder' }).click();
  await page.getByLabel('Folder name').fill(child);
  await page.getByLabel('Folder name').press('Enter');
  await tree.getByRole('treeitem', { name: parent }).click();
  for (const title of [`Beta ${word}`, `Alpha ${word}`]) {
    await showList(page);
    await page.getByRole('button', { name: 'New note', exact: true }).first().click();
    await page.getByLabel('Give it a title, if you like').fill(title);
    await expect(page.locator('.sync-state')).toHaveText('Saved');
  }
  await showList(page);
  const crumbs = page.getByRole('navigation', { name: 'Folder path' });
  await expect(crumbs.getByRole('heading', { name: parent })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const subfolders = page.getByRole('list', { name: 'Subfolders' });
  await subfolders.getByRole('button', { name: new RegExp(child) }).click();
  await expect(crumbs.getByRole('heading', { name: child })).toBeVisible();
  await crumbs.getByRole('button', { name: `Folders in ${parent}` }).click();
  await expect(page.getByRole('menuitemradio', { name: child })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.keyboard.press('Escape');
  await crumbs.getByRole('button', { name: parent, exact: true }).click();
  await expect(crumbs.getByRole('heading', { name: parent })).toBeVisible();

  const list = page.getByRole('listbox', { name: parent });
  const titles = () => list.locator('.note-row-title span:first-child').allTextContents();
  await expect.poll(titles).toEqual([`Alpha ${word}`, `Beta ${word}`]);
  await page.getByRole('button', { name: 'Sort: Last modified' }).click();
  await page.getByRole('menuitemradio', { name: 'Name' }).click();
  await expect.poll(titles).toEqual([`Alpha ${word}`, `Beta ${word}`]);
  await page.getByRole('button', { name: 'Sort: Name' }).click();
  await page.getByRole('menuitemradio', { name: 'Date created' }).click();
  await expect.poll(titles).toEqual([`Alpha ${word}`, `Beta ${word}`]);
  await page.getByRole('button', { name: 'Sort: Date created' }).click();
  await page.getByRole('menuitemradio', { name: 'Name' }).click();

  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Details', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.details-header')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Give it a title, if you like')).toBeVisible();
  await showList(page);
  await expect(page.locator('.details-header')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sort: Name' })).toBeVisible();
  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  await expect(page.locator('.note-list.layout-grid')).toBeVisible();
  const first = page.getByRole('option', { name: `Alpha ${word}` });
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('option', { name: `Beta ${word}` })).toBeFocused();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.getByRole('button', { name: 'Sort: Name' }).click();
  await page.getByRole('menuitemradio', { name: 'Last modified' }).click();
});

test('notes show inside the folder tree and open without changing the list', async ({ page }) => {
  await login(page);
  const word = `leaf${Date.now()}`;
  const tree = page.getByRole('tree', { name: 'Folders' });
  const item = (name: string) => tree.getByRole('treeitem', { name, exact: true });
  const title = page.getByLabel('Give it a title, if you like');
  await newFolder(page, `Shelf ${word}`);
  await newFolder(page, `Other ${word}`);
  for (const name of [`Second ${word}`, `First ${word}`]) {
    await item(`Shelf ${word}`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'New note here' }).click();
    await title.fill(name);
    await expect(page.locator('.sync-state')).toHaveText('Saved');
  }
  await page.locator('.main-navigation').getByRole('button', { name: 'Inbox' }).click();
  await expect(item(`First ${word}`)).toHaveAttribute('aria-level', '2');
  const names = async () =>
    (
      await tree
        .getByRole('treeitem')
        .evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.name ?? ''))
    ).filter((text) => text.includes(word));
  await expect
    .poll(names)
    .toEqual([`Shelf ${word}`, `First ${word}`, `Second ${word}`, `Other ${word}`]);

  await item(`Second ${word}`).click();
  await expect(title).toHaveValue(`Second ${word}`);
  await expect(page.locator('.list-heading h1')).toHaveText('Inbox');
  await expect(item(`Second ${word}`)).toHaveAttribute('aria-selected', 'true');

  await item(`Second ${word}`).focus();
  await page.keyboard.press('F2');
  await page.getByLabel('Note title').fill(`Renamed ${word}`);
  await page.getByLabel('Note title').press('Enter');
  await expect(title).toHaveValue(`Renamed ${word}`);
  await expect(item(`Renamed ${word}`)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(item(`Shelf ${word}`)).toBeFocused();

  await item(`First ${word}`).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin' }).click();
  await expect(item(`First ${word}`).locator('.note-node-pin')).toBeVisible();

  await item(`First ${word}`).dragTo(item(`Other ${word}`));
  await expect
    .poll(names)
    .toEqual([`Shelf ${word}`, `Renamed ${word}`, `Other ${word}`, `First ${word}`]);

  await item(`Shelf ${word}`).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(item(`Renamed ${word}`)).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: /^Search notes/ }).fill(`Renamed ${word}`);
  await page.keyboard.press('Enter');
  await expect(item(`Renamed ${word}`)).toHaveAttribute('aria-selected', 'true');
  await expect(item(`Shelf ${word}`)).toHaveAttribute('aria-expanded', 'true');

  const toggle = page.getByRole('button', { name: 'Show notes in folders' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(item(`Renamed ${word}`)).toHaveCount(0);
  await page.reload();
  await expect(item(`Shelf ${word}`)).toBeVisible();
  await expect(item(`Renamed ${word}`)).toHaveCount(0);
  await page.getByRole('button', { name: 'Show notes in folders' }).click();
  await expect(item(`Renamed ${word}`)).toBeVisible();
});

test('notes in no folder sit at the root of the tree and the list search names its scope', async ({
  page,
}) => {
  await login(page);
  const word = `inbox${Date.now()}`;
  const tree = page.getByRole('tree', { name: 'Folders' });
  const item = (name: string) => tree.getByRole('treeitem', { name, exact: true });
  const loose = `0 Loose ${word}`;
  await newMarkdownNote(page, loose, 'In no folder');
  await showList(page);
  await expect(page.getByRole('searchbox', { name: 'Search in Inbox', exact: true })).toBeVisible();
  const notesInTree = page.getByRole('button', { name: 'Show notes in folders' });
  if ((await notesInTree.getAttribute('aria-pressed')) !== 'true') await notesInTree.click();
  await expect(item('Inbox')).toHaveCount(0);
  await expect(page.locator('.sidebar').getByRole('button', { name: 'Inbox' })).toHaveCount(1);
  await expect(item(loose)).toHaveAttribute('aria-level', '1');
  await page.reload();
  await expect(item(loose)).toBeVisible();

  await item(loose).click();
  await expect(page.getByLabel('Give it a title, if you like')).toHaveValue(loose);

  const folderName = `Shelf ${word}`;
  await newFolder(page, folderName);
  const drag = async (target: Locator) => {
    const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
    await item(loose).dispatchEvent('dragstart', { dataTransfer });
    await target.dispatchEvent('dragover', { dataTransfer });
    await target.dispatchEvent('drop', { dataTransfer });
  };
  await drag(item(folderName));
  await expect(item(loose)).toHaveAttribute('aria-level', '2');
  await item(loose).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(item(folderName)).toBeFocused();
  await drag(page.locator('.main-navigation').getByRole('button', { name: 'Inbox' }));
  await expect(item(loose)).toHaveAttribute('aria-level', '1');
});

test('notes open in tabs with preview, pin, close and reload', async ({ page, context }) => {
  await login(page);
  const word = `tab${Date.now()}`;
  const title = page.getByLabel('Give it a title, if you like');
  const strip = page.getByRole('tablist', { name: 'Open notes' });
  const tab = (name: string) => strip.getByRole('tab', { name: `${name} ${word}`, exact: true });
  for (const name of ['Alpha', 'Beta', 'Gamma', 'Delta']) {
    await page.locator('.new-note').click();
    await title.fill(`${name} ${word}`);
    await expect(page.locator('.sync-state')).toHaveText('Saved');
  }
  await expect(tab('Delta')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Alt+w');
  await expect(tab('Delta')).toHaveCount(0);
  await expect(title).toHaveValue(`Gamma ${word}`);
  await page.keyboard.press('Alt+w');
  await expect(title).toHaveValue(`Beta ${word}`);

  const row = (name: string) =>
    page.locator('.note-list-panel').getByRole('option', { name: new RegExp(`^${name} ${word}`) });
  await showList(page);
  await row('Gamma').click();
  await expect(tab('Gamma')).toHaveClass(/\bpreview\b/);
  await showList(page);
  await row('Delta').click();
  await expect(tab('Gamma')).toHaveCount(0);
  await expect(tab('Delta')).toHaveClass(/\bpreview\b/);
  await tab('Delta').dblclick();
  await expect(tab('Delta')).not.toHaveClass(/\bpreview\b/);
  await showList(page);
  await row('Gamma').click();
  await title.fill(`Gamma ${word}`);
  await title.press('End');
  await page.keyboard.type(' ');
  await page.keyboard.press('Backspace');
  await expect(tab('Gamma')).not.toHaveClass(/\bpreview\b/);

  await tab('Alpha').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin tab' }).click();
  const pinned = strip.getByRole('tab').first();
  await expect(pinned).toHaveAccessibleName(`Alpha ${word}`);
  await expect(pinned).toHaveClass(/\bpinned\b/);

  await tab('Beta').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Close others' }).click();
  await expect(tab('Delta')).toHaveCount(0);
  await expect(tab('Gamma')).toHaveCount(0);
  await expect(tab('Alpha')).toBeVisible();

  await tab('Beta').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(tab('Alpha')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(title).toHaveValue(`Alpha ${word}`);

  await page.reload();
  await expect(tab('Alpha')).toHaveAttribute('aria-selected', 'true');
  await expect(tab('Beta')).toBeVisible();
  await expect(page.getByLabel('Give it a title, if you like')).toHaveValue(`Alpha ${word}`);

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await title.fill(`Alpha offline ${word}`);
  const offlineTab = strip.getByRole('tab', { name: `Alpha offline ${word}`, exact: true });
  await expect(offlineTab).toHaveClass(/\bunsaved\b/);
  await context.setOffline(false);
  await expect(offlineTab).not.toHaveClass(/\bunsaved\b/);
  await expect(page.locator('.sync-state > span').first()).toHaveText('Saved');

  await page.locator('.breadcrumbs span').first().dblclick();
  await title.click();
  await tab('Beta').click({ button: 'middle' });
  await expect(tab('Beta')).toHaveCount(0);
  await expect(title).toHaveValue(`Alpha offline ${word}`);
  await offlineTab.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Unpin tab' }).click();
  await page.keyboard.press('Alt+w');
  await expect(offlineTab).toHaveCount(0);
});

test('compact mode reveals navigation from the edge and split view shows two notes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await login(page);
  const word = `split${Date.now()}`;
  const title = page.getByLabel('Give it a title, if you like');
  const strip = page.getByRole('tablist', { name: 'Open notes' });
  for (const name of ['Left', 'Right', 'Third']) {
    await page.locator('.new-note').click();
    await title.fill(`${name} ${word}`);
    await expect(page.locator('.sync-state').first()).toContainText('Saved');
  }

  await page.getByRole('button', { name: 'Compact mode', exact: true }).click();
  const sidebar = page.locator('.sidebar');
  await expect(sidebar).toBeHidden();
  await expect(page.locator('.note-list-panel')).toBeHidden();
  expect(
    (await page.locator('.editor-panel:not(.split-secondary)').boundingBox())?.width,
  ).toBeGreaterThan(1300);
  await page.mouse.move(700, 400);
  await page.mouse.move(3, 400);
  await expect(sidebar).toBeVisible();
  await page.mouse.move(1100, 400);
  await expect(sidebar).toBeHidden();
  await page.locator('.editor-panel:not(.split-secondary)').click({ position: { x: 600, y: 400 } });
  await page.keyboard.press('Escape');
  await page.locator('body').press('/');
  await expect(page.getByRole('combobox', { name: /^Search notes/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Exit compact mode', exact: true }).click();
  await expect(sidebar).toBeVisible();

  const tab = (name: string) => strip.getByRole('tab', { name: `${name} ${word}`, exact: true });
  await tab('Right').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open to the side' }).click();
  const side = page.getByRole('region', { name: 'Side note' });
  await expect(side.getByLabel('Give it a title, if you like')).toHaveValue(`Right ${word}`);
  await expect(
    page
      .getByRole('region', { name: 'Editor', exact: true })
      .getByLabel('Give it a title, if you like'),
  ).toHaveValue(`Third ${word}`);
  await side.getByLabel('Give it a title, if you like').fill(`Right edited ${word}`);
  await expect(strip.getByRole('tab', { name: `Right edited ${word}`, exact: true })).toBeVisible();
  await side.getByRole('button', { name: 'Close side note' }).click();
  await expect(side).toHaveCount(0);

  await tab('Left').hover();
  await page.mouse.down();
  await page.mouse.move(900, 300, { steps: 5 });
  const drop = page.locator('.split-drop');
  await expect(drop).toBeVisible();
  await drop.hover();
  await page.mouse.move(1100, 400, { steps: 5 });
  await page.mouse.up();
  await expect(side.getByLabel('Give it a title, if you like')).toHaveValue(`Left ${word}`);

  await page.setViewportSize({ width: 1100, height: 900 });
  await expect(side).toHaveCount(0);
  await page.setViewportSize({ width: 1400, height: 900 });
  await side.getByRole('button', { name: 'Close side note' }).click();
});

test('tags are picked from a combobox and typed inline with # autocomplete', async ({ page }) => {
  await page.clock.install();
  await login(page);
  const word = `tg${Date.now()}`;
  const title = page.getByLabel('Give it a title, if you like');
  const picker = page.getByRole('combobox', { name: 'Add a tag' });
  const chips = page.locator('.note-metadata .tag-chip');
  await page.locator('.new-note').click();
  await title.fill(`Tagged ${word}`);
  await picker.fill(`${word}trip`);
  await expect(page.getByRole('option', { name: `Create “${word}trip”` })).toBeVisible();
  await picker.press(',');
  await expect(chips).toHaveText([`${word}trip`]);
  await picker.evaluate((element, text) => {
    const data = new DataTransfer();
    data.setData('text', text);
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, `${word}alpha, #${word}beta`);
  await expect(chips).toHaveText([`${word}trip`, `${word}alpha`, `${word}beta`]);
  await picker.press('Backspace');
  await expect(chips).toHaveText([`${word}trip`, `${word}alpha`]);
  await expect(page.locator('datalist')).toHaveCount(0);
  await expect(page.locator('.sync-state').first()).toContainText('Saved');

  await page.reload();
  await page.locator('.new-note').click();
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  const source = page.getByRole('textbox', { name: 'Markdown', exact: true });
  await source.pressSequentially(`Plan #${word}t`);
  const menu = page.getByRole('listbox', { name: 'Tag suggestions' });
  await expect(menu.getByRole('option').first()).toHaveAccessibleName(
    new RegExp(`^${word}trip, 1 note`),
  );
  await expect(source).toHaveAttribute('aria-activedescendant', /.+/);
  await source.press('Enter');
  await expect(source).toHaveValue(`Plan #${word}trip `);
  await expect(chips).toHaveText([`${word}trip`]);
  await source.pressSequentially(`and #${word}inline.`);
  await expect(chips).toHaveText([`${word}trip`, `${word}inline`]);
  await source.fill('Plan without tags');
  await expect(chips).toHaveCount(0);

  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const prose = page.locator('.prose-editor[contenteditable]');
  await prose.click();
  await page.keyboard.press('End');
  await page.keyboard.type(` #${word}al`);
  await expect(menu.getByRole('option').first()).toHaveAccessibleName(new RegExp(`^${word}alpha`));
  await page.keyboard.press('Tab');
  await expect(prose).toContainText(`#${word}alpha`);
  await expect(chips).toHaveText([`${word}alpha`]);
  await expect(menu).toHaveCount(0);
  await page.keyboard.type(`#${word}`);
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await page.clock.runFor(300);
  await expect(menu).toHaveCount(0);
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  await expect(source).toHaveValue(new RegExp(`^Plan without tags #${word}alpha #${word}$`));
});

test('tags nest in the sidebar and rename, colour and delete with undo', async ({ page }) => {
  await login(page);
  const word = `sb${Date.now()}`;
  const chips = page.locator('.note-metadata .tag-chip');
  await page.locator('.new-note').click();
  await page.getByLabel('Give it a title, if you like').fill(`Sidebar ${word}`);
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  const source = page.getByRole('textbox', { name: 'Markdown', exact: true });
  await source.fill(`Meet #${word}/notes about #${word}`);
  await expect(chips).toHaveText([`${word}/notes`, word]);
  await expect(page.locator('.sync-state').first()).toContainText('Saved');
  await page.reload();
  const parent = page.locator(`.tag-navigation [data-tag="${word}"]`);
  const child = page.locator(`.tag-navigation [data-tag="${word}/notes"]`);
  await expect(parent).toContainText(word);
  await expect(child).toHaveText(/^notes/);
  await expect(page.getByRole('button', { name: 'New tag' })).toHaveCount(0);

  await parent.focus();
  await page.keyboard.press('F2');
  const input = page.getByRole('textbox', { name: 'Tag name' });
  await input.fill(`${word} x`);
  await input.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Tag names cannot contain spaces.');
  await input.fill(`${word}r`);
  await input.press('Enter');
  await expect(page.getByText('Tag renamed in 1 note.')).toBeVisible();
  const renamed = page.locator(`.tag-navigation [data-tag="${word}r"]`);
  await expect(renamed).toBeFocused();
  await expect(page.locator(`.tag-navigation [data-tag="${word}r/notes"]`)).toBeVisible();
  await expect(parent).toHaveCount(0);

  await renamed.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Change colour' }).click();
  await page.getByRole('menuitemradio', { name: 'Teal' }).click();
  await expect(renamed.locator('.tag-dot.tag-colour-teal')).toBeVisible();
  await renamed.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit tag…' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit tag' });
  await expect(edit.getByRole('textbox', { name: 'Tag name' })).toHaveValue(`${word}r`);
  await expect(edit.getByRole('radio', { name: 'Teal' })).toBeChecked();
  const indigo = edit.getByRole('radio', { name: 'Indigo' });
  await edit
    .locator('.colour-swatch', { has: page.getByRole('radio', { name: 'Indigo' }) })
    .click();
  await expect(indigo).toBeChecked();
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(edit).toHaveCount(0);
  await expect(renamed.locator('.tag-dot.tag-colour-indigo')).toBeVisible();

  await renamed.click();
  await page
    .locator('.note-row')
    .filter({ hasText: `Sidebar ${word}` })
    .locator('.note-row-content')
    .click();
  await page.getByRole('button', { name: 'Markdown', exact: true }).click();
  await expect(source).toHaveValue(`Meet #${word}r/notes about #${word}r`);
  await expect(chips).toHaveText([`${word}r/notes`, `${word}r`]);

  await renamed.focus();
  await page.keyboard.press('Delete');
  await expect(page.getByText(`Tag “${word}r” deleted.`)).toBeVisible();
  await expect(source).toHaveValue(`Meet #${word}r/notes about ${word}r`);
  await expect(chips).toHaveText([`${word}r/notes`]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(source).toHaveValue(`Meet #${word}r/notes about #${word}r`);
  await expect(chips).toHaveText([`${word}r/notes`, `${word}r`]);
  await expect(renamed.locator('.tag-dot.tag-colour-indigo')).toBeVisible();
});

test('oversized tag undo explains the limit before posting', async ({ page }) => {
  await login(page);
  const word = `oversize${Date.now()}`;
  await newMarkdownNote(page, word, `#${word}`);
  await page.reload();
  await page.route('**/api/tags', (route) =>
    route.fulfill({
      json: {
        name: word,
        colour: null,
        notes: Array.from({ length: 2 }, () => ({
          id: crypto.randomUUID(),
          version: 2,
          tags: [word],
          content: '漢'.repeat(1_600_000),
        })),
      },
    }),
  );
  let posted = false;
  await page.route('**/api/tags/restore', (route) => {
    posted = true;
    return route.abort();
  });
  await page.locator(`.tag-navigation [data-tag="${word}"]`).press('Delete');
  await expect(
    page.getByText('Tag deleted. Too much data to undo at once. Reapply the tag manually.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
  expect(posted).toBe(false);
});

test('several tags filter the list as removable chips, with search and rows showing three tags', async ({
  page,
}) => {
  await login(page);
  const word = `mf${Date.now()}`;
  const source = page.getByRole('textbox', { name: 'Markdown', exact: true });
  for (const [title, body] of [
    [`Both ${word}`, `#${word}a #${word}b #${word}c #${word}d`],
    [`Only ${word}`, `#${word}a`],
  ] as const) {
    await page.locator('.new-note').click();
    await page.getByLabel('Give it a title, if you like').fill(title);
    await page.getByRole('button', { name: 'Markdown', exact: true }).click();
    await source.fill(body);
    await expect(page.locator('.sync-state').first()).toContainText('Saved');
  }
  const rows = page.locator('.note-row');
  await page.getByRole('button', { name: 'All notes' }).click();
  const bothRow = rows.filter({ hasText: `Both ${word}` });
  await expect(bothRow.locator('.note-tags > span')).toHaveText([
    `${word}a`,
    `${word}b`,
    `${word}c`,
    '+1',
  ]);

  const tagA = page.locator(`.tag-navigation [data-tag="${word}a"]`);
  const tagB = page.locator(`.tag-navigation [data-tag="${word}b"]`);
  await tagA.click();
  await expect(rows).toHaveCount(2);
  await tagB.click({ modifiers: ['ControlOrMeta'] });
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(`Both ${word}`);
  const filters = page.getByRole('group', { name: 'Tag filters' });
  await expect(filters.getByRole('button')).toHaveText([`${word}a`, `${word}b`]);
  await expect(tagB).toHaveAttribute('aria-current', 'page');

  await page.getByRole('searchbox', { name: /^Search in / }).fill('Only');
  await expect(rows).toHaveCount(0);
  await filters.getByRole('button', { name: `Remove filter #${word}b` }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(`Only ${word}`);
  await page.getByRole('searchbox', { name: /^Search in / }).fill('');

  await tagB.focus();
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(filters.getByRole('button')).toHaveText([`${word}a`, `${word}b`]);
  await expect(page).toHaveURL(new RegExp(`tag=${word}a&tag=${word}b`));
  await page.reload();
  await expect(page.getByLabel('Give it a title, if you like')).toHaveValue(`Only ${word}`);
  await showList(page);
  await expect(filters.getByRole('button')).toHaveCount(2);
  await expect(rows).toHaveCount(1);
  await filters.getByRole('button', { name: `Remove filter #${word}a` }).click();
  await filters.getByRole('button', { name: `Remove filter #${word}b` }).click();
  await expect(filters).toHaveCount(0);

  await page.getByRole('searchbox', { name: /^Search in / }).fill(`tag:${word}d`);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(`Both ${word}`);
});

test('settings keep their size across tabs, the toolbar stays on one row and an H1 is not repeated as the title', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await login(page);
  await newMarkdownNote(page, '', `# Meeting ${Date.now()}\n\nBody`);
  await expect(page.getByLabel('Give it a title, if you like')).toHaveAttribute(
    'placeholder',
    'Give it a title, if you like',
  );
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const toolbar = page.locator('.editor-panel [role="toolbar"]').first();
  for (const width of [1024, 800]) {
    await page.setViewportSize({ width, height: 700 });
    const height = (await toolbar.boundingBox())?.height ?? 0;
    expect(height).toBeGreaterThan(30);
    expect(height).toBeLessThan(50);
  }
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.locator('dialog[open]');
  const boxes = [];
  for (const tab of ['General', 'Appearance', 'Sidebar', 'Import and export', 'Account']) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    boxes.push(await dialog.boundingBox());
  }
  expect(new Set(boxes.map((box) => JSON.stringify(box))).size).toBe(1);
  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: 'Italiano' }).click();
  await page.keyboard.press('Escape');
  await showList(page);
  await page.getByRole('button', { name: 'Seleziona note', exact: true }).click();
  const actions = page.locator('.bulk-actions > button');
  const tops = await actions.evaluateAll((items) =>
    items.map((item) => Math.round(item.getBoundingClientRect().top)),
  );
  expect(new Set(tops).size).toBe(1);
  await page.getByRole('button', { name: 'Annulla', exact: true }).click();
  await page.getByRole('button', { name: 'Impostazioni' }).click();
  await page.getByRole('combobox', { name: 'Lingua' }).click();
  await page.getByRole('option', { name: 'English' }).click();
  await page.keyboard.press('Escape');
});

test.describe('on a touch phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

  test('targets are 44px, keyboard hints are hidden, dialogs are bottom sheets and back returns to the list', async ({
    page,
  }) => {
    const tooSmall = (scope: string) =>
      page.evaluate((selector) => {
        const visible = (element: Element) => {
          const box = element.getBoundingClientRect();
          return (
            box.width > 0 &&
            box.height > 0 &&
            box.right > 0 &&
            box.left < innerWidth &&
            getComputedStyle(element).visibility !== 'hidden' &&
            !element.closest('[aria-hidden="true"], [inert]')
          );
        };
        return [
          ...document.querySelectorAll(
            `${selector} :is(button, a[href], input:not([type="checkbox"]), [role="option"], [role="tab"])`,
          ),
        ]
          .filter(visible)
          .filter((element) => {
            const box = (element.closest('.note-row') ?? element).getBoundingClientRect();
            return box.width < 44 || box.height < 44;
          })
          .map(
            (element) =>
              `${element.getAttribute('aria-label') ?? element.textContent?.trim()} ${Math.round(element.getBoundingClientRect().width)}x${Math.round(element.getBoundingClientRect().height)}`,
          );
      }, scope);
    await login(page);
    await page.locator('.mobile-capture').click();
    await page.getByLabel('Give it a title, if you like').fill(`Phone ${Date.now()}`);
    const picker = page.getByRole('combobox', { name: 'Add a tag' });
    for (const tag of ['alpha', 'beta']) {
      await picker.fill(tag);
      await picker.press('Enter');
    }
    await page.locator('.prose-editor[contenteditable]').click();
    await page.keyboard.type('First line');
    await expect(page.locator('.sync-state').first()).toContainText('Saved');
    const line = await page.locator('.prose-editor p').first().boundingBox();
    expect((line?.y ?? 900) + (line?.height ?? 0)).toBeLessThan(812);
    await expect.poll(() => tooSmall('.editor-panel')).toEqual([]);
    expect(page.url()).toContain('note=');
    await page.goBack();
    await expect(page.locator('.editor-panel')).toBeHidden();
    expect(page.url()).not.toContain('note=');
    await expect.poll(() => tooSmall('.note-list-panel')).toEqual([]);
    await page.locator('.mobile-bottom').getByRole('button', { name: 'Search' }).click();
    await expect(page.getByRole('combobox', { name: /^Search notes/ })).toBeFocused();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(page.locator('.sidebar kbd:visible, .commands-button:visible')).toHaveCount(0);
    await expect.poll(() => tooSmall('.sidebar')).toEqual([]);
    await page.getByRole('button', { name: 'Settings' }).click();
    const sheet = page.locator('dialog[open]');
    await expect(sheet).toBeVisible();
    await expect(page.locator('.workspace.nav-open')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Show keyboard shortcuts' })).toBeHidden();
    await expect
      .poll(async () => {
        const box = await sheet.boundingBox();
        return [Math.round(box?.width ?? 0), Math.round((box?.y ?? 0) + (box?.height ?? 0))];
      })
      .toEqual([375, 812]);
  });
});

test('a corrupt cached bootstrap shows Retry and stale list caches are cleared', async ({
  page,
}) => {
  await login(page);
  const metadataKeys = () =>
    page.evaluate(async () => {
      const name = (await indexedDB.databases())
        .map((database) => database.name ?? '')
        .find((name) => name.startsWith('quickslate-') && !name.startsWith('quickslate-journal'));
      if (!name) throw new Error('No offline store');
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('open failed'));
      });
      const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
        const request = db.transaction('metadata').objectStore('metadata').getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('read failed'));
      });
      db.close();
      return keys.map(String);
    });
  await page.evaluate(async () => {
    const name = (await indexedDB.databases())
      .map((database) => database.name ?? '')
      .find((name) => name.startsWith('quickslate-') && !name.startsWith('quickslate-journal'));
    if (!name) throw new Error('No offline store');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('open failed'));
    });
    const tx = db.transaction('metadata', 'readwrite');
    tx.objectStore('metadata').put({ notes: [] }, 'list:view=all&q=stale');
    tx.objectStore('metadata').put({ notes: [], total: 0 }, 'tree:stale');
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
  });
  await page.reload();
  await expect(page.locator('.workspace')).toBeVisible();
  await showList(page);
  await page.getByRole('searchbox', { name: /^Search in / }).fill('stale cache search');
  await expect(page.locator('.note-list-panel')).toContainText('No notes found');
  await expect.poll(metadataKeys).toContain('tree:stale');
  expect((await metadataKeys()).filter((key) => key.startsWith('list:'))).toEqual([]);

  await page.evaluate(() => localStorage.setItem('quickslate-bootstrap', '{"user":'));
  await page.route('**/api/bootstrap', (route) => route.abort());
  await page.reload();
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('quickslate-bootstrap'))).toBeNull();
  await page.unroute('**/api/bootstrap');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.locator('.workspace')).toBeVisible();
});

test('empty Trash supports keyboard scrolling at high zoom', async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 720, height: 450 });
  await page.route('**/api/notes?*', (route) => route.fulfill({ json: { notes: [], next: null } }));
  await page.goto('/?view=trash');
  await expect(page.locator('.list-empty')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear Trash' })).toBeDisabled();
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});

test('a link to a list opens the list, and Load more survives the background refresh', async ({
  page,
}) => {
  await page.clock.install();
  await login(page);
  await newMarkdownNote(page, `Last opened ${Date.now()}`, 'Reopens only from a bare address.');
  await page.goto('/?view=trash');
  await expect(page.locator('.note-list-panel')).toBeVisible();
  expect(new URL(page.url()).searchParams.has('note')).toBe(false);
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Markdown', exact: true })).toHaveValue(
    'Reopens only from a bare address.',
  );
  const headers = { Origin: new URL(page.url()).origin, 'X-QuickSlate': '1' };
  const folder = (await (
    await page.request.post('/api/folders', { headers, data: { name: `Many ${Date.now()}` } })
  ).json()) as { id: string };
  for (let index = 0; index < 55; index += 1) {
    const id = crypto.randomUUID();
    const response = await page.request.put(`/api/notes/${id}`, {
      headers,
      data: {
        ...blankNote(),
        id,
        title: `Bulk ${String(index).padStart(2, '0')}`,
        folderId: folder.id,
        baseVersion: 0,
        mutationId: crypto.randomUUID(),
      },
    });
    expect(response.ok()).toBe(true);
  }
  await page.goto(`/?folder=${folder.id}`);
  const rows = page.locator('.note-list-panel').getByRole('option');
  await expect(rows).toHaveCount(50);
  await expect(page.locator('.list-caption')).toContainText('55 notes');
  await page.route(
    /\/api\/notes\?.*offset=50/,
    (route) => route.fulfill({ status: 503, json: { error: 'server' } }),
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Load more', exact: true }).click();
  const retry = page.locator('.note-list-panel').getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();
  await expect(rows).toHaveCount(50);
  await retry.click();
  await expect(rows).toHaveCount(55);
  const refreshed = page.waitForResponse((response) => response.url().includes('/api/notes?'));
  await page.clock.fastForward(21_000);
  await refreshed;
  await expect(rows).toHaveCount(55);
});

test('one main landmark, announced results and shortcut names that start with their key', async ({
  page,
}) => {
  await login(page);
  await showList(page);
  await expect(page.getByRole('main')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to editor' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.locator(':focus')).toHaveCount(1);
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest('main') !== null))
    .toBe(true);
  await showList(page);
  await page.locator('#note-search').fill(`nothing-matches-${Date.now()}`);
  const announcement = page
    .locator('.note-list-panel')
    .getByRole('status')
    .filter({ hasText: 'No results' });
  await expect(announcement).toHaveText('No results');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('Settings');
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText(/^\d+ results?$/);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  const results = await new AxeBuilder({ page })
    .withRules([
      'skip-link',
      'landmark-one-main',
      'region',
      'target-size',
      'label-content-name-mismatch',
    ])
    .analyze();
  expect(
    results.violations.flatMap((violation) =>
      violation.nodes.map((node) => `${violation.id} ${node.target.join(' ')}`),
    ),
  ).toEqual([]);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('tab', { name: 'Keyboard shortcuts', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: /, change the shortcut for / }).first(),
  ).toBeVisible();
  const shortcuts = await new AxeBuilder({ page })
    .include('dialog[open]')
    .withRules(['label-content-name-mismatch'])
    .analyze();
  expect(shortcuts.violations).toEqual([]);
});

test('narrow screens reach every toolbar button, and the palette and folder heading stay put', async ({
  page,
}) => {
  await login(page);
  await newMarkdownNote(page, `Toolbar ${Date.now()}`, 'Reach every button');
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const toolbar = page.locator('.editor-panel .mdxeditor-toolbar');
  for (const width of [375, 640]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(toolbar).toBeVisible();
    const buttons = toolbar.locator('button');
    expect(await buttons.count()).toBeGreaterThan(10);
    for (const button of await buttons.all()) {
      await button.evaluate((element) =>
        element.scrollIntoView({ block: 'nearest', inline: 'center' }),
      );
      await expect(button).toBeInViewport({ ratio: 0.99 });
      if (await button.isEnabled()) await button.click({ trial: true });
    }
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
    const tag = page.getByRole('combobox', { name: 'Add a tag' });
    const fits = await tag.evaluate((input: HTMLInputElement) => {
      const style = getComputedStyle(input);
      const room =
        input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const context = document.createElement('canvas').getContext('2d');
      if (!context) return false;
      context.font = style.font;
      return ['+ Add a tag', '+ Aggiungi un tag'].every(
        (text) => context.measureText(text).width <= room,
      );
    });
    expect(fits).toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('Control+k');
  const input = page.getByRole('dialog').getByRole('combobox');
  const before = (await input.boundingBox())?.y;
  await input.fill(`nothing-matches-${Date.now()}`);
  await expect(page.getByRole('dialog').getByRole('option')).toHaveCount(0);
  expect((await input.boundingBox())?.y).toBe(before);
  await page.keyboard.press('Escape');
  await page.locator('.sidebar-scroll').evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const heading = page.locator('.sidebar-scroll .section-label').first();
  const top = await page
    .locator('.sidebar-scroll')
    .evaluate((element) => element.getBoundingClientRect().top);
  if (await page.locator('.sidebar-scroll').evaluate((element) => element.scrollTop > 0))
    expect((await heading.boundingBox())?.y).toBeGreaterThanOrEqual(top - 1);
  await expect(page.getByRole('button', { name: 'Commands Ctrl K' })).toBeVisible();
});

test('typing during a refresh write survives the next edit and reload', async ({ page }) => {
  await login(page);
  const title = `Race ${Date.now()}`;
  await newMarkdownNote(page, title, 'before');
  await showList(page);
  await page.evaluate((name) => {
    const descriptor: TypedPropertyDescriptor<IDBObjectStore['put']> | undefined =
      Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'put');
    if (!descriptor?.value) throw new Error('Missing IndexedDB put');
    IDBObjectStore.prototype.put = new Proxy(descriptor.value, {
      apply(original, target: IDBObjectStore, args: Parameters<IDBObjectStore['put']>) {
        const result = Reflect.apply(original, target, args);
        const value: unknown = args[0];
        if (
          target.name === 'notes' &&
          value &&
          typeof value === 'object' &&
          'title' in value &&
          value.title === name
        ) {
          IDBObjectStore.prototype.put = original;
          const input = document.querySelector('input[aria-label="Give it a title, if you like"]');
          if (input instanceof HTMLInputElement) {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
              input,
              name + '!',
            );
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }
        return result;
      },
    });
  }, title);
  await page.locator('.note-list-panel').getByRole('option', { name: title }).click();
  const field = page.getByLabel('Give it a title, if you like');
  await expect(field).toHaveValue(title + '!');
  await field.press('End');
  await field.press('x');
  await expect(page.locator('.sync-state')).toHaveText('Saved');
  await page.reload();
  await expect(field).toHaveValue(title + '!x');
});

test('a second browser deleting a note removes it on the next poll', async ({ page, browser }) => {
  await page.clock.install();
  await login(page);
  const title = `Remote ${Date.now()}`;
  await newMarkdownNote(page, title, 'cached');
  const id = new URL(page.url()).searchParams.get('note');
  await showList(page);
  const row = page.locator('.note-list-panel').getByRole('option', { name: title });
  await expect(row).toBeVisible();
  const other = await browser.newContext({ storageState: { cookies, origins: [] } });
  try {
    const path = new URL('/api/notes/' + id, page.url()).href;
    const headers = { 'X-QuickSlate': '1', Origin: new URL(page.url()).origin };
    const note = noteSchema.parse(await (await other.request.get(path)).json());
    const trash = await other.request.put(path, {
      headers,
      data: {
        ...note,
        deletedAt: new Date().toISOString(),
        baseVersion: note.version,
        mutationId: crypto.randomUUID(),
      },
    });
    const saved = saveResultSchema.parse(await trash.json());
    const removed = await other.request.delete(path, {
      headers,
      data: { confirmation: 'DELETE', version: saved.note.version },
    });
    expect(removed.ok()).toBe(true);
    const refreshed = page.waitForResponse((response) => response.url().includes('/api/notes?'));
    await page.clock.fastForward(21_000);
    await refreshed;
    await expect(row).toHaveCount(0);
  } finally {
    await other.close();
  }
});

for (const count of [700, 2000]) {
  test(`renaming a tag on ${count} notes keeps requests bounded`, async ({ page }) => {
    await login(page);
    const tag = `many${Date.now()}`;
    const files: Record<string, Uint8Array> = {};
    for (let i = 0; i < count; i++) files[`${tag}-${i}.md`] = strToU8(`Entry #${tag}`);
    const result = await page.request.post('/api/import', {
      headers: { Origin: new URL(page.url()).origin, 'X-QuickSlate': '1' },
      multipart: {
        file: {
          name: 'notes.zip',
          mimeType: 'application/zip',
          buffer: Buffer.from(zipSync(files)),
        },
      },
    });
    expect(result.ok()).toBe(true);
    await page.goto('/?view=all');
    const parent = page.locator(`.tag-navigation [data-tag="${tag}"]`);
    await parent.focus();
    await page.keyboard.press('F2');
    const input = page.getByRole('textbox', { name: 'Tag name' });
    await input.fill(tag + 'new');
    const requests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/')) requests.push(req.url());
    });
    const loaded = page.waitForResponse((response) => response.url().includes('/api/notes?'));
    await input.press('Enter');
    await loaded;
    await expect(page.locator(`.tag-navigation [data-tag="${tag}new"]`)).toBeVisible();
    expect(requests.length).toBeLessThan(20);
    await expect(page.locator('.note-list-panel .note-row').first()).toContainText(tag + 'new');
  });
}
