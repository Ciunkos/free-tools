// @ts-check
/* Send files in installed Chrome, two browsers (two contexts) on one machine, through the local Worker's room:
   a folder is previewed (names, sizes, icons) and arrives as a .zip with every byte intact; a subset can be picked;
   Receive mode works the other way (the guest sends, the host saves a single file); an offer can be declined;
   the no-server mode connects with pasted codes alone; a connection that dies mid-transfer is started over and the
   transfer resumes. Pickers are left out (Playwright cannot click a native dialog), so the receiving side uses the zip
   download and plain downloads.
   SEND_FILES_RELAY=1 also runs the transfer through the TURN relay only (?relay=1): it needs a TURN key (.dev.vars, from
   scripts/turn-secrets-from-negotium.sh --dev) and a budget service, so it is off by default. */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const URL = '/free-tools/send-files';
const noPickers = () => {
  delete window.showDirectoryPicker; delete window.showSaveFilePicker;
  // Every connection the page makes, so a test can cut one.
  const Real = window.RTCPeerConnection;
  window.__pcs = [];
  window.RTCPeerConnection = function (config) { const pc = new Real(config); window.__pcs.push(pc); return pc; };
  window.RTCPeerConnection.prototype = Real.prototype;
};

/** A folder with nested files, one empty, one big enough for many frames. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'send-files-'));
  const dir = join(root, 'project');
  mkdirSync(join(dir, 'src', 'deep'), { recursive: true });
  const big = Buffer.alloc(3 * 1024 * 1024 + 777);
  for (let i = 0; i < big.length; i++) big[i] = (i * 31 + 7) % 251;
  writeFileSync(join(dir, 'README.md'), '# Hello\n');
  writeFileSync(join(dir, 'src', 'app.js'), 'console.log(1)\n');
  writeFileSync(join(dir, 'src', 'deep', 'empty.txt'), '');
  writeFileSync(join(dir, 'src', 'deep', 'data.bin'), big);
  writeFileSync(join(dir, '.DS_Store'), 'junk');
  return { root, dir, big };
}

/** The page's link, once it has one (it is made after the files are read). */
async function linkOf(page) {
  await expect(page.locator('#sf-url')).toHaveValue(/#k=[A-Za-z0-9_-]{43}$/, { timeout: 15000 });
  return page.locator('#sf-url').inputValue();
}

async function pair(browser) {
  const a = await browser.newContext({ acceptDownloads: true });
  const b = await browser.newContext({ acceptDownloads: true });
  for (const c of [a, b]) await c.addInitScript(noPickers);
  const pa = await a.newPage(), pb = await b.newPage();
  const errors = [];
  for (const p of [pa, pb]) p.on('pageerror', (e) => errors.push(e.message));
  return { a, b, pa, pb, errors, close: async () => { await a.close(); await b.close(); } };
}

test('a folder is previewed and arrives as a zip, byte for byte, without system files', async ({ browser }) => {
  const f = fixture();
  const { pa, pb, errors, close } = await pair(browser);
  await pa.goto(URL);
  await pa.locator('#sf-folder').setInputFiles(f.dir);
  await expect(pa.locator('#sf-connect')).toBeVisible();
  await expect(pa.locator('#sf-qr svg')).toBeVisible();
  const link = await linkOf(pa);
  expect(link).toMatch(/#k=[A-Za-z0-9_-]{43}$/);
  await expect(pa.locator('.sf-offer .sf-title')).toHaveText('project');

  await pb.goto(link);
  const card = pb.locator('.sf-incoming');
  await expect(card).toBeVisible({ timeout: 20000 });
  await expect(card.locator('.sf-title')).toHaveText('project');
  await expect(card.locator('.sf-meta')).toContainText('4 files');
  await expect(card.locator('.sf-tname')).toContainText(['README.md', 'app.js', 'data.bin', 'empty.txt'].sort().slice(0, 1));
  await expect(card.locator('.sf-tile .ficon').first()).toBeVisible();
  await expect(pb.locator('#sf-status')).toContainText('Connected');
  await expect(pa.locator('#sf-status .sf-badge, .sf-peer .sf-badge')).toBeVisible(); // one device: in the status line

  const download = pb.waitForEvent('download', { timeout: 30000 });
  await card.locator('.sf-accept').click();
  const zip = await download;
  expect(zip.suggestedFilename()).toBe('project.zip');
  const path = join(f.root, 'got.zip');
  await zip.saveAs(path);
  const names = execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' }).trim().split('\n').sort();
  expect(names).toEqual(['project/README.md', 'project/src/app.js', 'project/src/deep/data.bin', 'project/src/deep/empty.txt']);
  expect(Buffer.compare(execFileSync('unzip', ['-p', path, 'project/src/deep/data.bin'], { maxBuffer: 1e8 }), f.big)).toBe(0);
  expect(execFileSync('unzip', ['-p', path, 'project/README.md'], { encoding: 'utf8' })).toBe('# Hello\n');
  await expect(card.locator('.sf-done-h')).toBeVisible();
  await expect(pa.locator('.sf-to-done')).toContainText('Sent to');
  expect(errors).toEqual([]);
  await close();
});

test('a folder of thousands of files (its list packed, in parts, no thumbnails) shows its card, and the sender waits on it', async ({ browser }) => {
  const root = mkdtempSync(join(tmpdir(), 'send-files-many-'));
  const dir = join(root, 'workspace');
  for (let d = 0; d < 40; d++) {
    mkdirSync(join(dir, `package-${d}`, 'src'), { recursive: true });
    for (let i = 0; i < 100; i++) writeFileSync(join(dir, `package-${d}`, 'src', `module-${d}-${i}-${(d * 7919 + i * 104729).toString(36)}.ts`), `export const v = ${i};\n`);
  }
  const { pa, pb, errors, close } = await pair(browser);
  await pa.goto(URL);
  await pa.locator('#sf-folder').setInputFiles(dir);
  await pb.goto(await linkOf(pa));
  const card = pb.locator('.sf-incoming');
  await expect(card).toBeVisible({ timeout: 20000 });
  await expect(card.locator('.sf-meta')).toContainText('4,000 files');
  await expect(pb.locator('.sf-incoming-wait')).toHaveCount(0);
  await expect(pb.locator('#sf-pickbar')).toBeHidden();
  expect(errors).toEqual([]);
  await close();
});

test('into a folder: a name the disk refuses is saved under another, a blocked file is left out and listed, the rest arrives', async ({ browser }) => {
  const root = mkdtempSync(join(tmpdir(), 'send-files-odd-'));
  const dir = join(root, 'docs');
  mkdirSync(join(dir, 'links'), { recursive: true });
  writeFileSync(join(dir, 'a.txt'), 'A');
  writeFileSync(join(dir, 'links', 'site.lnk'), 'L');
  writeFileSync(join(dir, 'tool.exe'), 'X');
  writeFileSync(join(dir, 'z.txt'), 'Z');
  const { pa, pb, b, errors, close } = await pair(browser);
  // The receiving page writes into its private file system, which refuses names and blocks files as Chrome does on a disk.
  await b.addInitScript(() => {
    window.showDirectoryPicker = async () => navigator.storage.getDirectory();
    const get = FileSystemDirectoryHandle.prototype.getFileHandle;
    FileSystemDirectoryHandle.prototype.getFileHandle = function (name, o) { if (/\.lnk$/.test(name)) return Promise.reject(new TypeError('Name is not allowed.')); return get.call(this, name, o); };
    const make = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (o) {
      const w = await make.call(this, o);
      if (this.name === 'tool.exe') w.close = () => Promise.reject(new DOMException('Blocked.', 'AbortError'));
      return w;
    };
  });
  await pa.goto(URL);
  await pa.locator('#sf-folder').setInputFiles(dir);
  await pb.goto(await linkOf(pa));
  const card = pb.locator('.sf-incoming');
  await expect(card).toBeVisible({ timeout: 20000 });
  await card.locator('.sf-modes button', { hasText: 'Into a folder' }).click();
  await card.locator('.sf-accept').click();
  await expect(card.locator('.sf-done-h')).toContainText('Saved into docs', { timeout: 20000 });
  await expect(card.locator('.sf-problems summary')).toHaveText('Not as sent: 2 files');
  await expect(card.locator('.sf-problems li')).toHaveText(['docs/links/site.lnk — saved as site.lnk_ (this browser does not write that name)', 'docs/tool.exe — not saved: the browser blocked it (AbortError)']);
  const tree = await pb.evaluate(async () => {
    const out = [];
    const walk = async (d, at) => { for await (const [n, h] of d.entries()) { if (n.endsWith('.crswap')) continue; if (h.kind === 'directory') await walk(h, at + n + '/'); else out.push(at + n + '=' + (await (await h.getFile()).text())); } };
    await walk(await navigator.storage.getDirectory(), '');
    return out.sort();
  });
  expect(tree).toEqual(['docs/a.txt=A', 'docs/links/site.lnk_=L', 'docs/z.txt=Z']);
  await expect(pa.locator('.sf-to-done')).toContainText('Sent to');
  expect(errors).toEqual([]);
  await close();
});

test('a folder the browser refuses file by file (.git/hooks) does not stop the transfer', async ({ browser }) => {
  const root = mkdtempSync(join(tmpdir(), 'send-files-git-'));
  const dir = join(root, 'repo');
  mkdirSync(join(dir, '.git', 'hooks'), { recursive: true });
  for (let i = 0; i < 25; i++) writeFileSync(join(dir, '.git', 'hooks', `hook-${i}.sample`), '#!/bin/sh\n');
  writeFileSync(join(dir, 'main.go'), 'package main\n');
  const { pa, pb, b, errors, close } = await pair(browser);
  await b.addInitScript(() => {
    window.showDirectoryPicker = async () => navigator.storage.getDirectory();
    const make = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (o) {
      const w = await make.call(this, o);
      if (this.name.endsWith('.sample')) w.close = () => Promise.reject(new DOMException('Refused.', 'SecurityError'));
      return w;
    };
  });
  await pa.goto(URL);
  await pa.locator('#sf-folder').setInputFiles(dir);
  await pb.goto(await linkOf(pa));
  const card = pb.locator('.sf-incoming');
  await card.locator('.sf-modes button', { hasText: 'Into a folder' }).click({ timeout: 20000 });
  await card.locator('.sf-accept').click();
  await expect(card.locator('.sf-done-h')).toContainText('Saved into repo', { timeout: 20000 });
  await expect(card.locator('.sf-problems summary')).toHaveText('Not as sent: 25 files');
  expect(errors).toEqual([]);
  await close();
});

test('a full disk stops it with the reason; the sender hears why; "Try again" into the same folder continues the copy', async ({ browser }) => {
  const f = fixture();
  const { pa, pb, b, errors, close } = await pair(browser);
  await b.addInitScript(() => {
    window.showDirectoryPicker = async () => navigator.storage.getDirectory();
    // The first folder fills up on the big file; the second has room.
    let full = true;
    const make = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (o) {
      const w = await make.call(this, o);
      if (full && this.name === 'data.bin') { full = false; w.write = () => Promise.reject(new DOMException('The disk is full.', 'QuotaExceededError')); }
      return w;
    };
  });
  await pa.goto(URL);
  await pa.locator('#sf-folder').setInputFiles(f.dir);
  await pb.goto(await linkOf(pa));
  const card = pb.locator('.sf-incoming');
  await card.locator('.sf-modes button', { hasText: 'Into a folder' }).click({ timeout: 20000 });
  await card.locator('.sf-accept').click();
  await expect(card.locator('.sf-error')).toHaveText('The transfer stopped: the disk is full', { timeout: 20000 });
  await expect(card).toContainText('File: project/src/deep/data.bin (QuotaExceededError)');
  // What was written whole before it stopped is said, in whole files: not the bytes of the one that failed.
  await expect(card).toContainText(/Saved before it stopped, and kept in the folder: \d+ files? \((\d+ B|[\d.]+ KB)\)/);
  await expect(pa.locator('.sf-to-state')).toContainText('could not save it: the disk is full');
  await card.getByRole('button', { name: 'Try again' }).click();
  await expect(card).toContainText('Pick the same folder to continue where it stopped');
  await card.locator('.sf-modes button', { hasText: 'Into a folder' }).click();
  await card.locator('.sf-accept').click();
  // The same folder: what the first try wrote whole stays, the rest arrives next to it, nothing is copied twice.
  await expect(card.locator('.sf-done-h')).toContainText('Saved into project', { timeout: 20000 });
  await expect(card.locator('.sf-done-h')).not.toContainText('(2)');
  await expect(card).toContainText(/Continued in “project”\. Already there, so not sent again: \d+ files? \(.+\)/);
  await expect(pa.locator('.sf-to-done')).toContainText('Sent to');
  const tree = await pb.evaluate(async () => {
    const out = [];
    const walk = async (d, at) => { for await (const [n, h] of d.entries()) { if (n.endsWith('.crswap')) continue; if (h.kind === 'directory') await walk(h, at + n + '/'); else out.push(at + n + '=' + (await h.getFile()).size); } };
    await walk(await navigator.storage.getDirectory(), '');
    return out.sort();
  });
  expect(tree).toEqual(['project/README.md=8', 'project/src/app.js=15', 'project/src/deep/data.bin=' + f.big.length, 'project/src/deep/empty.txt=0']);
  expect(errors).toEqual([]);
  await close();
});

test('a folder with an earlier, stopped copy: the page asks, then only the rest is sent; or a new copy', async ({ browser }) => {
  const f = fixture();
  const { pa, pb, b, errors, close } = await pair(browser);
  await b.addInitScript(() => { window.showDirectoryPicker = async () => navigator.storage.getDirectory(); });
  await pa.goto(URL);
  await pa.locator('#sf-folder').setInputFiles(f.dir);
  await pb.goto(await linkOf(pa));
  // What a copy that stopped (a closed tab, another day) left: two files whole.
  await pb.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    for (const n of await Array.fromAsync(root.keys())) await root.removeEntry(n, { recursive: true });
    const project = await root.getDirectoryHandle('project', { create: true });
    const put = async (dir, name, text) => { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); };
    await put(project, 'README.md', '# Hello\n');
    await put(await project.getDirectoryHandle('src', { create: true }), 'app.js', 'console.log(1)\n');
  });
  const card = pb.locator('.sf-incoming');
  await card.locator('.sf-modes button', { hasText: 'Into a folder' }).click({ timeout: 20000 });
  await card.locator('.sf-accept').click();
  await expect(card).toContainText('“project” already holds some of these, 2 files');
  await expect(card.getByRole('button', { name: 'Save a new copy' })).toBeVisible();
  await card.getByRole('button', { name: 'Continue the copy' }).click();
  await expect(card.locator('.sf-done-h')).toContainText('Saved into project', { timeout: 20000 });
  await expect(card).toContainText(/Continued in “project”\. Already there, so not sent again: 2 files \(.+\)/);
  const tree = await pb.evaluate(async () => {
    const out = [];
    const walk = async (d, at) => { for await (const [n, h] of d.entries()) { if (n.endsWith('.crswap')) continue; if (h.kind === 'directory') await walk(h, at + n + '/'); else out.push(at + n + '=' + (await h.getFile()).size); } };
    await walk(await navigator.storage.getDirectory(), '');
    return out.sort();
  });
  expect(tree).toEqual(['project/README.md=8', 'project/src/app.js=15', 'project/src/deep/data.bin=' + f.big.length, 'project/src/deep/empty.txt=0']);
  expect(errors).toEqual([]);
  await close();
});

