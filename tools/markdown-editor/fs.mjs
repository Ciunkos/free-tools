/* fs.mjs: open and save real files the way Excalidraw does. With the File System Access API (Chrome, Edge, Opera)
   the opened or first-saved file keeps a handle, so Save writes back to the same file on disk; if the handle is gone
   or permission is refused, Save falls back to Save as. Elsewhere: a file input to open, a download to save.
   `w` is the window (tests pass a fake). */

export const ACCEPT = ['.md', '.markdown', '.mdown', '.mkd', '.txt'];
const TYPES = [{ description: 'Markdown', accept: { 'text/markdown': ACCEPT.filter((x) => x !== '.txt'), 'text/plain': ['.txt'] } }];

export const supported = (w = globalThis) => typeof w.showOpenFilePicker === 'function' && typeof w.showSaveFilePicker === 'function';
const aborted = (e) => e?.name === 'AbortError';

/** "notes" → "notes.md"; keeps a name that already ends in a known text extension; strips characters file systems refuse. */
export function ensureExt(name, fallback = 'Untitled') {
  const n = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  if (!n) return fallback + '.md';
  return /\.(md|markdown|mdown|mkd|txt)$/i.test(n) ? n : n + '.md';
}

/** A file name from the document's first heading (or first line), for the first save of an untitled document. */
export function suggestName(text, fallback = 'Untitled') {
  const h = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/m.exec(text || '');
  const line = h ? h[1] : (String(text || '').split('\n').find((l) => l.trim()) || '');
  const clean = line.replace(/[*_`~[\]()!#>]/g, '').replace(/https?:\/\/\S+/g, '').trim().slice(0, 60).trim();
  return ensureExt(clean, fallback);
}

/** A fast fingerprint of the text (FNV-1a), to tell whether the file on disk has the editor's text. */
export function fingerprint(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + ':' + text.length;
}

async function writeTo(handle, text) {
  const out = await handle.createWritable();
  await out.write(new Blob([text], { type: 'text/markdown' }));
  await out.close();
}

async function canWrite(handle) {
  if (typeof handle.queryPermission !== 'function') return true;
  const o = { mode: 'readwrite' };
  if ((await handle.queryPermission(o)) === 'granted') return true;
  return (await handle.requestPermission(o)) === 'granted';
}

/**
 * Save the text. Returns { handle, name, how: 'same' | 'picker' | 'download' }, or null when the person cancelled.
 * `as` forces the picker (Save as). `download(name, text)` is the fallback without the API.
 */
export async function save({ text, name, handle = null, as = false, download }, w = globalThis) {
  if (handle && !as) {
    try {
      if (await canWrite(handle)) { await writeTo(handle, text); return { handle, name: handle.name || name, how: 'same' }; }
    } catch (e) { if (aborted(e)) return null; /* moved, deleted or refused: ask where to save */ }
  }
  if (supported(w)) {
    let h;
    try { h = await w.showSaveFilePicker({ suggestedName: ensureExt(name), types: TYPES, id: 'markdown' }); }
    catch (e) { if (aborted(e)) return null; throw e; }
    await writeTo(h, text);
    return { handle: h, name: h.name || ensureExt(name), how: 'picker' };
  }
  download(ensureExt(name), text);
  return { handle: null, name: ensureExt(name), how: 'download' };
}

/** Open a file. Returns { text, name, handle }, or null when cancelled. `pick()` is the fallback (a file input) without the API. */
export async function open({ pick }, w = globalThis) {
  if (supported(w)) {
    let handle;
    try { [handle] = await w.showOpenFilePicker({ types: TYPES, id: 'markdown', multiple: false }); }
    catch (e) { if (aborted(e)) return null; throw e; }
    const file = await handle.getFile();
    return { text: await file.text(), name: file.name, handle };
  }
  const file = await pick();
  return file ? { text: await file.text(), name: file.name, handle: null } : null;
}

/** A dropped item: the file, plus a writable handle when the browser gives one (Chrome: getAsFileSystemHandle).
    Call it inside the drop handler: the items stop working once the event returns, so both are taken before any await. */
export async function fromDrop(items) {
  const it = [...(items || [])].find((x) => x.kind === 'file');
  const file = it?.getAsFile();
  if (!file) return null;
  const pending = typeof it.getAsFileSystemHandle === 'function' ? it.getAsFileSystemHandle().catch(() => null) : null;
  const h = pending ? await pending : null;
  return { text: await file.text(), name: file.name, handle: h?.kind === 'file' ? h : null, file };
}

/** Is this file something the editor can open (a text file by type or extension)? */
export const isText = (file) => /^text\//.test(file.type || '') || ACCEPT.some((x) => (file.name || '').toLowerCase().endsWith(x));
