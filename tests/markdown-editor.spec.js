// @ts-check
/* Markdown editor in installed Chrome: Monaco loads and the preview follows typing, views switch by click and shortcut,
   the draft survives a reload, Save writes to the same file through the File System Access API (mocked pickers),
   Safari-style browsers get a download, Copy for email puts inline-styled HTML and the Markdown on the clipboard,
   KaTeX and Mermaid load only when used, preview HTML is sanitised, task boxes tick the source, dark theme. */
import { test, expect, devices } from '@playwright/test';

/* The site assistant's bubble comes from another Worker (chat); locally its script does not exist. */
test.beforeEach(async ({ context }) => { await context.route('**/chat/widget.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' })); });

const URL = '/free-tools/markdown-editor';
/* The Desktop Chrome device reports Windows, so Monaco and the page use Ctrl. */
const MOD = 'Control';

/** Replace the whole document through the keyboard, like a person would. */
async function typeDoc(page, text) {
  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.press(`${MOD}+a`);
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(text);
}

/* A fake file system: handles record what was written; window.__files lists them. */
const fakeFs = () => {
  const w = /** @type {any} */ (window);
  w.__writes = [];
  const handle = (name, text = '') => ({ kind: 'file', name,
    queryPermission: async () => 'granted', requestPermission: async () => 'granted',
    getFile: async () => new File([text], name, { type: 'text/markdown' }),
    createWritable: async () => { let buf = ''; return { write: async (b) => { buf += typeof b === 'string' ? b : await b.text(); }, close: async () => { w.__writes.push([name, buf]); } }; } });
  w.showSaveFilePicker = async (o) => { w.__suggested = o.suggestedName; return handle('chosen.md'); };
  w.showOpenFilePicker = async () => [handle('from-disk.md', '# From disk\n\nHello file')];
};

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => { throw e; });
});

test('Start writing below the fold scrolls back up and puts the cursor in the editor', async ({ page }) => {
  await page.goto(URL);
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
  await page.keyboard.press('Alt+3');
  const start = page.locator('[data-md-start]');
  await start.scrollIntoViewIfNeeded();
  await start.click();
  await expect(page.locator('#md-app')).toHaveAttribute('data-view', 'edit');
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.monaco-editor'))).toBe(true);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test('Monaco loads, typing updates the preview, counts and cursor follow', async ({ page }) => {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL);
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#md-doc [data-h="1"]')).toContainText('Welcome');
  await typeDoc(page, '# Hello\n\nSome **bold** words here.\n\n| a | b |\n|---|---|\n| 1 | 2 |');
  await expect(page.locator('#md-doc [data-h="1"]')).toHaveText('Hello');
  await expect(page.locator('#md-doc strong')).toHaveText('bold');
  await expect(page.locator('#md-doc table td').first()).toHaveText('1');
  await expect(page.locator('#md-stats')).toContainText('words');
  await expect(page.locator('#md-pos')).toContainText('Ln 7');
  expect(errors).toEqual([]);
});

test('views switch by click and by Alt+1/2/3, and the choice is remembered', async ({ page }) => {
  await page.goto(URL);
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
  await page.locator('.md-view[data-view="preview"]').click();
  await expect(page.locator('#md-app')).toHaveAttribute('data-view', 'preview');
  await expect(page.locator('#md-editor')).toBeHidden();
  await page.keyboard.press('Alt+1');
  await expect(page.locator('#md-app')).toHaveAttribute('data-view', 'edit');
  await expect(page.locator('#md-preview')).toBeHidden();
  await page.reload();
  await expect(page.locator('#md-app')).toHaveAttribute('data-view', 'edit');
  await page.keyboard.press('Alt+2');
  await expect(page.locator('#md-app')).toHaveAttribute('data-view', 'split');
});

