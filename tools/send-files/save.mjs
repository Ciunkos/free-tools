/* send-files: where received files go. Each sink takes files one after another, as they arrive:
   open(entry) gives a writer { write(bytes), close() }; finish() when all are in; abort() when cancelled.

   - folder: straight into a folder the person picks (File System Access, Chromium), the tree as sent, constant memory.
     Existing files are never overwritten: "name (2).ext" instead.
   - zip:    one .zip streamed as files arrive (client-zip: STORE, ZIP64, UTF-8 names, dates kept), into a file the person
     picks (Chromium) or into a download at the end.
   - files:  each file in memory, then downloaded or shared (phones: Save to Photos via the share sheet). */
import { download } from '../kit.mjs';

/** Writes are batched: many small writes to a file are slow in every browser. */
const BATCH = 4 * 1024 * 1024;

export const can = {
  folder: () => typeof window !== 'undefined' && 'showDirectoryPicker' in window,
  pickFile: () => typeof window !== 'undefined' && 'showSaveFilePicker' in window,
  shareFiles: (files) => { try { return !!navigator.canShare?.({ files }); } catch { return false; } }
};

function batcher(target) {
  let parts = [], size = 0;
  const flush = async () => { if (!size) return; const blob = new Blob(parts); parts = []; size = 0; await target.write(blob); };
  return {
    async write(bytes) { parts.push(bytes.slice()); size += bytes.byteLength; if (size >= BATCH) await flush(); },
    flush
  };
}

/* ---------- folder ---------- */

export async function pickFolder() {
  return window.showDirectoryPicker({ id: 'send-files', mode: 'readwrite', startIn: 'downloads' });
}

async function exists(dir, name) {
  try { await dir.getFileHandle(name); return true; } catch { /* not there */ }
  try { await dir.getDirectoryHandle(name); return true; } catch { return false; }
}

async function freeName(dir, name) {
  if (!(await exists(dir, name))) return name;
  const dot = name.lastIndexOf('.');
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let n = 2; n < 10_000; n++) if (!(await exists(dir, `${base} (${n})${ext}`))) return `${base} (${n})${ext}`;
  throw new Error('no_free_name');
}

export function folderSink(root) {
  const dirs = new Map([['', root]]);
  /* A top folder that already exists (the same folder sent twice) gets its own " (2)" name once, for the whole transfer. */
  const renamed = new Map();
  const dirOf = async (path) => {
    const parts = path.split('/').slice(0, -1);
    let at = '', dir = root;
    for (let i = 0; i < parts.length; i++) {
      let name = parts[i];
      if (i === 0) {
        if (!renamed.has(name)) renamed.set(name, await freeName(root, name));
        name = renamed.get(name);
      }
      at += '/' + name;
      if (!dirs.has(at)) dirs.set(at, await dir.getDirectoryHandle(name, { create: true }));
      dir = dirs.get(at);
    }
    return dir;
  };
  const open = [];
  return {
    kind: 'folder',
    async open(entry) {
      const dir = await dirOf(entry.path);
      const name = await freeName(dir, entry.path.split('/').pop());
      const handle = await dir.getFileHandle(name, { create: true });
      const stream = await handle.createWritable();
      open.push(stream);
      const b = batcher(stream);
      return { write: (bytes) => b.write(bytes), close: async () => { await b.flush(); await stream.close(); open.splice(open.indexOf(stream), 1); } };
    },
    async finish() { return { kind: 'folder', name: root.name }; },
    async abort() { for (const s of open.splice(0)) await s.abort?.().catch(() => {}); }
  };
}

/* ---------- zip ---------- */

export async function pickZipFile(name) {
  return window.showSaveFilePicker({ id: 'send-files', suggestedName: name, startIn: 'downloads', types: [{ description: 'ZIP', accept: { 'application/zip': ['.zip'] } }] });
}

/** A zip of everything, streamed. `handle` is a file picked with pickZipFile, or null to download it at the end. */
export async function zipSink(name, handle = null) {
  const { makeZip } = await import('./vendor/zip.js');
  const files = [];
  let wake = null, ended = false;
  async function* entries() {
    for (;;) {
      if (files.length) { yield files.shift(); continue; }
      if (ended) return;
      await new Promise((ok) => { wake = ok; });
    }
  }
  const push = (x) => { files.push(x); wake?.(); wake = null; };
  const zip = makeZip(entries());
  const writable = handle ? await handle.createWritable() : null;
  const done = writable ? zip.pipeTo(writable).then(() => null) : new Response(zip).blob();
  done.catch(() => {});
  return {
    kind: 'zip',
    async open(entry) {
      let ctl, more = null;
      const input = new ReadableStream({ start(c) { ctl = c; }, pull() { more?.(); more = null; } }, new ByteLengthQueuingStrategy({ highWaterMark: BATCH }));
      push({ name: entry.path, lastModified: new Date(entry.mtime || Date.now()), size: entry.size, input });
      return {
        async write(bytes) {
          ctl.enqueue(bytes.slice());
          // The zip is written as fast as the disk takes it; wait while it is behind.
          while (ctl.desiredSize !== null && ctl.desiredSize <= 0) await new Promise((ok) => { more = ok; setTimeout(ok, 500); });
        },
        close() { ctl.close(); }
      };
    },
    async finish() {
      ended = true; wake?.();
      const blob = await done;
      if (blob) download(name, blob, 'application/zip');
      return { kind: 'zip', name, blob };
    },
    async abort() { ended = true; wake?.(); try { await writable?.abort(); } catch { /* gone */ } }
  };
}

/* ---------- files in memory ---------- */

export function memorySink() {
  const out = [];
  return {
    kind: 'files',
    async open(entry) {
      const parts = [];
      return {
        write(bytes) { parts.push(bytes.slice()); },
        close() { out.push(new File(parts, entry.path.split('/').pop(), { type: entry.type || 'application/octet-stream', lastModified: entry.mtime || Date.now() })); }
      };
    },
    async finish() { return { kind: 'files', files: out }; },
    abort() { out.length = 0; }
  };
}

/** Downloads files one by one (browsers may ask once whether this site can download several). */
export async function downloadAll(files) {
  for (const f of files) { download(f.name, f, f.type); await new Promise((ok) => setTimeout(ok, 350)); }
}