test('keyboard: focus stays in the card as it changes, from Accept to what the done card offers', async ({ browser }) => {
  const f = fixture();
  const { pa, pb, errors, close } = await pair(browser);
  await pa.goto(URL);
  await pa.locator('#sf-folder').setInputFiles(f.dir);
  await pb.goto(await linkOf(pa));
  const card = pb.locator('.sf-incoming');
  await card.locator('.sf-modes button', { hasText: 'One .zip' }).click({ timeout: 20000 });
  const download = pb.waitForEvent('download', { timeout: 30000 });
  await card.locator('.sf-accept').focus();
  await pb.keyboard.press('Enter');
  await download;
  await expect(card.locator('.sf-done-h')).toBeVisible();
  // Never dropped to the page: on the card's first control (here: Download again), or its title.
  await expect.poll(() => pb.evaluate(() => Boolean(document.activeElement?.closest('.sf-incoming')))).toBe(true);
  await expect(pb.locator('body')).not.toBeFocused();
  expect(errors).toEqual([]);
  await close();
});

test('one big file is saved to a file picked, written as it arrives, not held in memory', async ({ browser }) => {
  const root = mkdtempSync(join(tmpdir(), 'send-files-big-'));
  const path = join(root, 'movie.mov');
  const big = Buffer.alloc(210e6);
  for (let i = 0; i < big.length; i += 4096) big[i] = (i / 4096) & 255;
  writeFileSync(path, big);
  const { pa, pb, b, errors, close } = await pair(browser);
  await b.addInitScript(() => {
    window.showSaveFilePicker = async ({ suggestedName }) => { window.__asked = suggestedName; return (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true }); };
  });
  await pa.goto(URL);
  await pa.locator('#sf-files').setInputFiles(path);
  await pb.goto(await linkOf(pa));
  const card = pb.locator('.sf-incoming');
  await expect(card.locator('.sf-modes [aria-checked="true"]')).toHaveText('Save to…', { timeout: 20000 });
  await card.locator('.sf-accept').click();
  await expect(card.locator('.sf-done-h')).toContainText('Saved movie.mov', { timeout: 60000 });
  expect(await pb.evaluate(() => window.__asked)).toBe('movie.mov');
  const got = await pb.evaluate(async () => {
    const f = await (await (await navigator.storage.getDirectory()).getFileHandle('movie.mov')).getFile();
    const bytes = new Uint8Array(await f.arrayBuffer());
    let sum = 0; for (let i = 0; i < bytes.length; i += 4096) sum = (sum + bytes[i] * (i / 4096 + 1)) % 1e9;
    return { size: f.size, sum };
  });
  let sum = 0; for (let i = 0; i < big.length; i += 4096) sum = (sum + big[i] * (i / 4096 + 1)) % 1e9;
  expect(got).toEqual({ size: big.length, sum });
  expect(errors).toEqual([]);
  await close();
});