test('the draft and its name survive a reload', async ({ page }) => {
  await page.goto(URL);
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
  await typeDoc(page, '# Kept\n\nstill here');
  await page.locator('#md-name').fill('kept-notes');
  await page.locator('#md-name').press('Enter');
  await expect(page.locator('#md-name')).toHaveValue('kept-notes.md');
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator('#md-doc [data-h="1"]')).toHaveText('Kept');
  await expect(page.locator('#md-name')).toHaveValue('kept-notes.md');
});

test('Save asks once, then Cmd/Ctrl+S writes to the same file; Open reads a file with its handle', async ({ page }) => {
  await page.addInitScript(fakeFs);
  await page.goto(URL);
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
  await typeDoc(page, '# Trip plan\n\nv1');
  await page.locator('.md-btn[data-cmd="save"]').click();
  await expect(page.locator('#md-saved')).toHaveAttribute('data-state', 'disk');
  expect(await page.evaluate(() => /** @type {any} */ (window).__suggested)).toBe('Trip plan.md');
  await expect(page.locator('#md-name')).toHaveValue('chosen.md');
  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(' v2');
  await expect(page.locator('#md-dirty')).toBeVisible();
  await expect(page.locator('#md-saved')).toHaveAttribute('data-state', 'dirty');
  await page.keyboard.press(`${MOD}+s`);
  await expect(page.locator('#md-dirty')).toBeHidden();
  const writes = await page.evaluate(() => /** @type {any} */ (window).__writes);
  expect(writes.length).toBe(2);
  expect(writes[1][0]).toBe('chosen.md');
  expect(writes[1][1]).toContain('v1 v2');
  await page.keyboard.press(`${MOD}+o`);
  await expect(page.locator('#md-doc [data-h="1"]')).toHaveText('From disk');
  await expect(page.locator('#md-name')).toHaveValue('from-disk.md');
  await expect(page.locator('#md-saved')).toHaveAttribute('data-state', 'disk');
  /* Opening a file is undoable. */
  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.press(`${MOD}+z`);
  await expect(page.locator('#md-doc [data-h="1"]')).toHaveText('Trip plan');
});

test('without the File System Access API, Save downloads the file', async ({ page }) => {
  await page.addInitScript(() => { const w = /** @type {any} */ (window); delete w.showSaveFilePicker; delete w.showOpenFilePicker; w.showSaveFilePicker = undefined; w.showOpenFilePicker = undefined; });
  await page.goto(URL);
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
  await typeDoc(page, '# Email to Anna\n\nHi!');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.md-btn[data-cmd="save"]').click()]);
  expect(dl.suggestedFilename()).toBe('Email to Anna.md');
  const path = await dl.path();
  const { readFileSync } = await import('node:fs');
  expect(readFileSync(path, 'utf8')).toBe('# Email to Anna\n\nHi!');
  await expect(page.locator('#md-saved')).toHaveAttribute('data-state', 'local');
});

test('Copy for email puts inline-styled HTML and the Markdown on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(URL);
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
  await typeDoc(page, '## Update\n\n- [x] shipped\n- [ ] **review**\n\n`code` and [link](https://example.com)');
  await expect(page.locator('#md-doc [data-h="2"]')).toHaveText('Update');
  await page.keyboard.press(`${MOD}+Shift+e`);
  await expect(page.locator('.toast')).toContainText('Copied');
  const clip = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    return { html: await (await item.getType('text/html')).text(), text: await (await item.getType('text/plain')).text() };
  });
  expect(clip.text).toContain('## Update');
  expect(clip.html).toMatch(/<h2 style="font-size:1\.35em;[^"]*">Update<\/h2>/);
  expect(clip.html).toContain('☑ shipped');
  expect(clip.html).toContain('☐ <strong');
  expect(clip.html).toMatch(/<code style="font-family:[^"]*">code<\/code>/);
  expect(clip.html).toMatch(/href="https:\/\/example\.com\/?"/); // Chrome normalises the URL on the clipboard
  expect(clip.html).not.toMatch(/class=|data-line|<input/);
});

