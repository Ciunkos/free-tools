/* send-files: where received files go. Each sink takes files one after another, as they arrive:
   open(entry) gives a writer { write(bytes), close() }; finish() when all are in; abort() when cancelled.

   - folder: straight into a folder the person picks (File System Access, Chromium), the tree as sent, constant memory.
     Existing files are never overwritten: "name (2).ext" instead (an empty file left by a stopped copy excepted).
     A folder that holds an earlier, stopped copy of the same files is continued: earlierCopy finds what is there whole.
   - zip:    one .zip streamed as files arrive (client-zip: STORE, ZIP64, UTF-8 names, dates kept), into a file the person
     picks (Chromium) or into a download at the end.
   - files:  each file in memory, then downloaded or shared (phones: Save to Photos via the share sheet). */
/** kit.mjs is the site's (served next to this folder); loaded when something is saved, so Node can test the rest. */
const download = async (...a) => (await import('../kit.mjs')).download(...a);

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

const numbered = (name, n) => {
  const dot = name.lastIndexOf('.');
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  return `${base} (${n})${ext}`;
};

async function freeName(dir, name) {
  if (!(await exists(dir, name))) return name;
  for (let n = 2; n < 10_000; n++) if (!(await exists(dir, numbered(name, n)))) return numbered(name, n);
  throw new Error('no_free_name');
}

/** In a folder with an earlier copy: whether `name` can be written, being free or an empty file (a copy stopped before
    writing it). Names this transfer used are the caller's to rule out: its own files are empty until they are closed. */
async function mergeFree(dir, name) {
  try { return (await (await dir.getFileHandle(name)).getFile()).size === 0; } catch (e) {
    return e?.name === 'NotFoundError' && !(await exists(dir, name));
  }
}

/**
 * What an earlier, stopped copy of these files left in the folder picked: `have`, the entries there whole: same name,
 * same size (a browser writes a file to its place only when it is complete, so a whole size is a finished file), and
 * written after the file it copies last changed (one edited since, even to the same size, is sent again).
 * The copy is either in a folder of the offer's top name, or the picked folder is that folder itself (`inside`).
 * Returns { have: Set<entry id>, bytes, merge: Set<top name, or '' for loose files>, inside: top name | null,
 *           stale: temporary files of writes a closed tab never finished, next to files to be sent; clean() removes them }.
 */
const SKEW_MS = 2000;
export async function earlierCopy(root, entries, { budgetMs = 15_000, now = () => Date.now() } = {}) {
  const until = now() + budgetMs;
  const listing = new Map();
  /** A folder's files by name with their handles, read once. */
  const list = async (dir) => {
    if (!listing.has(dir)) listing.set(dir, (async () => {
      const files = new Map(), dirs = new Map();
      try { for await (const [name, h] of dir.entries()) (h.kind === 'directory' ? dirs : files).set(name, h); } catch { /* unreadable: nothing there */ }
      return { files, dirs };
    })());
    return listing.get(dir);
  };
  const paths = new Set(entries.map((e) => e.path));
  const tryIn = async (base, strip) => {
    const have = new Set(), merge = new Set(), stale = [];
    let bytes = 0;
    const folders = new Map([['', base]]);
    for (const e of entries) {
      if (now() > until) break;
      let parts = e.path.split('/');
      if (strip) { if (parts[0] !== strip || parts.length < 2) continue; parts = parts.slice(1); }
      let at = '', dir = base;
      for (const name of parts.slice(0, -1)) {
        const next = at + '/' + name;
        if (!folders.has(next)) folders.set(next, dir ? (await list(dir)).dirs.get(name) || null : null);
        dir = folders.get(next);
        at = next;
        if (!dir) break;
      }
      if (!dir) continue;
      const { files } = await list(dir);
      // Chrome writes a file to name.crswap and moves it into place when done: one left by a tab closed mid-file.
      if (files.has(parts.at(-1) + '.crswap') && !paths.has(e.path + '.crswap')) stale.push({ dir, name: parts.at(-1) + '.crswap' });
      const handle = files.get(parts.at(-1));
      if (!handle) continue;
      try {
        const there = await handle.getFile();
        if (there.size !== e.size) continue;
        // Two seconds of room for the two clocks; a copy older than the file's last change is not this file.
        if (e.mtime && there.lastModified && there.lastModified + SKEW_MS < e.mtime) continue;
      } catch { continue; }
      have.add(e.id);
      bytes += e.size;
      merge.add(strip ? '' : parts.length > 1 ? parts[0] : '');
    }
    const clean = () => Promise.allSettled(stale.map((x) => x.dir.removeEntry(x.name)));
    return { have, bytes, merge: strip ? new Set() : merge, inside: strip || null, stale, clean };
  };
  // The picked folder as the copy itself: only when everything sent is in that one folder (else the rest lands in it).
  const top = entries[0]?.path.includes('/') ? entries[0].path.split('/')[0] : null;
  const oneTop = top && entries.every((e) => e.path.startsWith(top + '/'));
  const found = [await tryIn(root, null)];
  if (oneTop && root.name === top) found.push(await tryIn(root, top));
  return found.sort((a, b) => b.have.size - a.have.size)[0];
}