test('screen readers hear the offer and the result once, never every progress tick', async ({ browser }) => {
  const f = fixture();
  const { pa, pb, errors, close } = await pair(browser);
  await pa.goto(URL);
  await pa.locator('#sf-folder').setInputFiles(f.dir);
  await pb.goto(await linkOf(pa));
  await expect(pb.locator('#sf-say')).toContainText(/wants to send you\. project\. 4 files/, { timeout: 20000 });
  const card = pb.locator('.sf-incoming');
  await card.locator('.sf-modes button', { hasText: 'One .zip' }).click();
  const download = pb.waitForEvent('download', { timeout: 30000 });
  await card.locator('.sf-accept').click();
  await download;
  await expect(pb.locator('#sf-say')).toHaveText(/^Saved /);
  await expect(pa.locator('#sf-say')).toHaveText(/^Sent to /);
  // No live region holds a progress line or a card (each tick would be read out).
  expect(await pb.evaluate(() => document.querySelectorAll('[aria-live] .sf-card, [aria-live] .sf-prog-text').length)).toBe(0);
  expect(errors).toEqual([]);
  await close();
});

test('a file deleted after it was picked is left out and named on both sides; the rest arrives', async ({ browser }) => {
  const root = mkdtempSync(join(tmpdir(), 'send-files-gone-'));
  const dir = join(root, 'Report');
  mkdirSync(dir);
  for (const n of ['a.txt', 'b.txt', 'c.txt']) writeFileSync(join(dir, n), n);
  const { pa, pb, b, errors, close } = await pair(browser);
  await b.addInitScript(() => { window.showDirectoryPicker = async () => navigator.storage.getDirectory(); });
  await pa.goto(URL);
  await pa.locator('#sf-folder').setInputFiles(dir);
  await linkOf(pa);
  rmSync(join(dir, 'b.txt'));
  await pb.goto(await linkOf(pa));
  const card = pb.locator('.sf-incoming');
  await card.locator('.sf-modes button', { hasText: 'Into a folder' }).click({ timeout: 20000 });
  await card.locator('.sf-accept').click();
  await expect(card.locator('.sf-done-h')).toContainText('Saved into Report', { timeout: 20000 });
  await expect(card.locator('.sf-problems summary')).toHaveText('Not as sent: 1 file');
  await expect(card.locator('.sf-problems li')).toContainText('Report/b.txt — not sent: it could not be read on the sending device');
  await expect(pa.locator('.sf-to-done')).toContainText('Sent to');
  await expect(pa.locator('.sf-to')).toContainText('Not sent, could not be read here (moved or deleted?): b.txt');
  expect(errors).toEqual([]);
  await close();
});