test('KaTeX and Mermaid load only when a document uses them', async ({ page }) => {
  const lazy = [];
  page.on('request', (r) => { if (/vendor\/(katex|mermaid)\.js/.test(r.url())) lazy.push(r.url()); });
  await page.goto(URL);
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
  await typeDoc(page, '# Plain\n\nNo math, $5 and $10.');
  await page.waitForTimeout(800);
  expect(lazy).toEqual([]);
  await typeDoc(page, 'Energy $E=mc^2$\n\n```mermaid\ngraph LR\n  A[Write] --> B[Send]\n```');
  await expect(page.locator('#md-doc .math .katex')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#md-doc .mermaid svg')).toBeVisible({ timeout: 20000 });
  expect(lazy.some((u) => u.includes('katex'))).toBe(true);
  expect(lazy.some((u) => u.includes('mermaid'))).toBe(true);
});

test('preview HTML is sanitised: no scripts, no event handlers, links open in a new tab', async ({ page }) => {
  let dialog = false;
  page.on('dialog', (d) => { dialog = true; d.dismiss(); });
  await page.goto(URL);
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
  await typeDoc(page, '<script>window.__pwn=1</script>\n\n<img src="x" onerror="window.__pwn=2">\n\n[out](https://example.com) <a href="javascript:window.__pwn=3">js</a>');
  await expect(page.locator('#md-doc a[href="https://example.com"]')).toHaveAttribute('target', '_blank');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => /** @type {any} */ (window).__pwn)).toBeUndefined();
  expect(await page.locator('#md-doc script, #md-doc [onerror]').count()).toBe(0);
  expect(await page.locator('#md-doc a[href^="javascript"]').count()).toBe(0);
  expect(dialog).toBe(false);
});

test('ticking a task box in the preview edits the source; Enter continues a list', async ({ page }) => {
  await page.goto(URL);
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
  await typeDoc(page, '- [ ] milk');
  await expect(page.locator('#md-doc input.task')).toHaveCount(1);
  await page.locator('#md-doc input.task').click();
  await expect(page.locator('#md-doc input.task')).toBeChecked();
  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.press(`${MOD}+End`);
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('bread');
  await expect(page.locator('#md-doc li')).toHaveCount(2);
  await expect(page.locator('#md-doc li').nth(1)).toContainText('bread');
  await expect(page.locator('#md-doc input.task').nth(1)).not.toBeChecked();
});

test('menus open, close with Escape, and the theme can be forced dark', async ({ page }) => {
  await page.goto(URL);
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
  await page.locator('#md-more').click();
  await expect(page.locator('#md-more-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#md-more-menu')).toBeHidden();
  await page.locator('#md-more').click();
  await page.locator('[data-cmd="theme-dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const bg = await page.locator('.monaco-editor .monaco-editor-background').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe('rgb(20, 21, 23)');
  await page.locator('[data-cmd="keys"]').click();
  await expect(page.locator('#md-keys')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#md-keys')).toBeHidden();
});

test.describe('on a phone', () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test('Monaco loads with a 16px font (no iOS zoom), typing renders, Edit and Preview switch', async ({ page }) => {
    await page.goto(URL);
    await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 15000 });
    /* Monaco re-renders its lines while it settles, so read the stable container and retry. */
    await expect.poll(() => page.locator('.monaco-editor .view-lines').evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px');
    await expect(page.locator('.monaco-editor .line-numbers')).toHaveCount(0);
    await page.locator('.monaco-editor .view-lines').tap();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('# On the go\n\n- [ ] reply');
    await page.locator('.md-view[data-view="preview"]').tap();
    await expect(page.locator('#md-doc [data-h="1"]')).toHaveText('On the go');
    await expect(page.locator('#md-editor')).toBeHidden();
    await page.locator('.md-view[data-view="edit"]').tap();
    await expect(page.locator('#md-preview')).toBeHidden();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