/** Shell links and class ids: Chrome will not write them to a disk (a click on one runs something). */
const SHELL = /\.(lnk|scf|url|\{[0-9a-f-]{36}\})$/i;

/**
 * A name to try when the disk (Chrome, on its behalf) refused one that is legal where it came from: invisible format
 * characters (some emoji have one), shell links, odd whitespace. Never the same name back.
 */
export function fallbackName(name) {
  let out = String(name).normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}<>:"/\\|?*~]/gu, '_').replace(/\s+/g, ' ').replace(/^ +(?=.)|[. ]+$/g, '');
  if (SHELL.test(out)) out += '_';
  if (!out || out === '.' || out === '..') out = 'file';
  return out === name ? '_' + out : out;
}

/** Errors after which nothing more can be written there: the transfer stops. Any other stops only that one file. */
const FATAL = new Set(['QuotaExceededError', 'NotAllowedError', 'NotFoundError']);
/** Refusals of one file (its name, its kind: Chrome blocks some files, such as scripts in a .git folder or programs Safe
   Browsing stops), never of the folder: a folder full of them (.git/hooks, a bin folder) is not a reason to stop. */
const ONE_FILE = new Set(['TypeError', 'SecurityError', 'TypeMismatchError', 'AbortError']);
/** Files closed in the background at once: small files do not wait on the disk one by one. */
const CLOSING = 8;
/** Other failures in a row that mean the folder, not the files, is the trouble. */
const IN_A_ROW = 20;

/**
 * Writes into a folder the person picked. One file that cannot be written (a name the disk refuses, a file the browser
 * blocks) is written under another name or left out, and listed in `problems`; the transfer goes on. A full disk, a
 * permission taken back or a folder gone stops it.
 */