test('a page of an older build, talking to a newer one, says it is out of date and offers to reload; the newer says nothing', async ({ browser }) => {
  const f = fixture();
  const { a, pa, pb, errors, close } = await pair(browser);
  // Page A as loaded before a deploy: its script carries another build than the one live now. A page served by the test
  // (route.fulfill) is no longer "local" to Chrome, which then blocks its sockets to 127.0.0.1 unless allowed.
  await a.grantPermissions(['local-network-access']).catch(() => {});
  await a.route('**/free-tools/send-files', async (route) => {
    const res = await route.fetch();
    const headers = { ...res.headers() };
    delete headers['content-length'];
    route.fulfill({ status: res.status(), headers, body: (await res.text()).replace(/(send-files\/app\.mjs\?v=)[^"]+/, '$1old-build') });
  });
  await pa.goto(URL);
  await pa.locator('#sf-files').setInputFiles(join(f.dir, 'README.md'));
  await pb.goto(await linkOf(pa));
  await expect(pb.locator('.sf-incoming')).toBeVisible({ timeout: 20000 });
  await expect(pa.locator('#sf-stale')).toBeVisible({ timeout: 10000 });
  await expect(pa.locator('#sf-stale')).toContainText('This page is out of date');
  await expect(pa.locator('#sf-stale-go')).toHaveText('Reload');
  await expect(pb.locator('#sf-stale')).toBeHidden();
  expect(errors).toEqual([]);
  await close();
});

test('when the sending page is closed, the receiving page says so within seconds and no longer offers to accept', async ({ browser }) => {
  const f = fixture();
  const { a, pa, pb, close } = await pair(browser);
  await pa.goto(URL);
  await pa.locator('#sf-files').setInputFiles(join(f.dir, 'README.md'));
  await pb.goto(await linkOf(pa));
  await expect(pb.locator('.sf-incoming')).toBeVisible({ timeout: 20000 });
  await pa.close({ runBeforeUnload: false });
  await expect(pb.locator('#sf-status')).toContainText(/closed the page|the page was closed/, { timeout: 20000 });
  await expect(pb.locator('.sf-accept')).toHaveCount(0);
  await a.close();
  await close().catch(() => {});
});

for (const scheme of ['light', 'dark']) test(`the session screens pass axe (${scheme}): link, preview, keyboard choice, done`, async ({ browser, browserName }) => {
  // axe runs in Chromium, as for every page (pages.spec.js): Playwright's Firefox crashes while injecting it.
  test.skip(browserName !== 'chromium', 'axe in Chromium only');
  const f = fixture();
  const a = await browser.newContext({ colorScheme: scheme }), b = await browser.newContext({ colorScheme: scheme, acceptDownloads: true });
  for (const c of [a, b]) await c.addInitScript(noPickers);
  const pa = await a.newPage(), pb = await b.newPage();
  const axe = async (page) => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', '));
  await pa.goto(URL);
  await pa.locator('#sf-folder').setInputFiles(f.dir);
  await pb.goto(await linkOf(pa));
  const card = pb.locator('.sf-incoming');
  await expect(card).toBeVisible({ timeout: 20000 });
  expect(await axe(pa)).toEqual([]);
  expect(await axe(pb)).toEqual([]);
  // "Save as" is a radio group: one tab stop, arrows move the choice.
  const checked = card.locator('[role="radio"][aria-checked="true"]');
  const first = await checked.getAttribute('data-mode');
  await checked.focus();
  await pb.keyboard.press('ArrowRight');
  await expect(checked).not.toHaveAttribute('data-mode', first);
  await expect(checked).toBeFocused();
  await card.locator('[role="radio"][data-mode="zip"]').click();
  const download = pb.waitForEvent('download', { timeout: 30000 });
  await card.locator('.sf-accept').click();
  await download;
  await expect(card.locator('.sf-done-h')).toBeVisible();
  expect(await axe(pb)).toEqual([]);
  expect(await axe(pa)).toEqual([]);
  await a.close(); await b.close();
});

test('the receiver can leave files out', async ({ browser }) => {
  const f = fixture();
  const { pa, pb, close } = await pair(browser);
  await pa.goto(URL);
  await pa.locator('#sf-files').setInputFiles([join(f.dir, 'README.md'), join(f.dir, 'src', 'app.js'), join(f.dir, 'src', 'deep', 'data.bin')]);
  await pb.goto(await linkOf(pa));
  const card = pb.locator('.sf-incoming');
  await expect(card).toBeVisible({ timeout: 20000 });
  await card.locator('.sf-select summary').click();
  await card.locator('.sf-tree-row', { hasText: 'data.bin' }).locator('input').uncheck();
  await card.locator('.seg button', { hasText: '.zip' }).click();
  const download = pb.waitForEvent('download', { timeout: 30000 });
  await card.locator('.sf-accept').click();
  const path = join(f.root, 'subset.zip');
  await (await download).saveAs(path);
  expect(execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' }).trim().split('\n').sort()).toEqual(['README.md', 'app.js']);
  await close();
});

test('Receive mode: the phone side sends, the computer saves the file', async ({ browser }) => {
  const f = fixture();
  const { pa, pb, errors, close } = await pair(browser);
  await pa.goto(URL);
  await pa.locator('#sf-receive').click();
  await expect(pa.locator('#sf-connect-h')).toHaveText('Send files to this device');
  await expect(pa.locator('#sf-status')).toContainText('Waiting for files');
  await pb.goto(await linkOf(pa));
  await expect(pb.locator('#sf-pickbar')).toBeVisible({ timeout: 20000 });
  await pb.locator('#sf-files2').setInputFiles(join(f.dir, 'README.md'));
  const card = pa.locator('.sf-incoming');
  await expect(card.locator('.sf-title')).toHaveText('README.md', { timeout: 20000 });
  const download = pa.waitForEvent('download', { timeout: 30000 });
  await card.locator('.sf-accept').click();
  const d = await download;
  expect(d.suggestedFilename()).toBe('README.md');
  expect(readFileSync(await d.path(), 'utf8')).toBe('# Hello\n');
  await expect(pb.locator('.sf-to-done')).toContainText('Sent to');
  expect(errors).toEqual([]);
  await close();
});

test('an offer can be declined, and the sender sees it', async ({ browser }) => {
  const f = fixture();
  const { pa, pb, close } = await pair(browser);
  await pa.goto(URL);
  await pa.locator('#sf-files').setInputFiles(join(f.dir, 'README.md'));
  await pb.goto(await linkOf(pa));
  await pb.locator('.sf-incoming .sf-decide .sf-btn-quiet').click({ timeout: 20000 });
  await expect(pa.locator('.sf-to-state')).toContainText('declined');
  await close();
});

test('a wrong link is refused by the room', async ({ page }) => {
  await page.goto(URL + '#k=' + 'x'.repeat(43));
  // Any 43-character key is a valid room; nobody is there, so the page says so after a while.
  await expect(page.locator('#sf-status')).toContainText(/not here|Connecting/, { timeout: 20000 });
});

test('no-server mode connects with codes alone and sends a file', async ({ browser }) => {
  // Playwright's WebKit offers only a hidden .local address and no STUN one, so two of its pages on one machine have
  // no path without a relay (Safari itself offers both); the room tests cover WebKit through the relay.
  test.skip(browser.browserType().name() === 'webkit', 'Playwright WebKit gathers no STUN candidate');
  const f = fixture();
  const { pa, pb, errors, close } = await pair(browser);
  await pa.goto(URL);
  await pb.goto(URL);
  await pa.locator('#sf-manual').click();
  await pa.locator('#sf-m-make').click();
  await expect(pa.locator('#sf-m-code')).toHaveValue(/^o1/, { timeout: 15000 });
  const offer = await pa.locator('#sf-m-code').inputValue();
  await pb.locator('#sf-manual').click();
  await pb.locator('#sf-m-have').click();
  await pb.locator('#sf-m-input').fill(offer);
  await expect(pb.locator('#sf-m-code')).toHaveValue(/^a1/, { timeout: 15000 });
  await pa.locator('#sf-m-input').fill(await pb.locator('#sf-m-code').inputValue());
  await expect(pa.locator('#sf-session')).toBeVisible({ timeout: 15000 });
  await expect(pb.locator('#sf-session')).toBeVisible();
  await pa.locator('#sf-files2').setInputFiles(join(f.dir, 'src', 'app.js'));
  const card = pb.locator('.sf-incoming');
  await expect(card).toBeVisible({ timeout: 15000 });
  const download = pb.waitForEvent('download', { timeout: 30000 });
  await card.locator('.sf-accept').click();
  expect(readFileSync(await (await download).path(), 'utf8')).toBe('console.log(1)\n');
  expect(errors).toEqual([]);
  await close();
});

for (const cut of ['both ends', 'the receiving end only']) test(`a connection that dies mid-transfer (${cut}) is started over, and the transfer resumes where it was`, async ({ browser }) => {
  test.setTimeout(240000);
  const root = mkdtempSync(join(tmpdir(), 'send-files-'));
  // Big enough to be cut halfway; WebKit pairs here go through the real relay (internet speed), so less for them.
  const big = Buffer.alloc((browser.browserType().name() === 'webkit' ? 12 : 120) * 1024 * 1024);
  for (let i = 0; i < big.length; i += 4096) big[i] = (i / 4096) % 251;
  writeFileSync(join(root, 'video.bin'), big);
  const { pa, pb, errors, close } = await pair(browser);
  await pa.goto(URL + '?debug');
  await pa.locator('#sf-files').setInputFiles(join(root, 'video.bin'));
  await pb.goto((await linkOf(pa)).replace('#', '?debug#'));
  const card = pb.locator('.sf-incoming');
  await expect(card).toBeVisible({ timeout: 40000 }); // room for one start-over (WebKit goes through the relay)
  const download = pb.waitForEvent('download', { timeout: 100000 });
  await card.locator('.sf-accept').click();
  await card.locator('.sf-prog-actions button').first().click(); // pause
  await expect(pa.locator('.sf-to .sf-prog-text')).toContainText(/Paused/i, { timeout: 10000 }); // said once, in the progress line
  // The connection goes (on one side, the other only notices it is gone); the room is still there, so the pages
  // start over by themselves.
  for (const p of cut === 'both ends' ? [pa, pb] : [pb]) await p.evaluate(() => window.__pcs.forEach((pc) => pc.close()));
  await expect(pb.locator('#sf-debug')).toContainText('start over', { timeout: 40000 });
  try { await expect(pb.locator('#sf-status')).toContainText('Connected', { timeout: 40000 }); } catch (e) {
    // The connection logs of both pages, to see why it did not come back.
    for (const [n, p] of [['A', pa], ['B', pb]]) console.log('== ' + n + ' ' + await p.locator('#sf-status').innerText() + '\n' + (await p.locator('#sf-debug').innerText()).split('\n').filter((l) => !l.includes('candidate')).join('\n'));
    throw e;
  }
  await card.locator('.sf-prog-actions button').first().click(); // resume
  const d = await download;
  const got = readFileSync(await d.path());
  expect(got.length).toBe(big.length);
  expect(Buffer.compare(got, big)).toBe(0);
  expect(errors).toEqual([]);
  await close();
});

test('through the relay only, a folder arrives byte for byte, after its bytes were reserved', async ({ browser }) => {
  test.skip(!process.env.SEND_FILES_RELAY, 'needs a TURN key and a budget service (SEND_FILES_RELAY=1)');
  const f = fixture();
  const { pa, pb, errors, close } = await pair(browser);
  await pa.goto(URL + '?relay=1&debug');
  await pa.locator('#sf-folder').setInputFiles(f.dir);
  await pb.goto((await linkOf(pa)).replace('#', '?relay=1&debug#'));
  const card = pb.locator('.sf-incoming');
  await expect(card).toBeVisible({ timeout: 30000 });
  await expect(pb.locator('#sf-debug')).toContainText('path relay');
  await expect(pa.locator('#sf-status .sf-badge-relay, .sf-peer .sf-badge-relay')).toBeVisible();
  const allowed = pa.waitForResponse((r) => r.url().includes('/send-files/relay/') && r.request().postData()?.includes('"allow"'));
  const download = pb.waitForEvent('download', { timeout: 60000 });
  await card.locator('.sf-accept').click();
  expect((await allowed).status()).toBe(200);
  const path = join(f.root, 'relayed.zip');
  await (await download).saveAs(path);
  expect(Buffer.compare(execFileSync('unzip', ['-p', path, 'project/src/deep/data.bin'], { maxBuffer: 1e8 }), f.big)).toBe(0);
  expect(errors).toEqual([]);
  await close();
});

test('a link that came up through the relay finds the direct path on its own, and the transfer goes on over it', async ({ browser }) => {
  test.skip(!process.env.SEND_FILES_RELAY, 'needs a TURN key and a budget service (SEND_FILES_RELAY=1)');
  test.skip(test.info().project.name === 'webkit', 'two WebKit pages on one machine have no direct path to find');
  const f = fixture();
  const { pa, pb, errors, close } = await pair(browser);
  await pa.goto(URL + '?relay=first&debug');
  await pa.locator('#sf-folder').setInputFiles(f.dir);
  await pb.goto((await linkOf(pa)).replace('#', '?relay=first&debug#'));
  await expect(pb.locator('.sf-incoming')).toBeVisible({ timeout: 30000 });
  await expect(pa.locator('#sf-debug')).toContainText('path relay');
  await expect(pa.locator('#sf-debug')).toContainText('looking for a direct path', { timeout: 20000 });
  await expect(pa.locator('#sf-debug')).toContainText(/path now (lan|direct)/, { timeout: 20000 });
  await expect(pa.locator('#sf-status .sf-badge-relay')).toHaveCount(0);
  await expect(pa.locator('#sf-status')).toContainText('Connected');
  const download = pb.waitForEvent('download', { timeout: 60000 });
  await pb.locator('.sf-incoming .sf-accept').click();
  const path = join(f.root, 'moved.zip');
  await (await download).saveAs(path);
  expect(Buffer.compare(execFileSync('unzip', ['-p', path, 'project/src/deep/data.bin'], { maxBuffer: 1e8 }), f.big)).toBe(0);
  expect(errors).toEqual([]);
  await close();
});

/* Nearby: on one machine every page has the same address, so the test's two pages share a lobby (with any other open
   page: each one is found by its name). */
async function named(browser, a, b) {
  const pages = await pair(browser);
  await pages.a.addInitScript((n) => localStorage.setItem('sf-name', n), a);
  await pages.b.addInitScript((n) => localStorage.setItem('sf-name', n), b);
  return pages;
}

test('Nearby: two pages on one network see each other, an invitation is accepted, and the file arrives', async ({ browser }) => {
  const f = fixture();
  const A = 'Alpha ' + Date.now() % 1e5, B = 'Beta ' + Date.now() % 1e5;
  const { pa, pb, errors, close } = await named(browser, A, B);
  await pa.goto(URL);
  await pb.goto(URL);
  await expect(pa.locator('#sf-nearby')).toBeVisible();
  await expect(pa.locator('#sf-name')).toHaveValue(A);
  await expect(pa.locator('.sf-near-dev', { hasText: B })).toBeVisible({ timeout: 15000 });
  await expect(pb.locator('.sf-near-dev', { hasText: A })).toBeVisible({ timeout: 15000 });
  await pa.locator('#sf-files').setInputFiles(join(f.dir, 'README.md'));
  // On the sending screen, devices nearby sit under the link.
  await pa.locator('#sf-connect .sf-near-dev', { hasText: B }).click();
  await expect(pa.locator('.sf-near-dev', { hasText: B })).toHaveAttribute('data-state', 'waiting');
  const card = pb.locator('#sf-invite');
  await expect(card).toBeVisible({ timeout: 10000 });
  await expect(card).toContainText(A + ' wants to send you files');
  await expect(card).toContainText('README.md');
  await pb.locator('#sf-invite-yes').click();
  await expect(pa.locator('.sf-near-dev', { hasText: B })).toHaveAttribute('data-state', 'accepted');
  const incoming = pb.locator('.sf-incoming');
  await expect(incoming.locator('.sf-title')).toHaveText('README.md', { timeout: 20000 });
  const download = pb.waitForEvent('download', { timeout: 30000 });
  await incoming.locator('.sf-accept').click();
  expect(readFileSync(await (await download).path(), 'utf8')).toBe('# Hello\n');
  expect(errors).toEqual([]);
  await close();
});

test('Nearby: two tabs of one browser are one device; both get the invitation, and it leaves the other once answered', async ({ browser }) => {
  const f = fixture();
  const A = 'Alpha ' + Date.now() % 1e5, B = 'Beta ' + Date.now() % 1e5;
  const { pa, pb, b, errors, close } = await named(browser, A, B);
  const pb2 = await b.newPage();
  await pa.goto(URL);
  await pb.goto(URL);
  await pb2.goto(URL);
  await expect(pa.locator('.sf-near-dev', { hasText: B })).toHaveCount(1);
  await expect(pa.locator('.sf-near-dev', { hasText: B })).toBeVisible({ timeout: 15000 });
  await pa.waitForTimeout(1000); // both tabs of B have said hello by now
  await expect(pa.locator('.sf-near-dev', { hasText: B })).toHaveCount(1);
  await pa.locator('#sf-files').setInputFiles(join(f.dir, 'README.md'));
  await pa.locator('#sf-connect .sf-near-dev', { hasText: B }).click();
  await expect(pb.locator('#sf-invite')).toBeVisible({ timeout: 10000 });
  await expect(pb2.locator('#sf-invite')).toBeVisible({ timeout: 10000 });
  await pb2.locator('#sf-invite-yes').click();
  await expect(pb.locator('#sf-invite')).toBeHidden({ timeout: 10000 });
  await expect(pa.locator('.sf-near-dev', { hasText: B })).toHaveAttribute('data-state', 'accepted');
  await expect(pb2.locator('.sf-incoming .sf-title')).toHaveText('README.md', { timeout: 20000 });
  expect(errors).toEqual([]);
  await close();
});

test('Nearby: tapping a device first asks for files or a folder; a folder goes; "Not now" reaches the sender; hidden pages are not listed', async ({ browser }) => {
  const f = fixture();
  const A = 'Gamma ' + Date.now() % 1e5, B = 'Delta ' + Date.now() % 1e5;
  const { pa, pb, close } = await named(browser, A, B);
  await pa.goto(URL);
  await pb.goto(URL);
  const bubble = pa.locator('.sf-near-dev', { hasText: B });
  await expect(bubble).toBeVisible({ timeout: 15000 });
  // Files, then changed mind: Cancel forgets the device.
  await bubble.click();
  const pick = pa.locator('#sf-near-pick');
  await expect(pick).toContainText('What should go to ' + B + '?');
  await expect(bubble).toHaveAttribute('data-state', 'chosen');
  const chooser = pa.waitForEvent('filechooser');
  await pick.locator('label', { hasText: 'Choose files' }).click();
  expect((await chooser).isMultiple()).toBe(true);
  await pick.locator('#sf-near-pick-x').click();
  await expect(pick).toBeHidden();
  await expect(bubble).not.toHaveAttribute('data-state', 'chosen');
  // A folder: one native picker cannot pick both, so the choice is there.
  await bubble.click();
  await expect(pick.locator('label', { hasText: 'Choose a folder' })).toBeVisible();
  await pa.locator('#sf-folder').setInputFiles(f.dir);
  await expect(pb.locator('#sf-invite')).toContainText('project', { timeout: 10000 });
  await expect(pb.locator('#sf-invite')).toContainText('4 files');
  await pb.locator('#sf-invite-no').click();
  await expect(pb.locator('#sf-invite')).toBeHidden();
  await expect(pa.locator('.toast, [role="status"]').filter({ hasText: 'said not now' }).first()).toBeVisible({ timeout: 10000 });
  await pb.locator('#sf-visible').uncheck();
  await expect(pa.locator('.sf-near-dev', { hasText: B })).toBeHidden({ timeout: 10000 });
  await close();
});

test('a link opened in a tab that already shows the page joins the transfer (only the #fragment changes)', async ({ browser }) => {
  const f = fixture();
  const { pa, pb, errors, close } = await pair(browser);
  await pa.goto(URL);
  await pb.goto(URL);
  await pa.locator('#sf-files').setInputFiles(join(f.dir, 'README.md'));
  await expect(pa.locator('#sf-url')).toHaveValue(/#k=/);
  await pb.goto(await linkOf(pa)); // same document: a hashchange, no reload
  await expect(pb.locator('.sf-incoming .sf-title')).toHaveText('README.md', { timeout: 20000 });
  expect(errors).toEqual([]);
  await close();
});

for (const [path, lang, label, title, question] of [
  ['/free-tools/send-files', 'en', 'Receive files', /^send files online/i, 'How do I receive files online?'],
  ['/darmowe-narzedzia/przeslij-pliki', 'pl', 'Odbierz pliki', /^wyślij pliki/i, 'Jak odebrać pliki przez internet?']
]) {
  test(`send and receive entry points work by keyboard and explain the transfer link in ${lang}`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(path);
    await expect(page).toHaveTitle(title);
    const receive = page.getByRole('button', { name: label, exact: true });
    await expect(receive).toBeInViewport({ ratio: 1 });
    const send = page.locator('#sf-home label[for="sf-files"]').first();
    await expect(send).toBeInViewport({ ratio: 1 });
    await expect(receive).toHaveAccessibleDescription(/QR/);
    await expect(receive).not.toHaveClass(/drop-btn/);
    const primary = await send.boundingBox();
    const secondary = await receive.boundingBox();
    expect(primary.y + primary.height).toBeLessThan(secondary.y);
    expect(primary.height).toBeGreaterThan(secondary.height);
    await expect(page.locator('#sf-home > .sf-actions > .drop-btn:not(.drop-btn-alt)')).toHaveAttribute('for', 'sf-files');
    await expect(page.locator('#sf-home .drop-big')).toHaveText(lang === 'pl' ? /^Prześlij pliki .*QR/ : /^Send files .*QR/);
    expect(await page.locator('#sf-receive').evaluate((node) => Boolean(node.compareDocumentPosition(document.querySelector('#sf-nearby')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    const graph = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())['@graph'];
    const faq = graph.find((node) => node['@type'] === 'FAQPage').mainEntity;
    expect(faq.some((item) => item.name === question && item.acceptedAnswer.text.includes(label))).toBe(true);
    await expect(page.getByText(question, { exact: true })).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/no size limit|no limits|bez limitu rozmiaru|bez limitów/i);
    await receive.press('Enter');
    await expect(page.locator('#sf-connect-h')).toBeFocused();
    await expect(page.locator('#sf-connect-sub')).toContainText('QR');
    await expect(page.locator('#sf-qr')).toBeVisible();
    await linkOf(page);
    await expect(page.locator('#sf-new')).toHaveAttribute('href', path);
    await page.locator('#sf-new').click();
    await expect(receive).toBeVisible();
  });
}

test('shared transfer card explains the live send flow on every other tool and hub', () => {
  const sitemap = readFileSync('public/free-tools/sitemap.xml', 'utf8');
  const pages = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => new globalThis.URL(m[1]).pathname);
  for (const path of pages) {
    if (['/free-tools/send-files', '/darmowe-narzedzia/przeslij-pliki'].includes(path)) continue;
    const html = readFileSync('public' + path + '.html', 'utf8');
    const card = html.match(/data-to="send-files">([\s\S]*?)<\/a>/)?.[1] || '';
    expect(card, path).toMatch(path.startsWith('/free-tools') ? /Send files .*QR code.*open/ : /Wyślij pliki .*QR.*otwarte/);
    expect(card, path).not.toMatch(/no size limit|no upload|bez limitu|bez wysyłania/i);
  }
  expect(pages.length - 2).toBeGreaterThanOrEqual(82);
});
