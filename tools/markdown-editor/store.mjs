/* store.mjs: a tiny key-value store in IndexedDB (it can hold file handles, localStorage cannot). Falls back to
   localStorage for plain values when IndexedDB is unavailable (private modes of some browsers). Nothing leaves the device. */
const DB = 'markdown-editor', OS = 'kv';
let dbp;
const db = () => (dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(OS);
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
}));
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((ok, no) => { const t = d.transaction(OS, mode); const req = fn(t.objectStore(OS)); t.oncomplete = () => ok(req?.result); t.onerror = () => no(t.error); });
};
const LS = 'md-editor:';

export async function get(key) {
  try { return await tx('readonly', (s) => s.get(key)); }
  catch { try { const v = localStorage.getItem(LS + key); return v == null ? undefined : JSON.parse(v); } catch { return undefined; } }
}

export async function set(key, value) {
  try { await tx('readwrite', (s) => s.put(value, key)); }
  catch {
    /* A handle cannot be cloned outside IndexedDB: keep the rest. */
    try { localStorage.setItem(LS + key, JSON.stringify(value, (k, v) => (k === 'handle' ? undefined : v))); } catch { /* full or blocked: the draft is still in the editor */ }
  }
}