export function folderSink(root, { merge = new Set(), inside = null } = {}) {
  /** Folders by path: their handle, whether this transfer made them (then only its own names are in them), and whether
      they hold an earlier copy being continued (then folders in them are opened, not made anew). */
  const dirs = new Map([['', { handle: root, ours: false, merge: merge.has('') || Boolean(inside), names: new Set() }]]);
  const renamed = new Map([...merge].filter(Boolean).map((n) => [n, n]));
  if (inside) renamed.set(inside, root.name);
  /** The path in the folder: without its top folder when the person picked that folder itself. */
  const place = (path) => (inside && path.startsWith(inside + '/') ? path.slice(inside.length + 1) : path);
  const problems = [];
  /** Files closed whole (their size): what stays in the folder if the transfer stops. */
  const saved = { files: 0, bytes: 0 };
  const writing = new Set();
  const closing = new Set();
  let fatal = null, inARow = 0;

  const isFatal = (e) => FATAL.has(e?.name) || inARow >= IN_A_ROW;
  const check = () => { if (fatal) throw fatal; };
  const failed = (entry, e, as = null) => {
    if (!ONE_FILE.has(e?.name) && !(e instanceof TypeError)) inARow += 1;
    problems.push({ path: entry.path, error: e?.name || 'Error', message: String(e?.message || e).slice(0, 200), as });
    if (isFatal(e)) fatal ??= Object.assign(e instanceof Error ? e : new Error(String(e)), { path: entry.path });
  };

  /** A free name in a folder; in one this transfer made, without asking the disk. */
  const free = async (dir, name) => {
    let out = name, n = 2;
    if (dir.merge) {
      // Names are compared as the disk does (macOS and Windows: A.txt is a.txt), the ones this transfer used first.
      while (dir.names.has(out.toLowerCase()) || !(await mergeFree(dir.handle, out))) { out = numbered(name, n++); if (n > 10_000) throw new Error('no_free_name'); }
      return out;
    }
    if (!dir.ours) return freeName(dir.handle, name);
    while (dir.names.has(out.toLowerCase())) out = numbered(name, n++);
    return out;
  };
  /** Makes or opens `name` in `dir` (a folder or a file), under a fallback name when the disk refuses it. */
  const make = async (dir, name, kind, isFree = false) => {
    const get = (x) => (kind === 'dir' ? dir.handle.getDirectoryHandle(x, { create: true }) : dir.handle.getFileHandle(x, { create: true }));
    let as = isFree ? name : await free(dir, name);
    let handle;
    try { handle = await get(as); } catch (e) {
      if (!ONE_FILE.has(e?.name) && !(e instanceof TypeError)) throw e;
      as = await free(dir, fallbackName(name));
      handle = await get(as);
    }
    dir.names.add(as.toLowerCase());
    return { handle, as };
  };
  const dirOf = async (path) => {
    const parts = place(path).split('/').slice(0, -1);
    let at = '', dir = dirs.get('');
    for (let i = 0; i < parts.length; i++) {
      let name = parts[i];
      at += '/' + name;
      if (!dirs.has(at) && (i === 0 ? merge.has(name) || Boolean(inside) : dir.merge)) {
        // Continuing an earlier copy: its folders are opened as they are (a file in the way: a new name after all).
        try { dirs.set(at, { handle: await dir.handle.getDirectoryHandle(name, { create: true }), ours: false, merge: true, names: new Set() }); } catch (e) {
          if (e?.name !== 'TypeMismatchError') throw e;
        }
      }
      if (!dirs.has(at)) {
        // The top folder gets a free name once (the same folder sent twice: " (2)"), so it is always new, as is all in it.
        const top = i === 0 && !inside;
        if (top && !renamed.has(name)) renamed.set(name, await freeName(dir.handle, name));
        if (top) name = renamed.get(name);
        const made = await make(dir, name, 'dir', top);
        if (top) renamed.set(parts[0], made.as);
        dirs.set(at, { handle: made.handle, ours: true, names: new Set() });
      }
      dir = dirs.get(at);
    }
    return dir;
  };
  /** A writer that takes the bytes of a file that could not be written, so the rest of the transfer goes on. */
  const nothing = { write() { check(); }, close() { check(); } };

  return {
    kind: 'folder',
    problems,
    saved,
    async open(entry) {
      check();
      const want = entry.path.split('/').pop();
      let made, stream, dir;
      /** A file left out is not left behind empty (making its handle made the file). */
      const remove = () => { if (made) dir.handle.removeEntry(made.as).catch(() => {}); };
      try {
        dir = await dirOf(entry.path);
        made = await make(dir, want, 'file');
        try { stream = await made.handle.createWritable(); } catch (e) {
          // Refused for its name or kind: once more under a plainer name.
          if (e?.name !== 'SecurityError' || made.as !== want) throw e;
          remove();
          made = await make(dir, fallbackName(want), 'file');
          stream = await made.handle.createWritable();
        }
      } catch (e) {
        remove();
        failed(entry, e);
        check();
        return nothing;
      }
      writing.add(stream);
      const b = batcher(stream);
      let broken = false;
      const fail = (e) => { broken = true; writing.delete(stream); Promise.resolve(stream.abort?.()).catch(() => {}).finally(remove); failed(entry, e); check(); };
      return {
        async write(bytes) {
          check();
          if (broken) return;
          try { await b.write(bytes); } catch (e) { fail(e); }
        },
        async close() {
          check();
          if (broken) return;
          writing.delete(stream);
          const done = (async () => {
            try {
              await b.flush();
              await stream.close();
              inARow = 0;
              saved.files += 1;
              saved.bytes += entry.size || 0;
              if (made.as !== want) problems.push({ path: entry.path, error: 'renamed', message: '', as: made.as });
            } catch (e) { failed(entry, e); await Promise.resolve(stream.abort?.()).catch(() => {}); remove(); }
          })();
          closing.add(done);
          done.finally(() => closing.delete(done));
          while (closing.size >= CLOSING) await Promise.race(closing);
          check();
        }
      };
    },
    async finish() {
      await Promise.all(closing);
      check();
      problems.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      return { kind: 'folder', name: renamed.size === 1 ? [...renamed.values()][0] : root.name, problems };
    },
    async abort() {
      for (const s of [...writing]) await s.abort?.().catch(() => {});
      writing.clear();
      await Promise.allSettled(closing);
    }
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
      if (blob) await download(name, blob, 'application/zip');
      return { kind: 'zip', name, blob };
    },
    async abort() { ended = true; wake?.(); try { await writable?.abort(); } catch { /* gone */ } }
  };
}

/* ---------- one file, to a file picked ---------- */

/** Where one file goes (Chromium): a save dialog with its name. */
export async function pickSaveFile(name) {
  return window.showSaveFilePicker({ id: 'send-files', suggestedName: name, startIn: 'downloads' });
}

/** One file written to disk as it arrives: constant memory, whatever its size (a download is held in memory). */
export async function fileSink(handle) {
  const stream = await handle.createWritable();
  const b = batcher(stream);
  let closed = false;
  return {
    kind: 'file',
    async open() { return { write: (bytes) => b.write(bytes), close: async () => { await b.flush(); await stream.close(); closed = true; } }; },
    async finish() { return { kind: 'file', name: handle.name }; },
    async abort() { if (!closed) await stream.abort?.().catch(() => {}); }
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
  for (const f of files) { await download(f.name, f, f.type); await new Promise((ok) => setTimeout(ok, 350)); }
}
