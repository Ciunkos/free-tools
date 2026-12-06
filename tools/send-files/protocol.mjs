/* send-files protocol: what two browsers say over their data channel. Pure (no DOM), so Node tests it.

   One ordered, reliable RTCDataChannel per pair. Text messages are control (JSON, checked with zod: the other browser
   is not trusted); binary messages are file data: a 12-byte header [u32 entry][u64 offset] and up to CHUNK bytes.

   A transfer ("offer") is a manifest: the list of files with paths, sizes, types and dates, sent in parts, followed by
   a few small image thumbnails. The receiver looks, picks, and accepts. Files then go in manifest order, each at least
   one frame (an empty one for an empty file). The receiver acknowledges what it has written; the sender keeps at most
   WINDOW bytes unacknowledged, so a slow disk on the receiving side slows the sender instead of filling memory.
   After a dropped connection the receiver accepts again from where it stopped: { from: [entry, offset] }. */
import * as z from './vendor/zod.js';

export const VERSION = 1;
export const HEADER = 12;
/** Data per frame. 64 KiB including the header is the size every browser's data channel takes. */
export const CHUNK = 64 * 1024 - HEADER;
/** Bytes the sender may have sent that the receiver has not written yet. */
export const WINDOW = 16 * 1024 * 1024;
/** The data channel's own buffer: wait above HIGH, until it drains to LOW. */
export const HIGH = 8 * 1024 * 1024;
export const LOW = 1024 * 1024;
/** Manifest text per message, and the most parts (about 120 MB of file list) one offer may have. */
export const PART = 60_000;
export const MAX_PARTS = 2000;
export const MAX_ENTRIES = 250_000;
export const MAX_THUMBS = 24;
export const THUMB_MAX = 48_000;

/* ---------- frames ---------- */

export function encodeFrame(id, offset, data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data || 0);
  const out = new Uint8Array(HEADER + bytes.byteLength);
  const v = new DataView(out.buffer);
  v.setUint32(0, id);
  v.setUint32(4, Math.floor(offset / 2 ** 32));
  v.setUint32(8, offset >>> 0);
  out.set(bytes, HEADER);
  return out.buffer;
}

export function decodeFrame(buffer) {
  const buf = buffer instanceof ArrayBuffer ? buffer : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  if (buf.byteLength < HEADER || buf.byteLength > HEADER + CHUNK) return null;
  const v = new DataView(buf);
  return { id: v.getUint32(0), offset: v.getUint32(4) * 2 ** 32 + v.getUint32(8), data: new Uint8Array(buf, HEADER) };
}

/* ---------- paths ---------- */

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
/** A relative path safe to create anywhere: no "..", no absolute paths, no characters Windows or macOS refuse. Null if nothing is left. */
export function safePath(path) {
  if (typeof path !== 'string') return null;
  const parts = path.replace(/\\/g, '/').split('/')
    .map((p) => p.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').replace(/[. ]+$/, '').trim())
    .filter((p) => p && p !== '.' && p !== '..')
    .map((p) => (RESERVED.test(p) ? '_' + p : p))
    .map((p) => (p.length > 200 ? p.slice(0, 200) : p));
  if (!parts.length || parts.length > 64) return null;
  return parts.join('/');
}

/** Paths made unique the way file managers do: "photo.png", "photo (2).png". Case-insensitive, like most disks. */
export function uniquePaths(paths) {
  const seen = new Set();
  return paths.map((p) => {
    let out = p, n = 2;
    const dot = p.lastIndexOf('.'), slash = p.lastIndexOf('/');
    const [base, ext] = dot > slash + 1 ? [p.slice(0, dot), p.slice(dot)] : [p, ''];
    while (seen.has(out.toLowerCase())) out = `${base} (${n++})${ext}`;
    seen.add(out.toLowerCase());
    return out;
  });
}

/** Files the receiving side never wants: the litter macOS and Windows leave in folders. */
export const CLUTTER = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|\._[^/]*|\.Spotlight-V100|\.Trashes|\.fseventsd)(\/|$)/i;

/* ---------- manifest ---------- */

const Entry = z.object({
  id: z.int().check(z.gte(0), z.lte(MAX_ENTRIES)),
  path: z.string().check(z.minLength(1), z.maxLength(4096)),
  size: z.int().check(z.gte(0), z.lte(Number.MAX_SAFE_INTEGER)),
  type: z.string().check(z.maxLength(200)),
  mtime: z.int().check(z.gte(0), z.lte(8.64e15))
});
export const Manifest = z.object({
  v: z.literal(VERSION),
  id: z.string().check(z.regex(/^[A-Za-z0-9_-]{22}$/)),
  name: z.string().check(z.maxLength(300)),
  total: z.int().check(z.gte(0), z.lte(Number.MAX_SAFE_INTEGER)),
  entries: z.array(Entry).check(z.minLength(1), z.maxLength(MAX_ENTRIES))
});

/**
 * A manifest from picked files: [{ path, file }]. Paths are cleaned and made unique, ids are positions.
 * `name` is what the receiver sees as the title: the folder's name, the file's name, or "N files".
 */
export function buildManifest(picked, id, name) {
  const paths = uniquePaths(picked.map((p) => safePath(p.path) || 'file'));
  const entries = picked.map((p, i) => ({ id: i, path: paths[i], size: p.file.size, type: String(p.file.type || '').slice(0, 200), mtime: Math.max(0, Math.floor(p.file.lastModified || 0)) }));
  return { v: VERSION, id, name: String(name).slice(0, 300), total: entries.reduce((n, e) => n + e.size, 0), entries };
}

/** A manifest that came from the other side, checked and with its paths cleaned again; null when it is not one. */
export function checkManifest(value) {
  const parsed = Manifest.safeParse(value);
  if (!parsed.success) return null;
  const m = parsed.data;
  if (m.entries.some((e, i) => e.id !== i)) return null;
  if (m.entries.reduce((n, e) => n + e.size, 0) !== m.total) return null;
  const paths = uniquePaths(m.entries.map((e) => safePath(e.path) || 'file'));
  return { ...m, entries: m.entries.map((e, i) => ({ ...e, path: paths[i] })) };
}

/** The manifest as messages: { t: 'manifest', id, part, parts, text }, the JSON as it is (packManifest is smaller). */
export function manifestParts(manifest) {
  const text = JSON.stringify(manifest);
  const parts = Math.max(1, Math.ceil(text.length / PART));
  if (parts > MAX_PARTS) throw new Error('too_many_files');
  return Array.from({ length: parts }, (_, part) => ({ t: 'manifest', id: manifest.id, part, parts, text: text.slice(part * PART, (part + 1) * PART) }));
}

/** What a manifest may grow to when unpacked: 250,000 long paths. More is not a manifest. */
export const MAX_MANIFEST = 128 * 1024 * 1024;

async function squash(text) {
  return new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}
async function unsquash(bytes, max = MAX_MANIFEST) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); throw new Error('too_big'); }
    chunks.push(value);
  }
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}
const toB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64 = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4)), (c) => c.charCodeAt(0));

/**
 * The manifest as messages, deflated first ({ ..., z: 1 }, text in base64url): the paths of a big folder repeat a lot,
 * so 12,000 files are a few hundred kilobytes instead of a few megabytes, which matters through a relay.
 */
export async function packManifest(manifest) {
  const text = toB64(await squash(JSON.stringify(manifest)));
  const parts = Math.max(1, Math.ceil(text.length / PART));
  if (parts > MAX_PARTS) throw new Error('too_many_files');
  return Array.from({ length: parts }, (_, part) => ({ t: 'manifest', id: manifest.id, part, parts, z: 1, text: text.slice(part * PART, (part + 1) * PART) }));
}

/**
 * Puts manifest parts back together. add() returns null while parts are missing; with the last one, a promise of the
 * checked manifest, or of null when it cannot be read. progress() says how far the one under way is.
 */
export function manifestCollector() {
  let id = null, parts = [], got = 0;
  return {
    add(m) {
      if (m.part >= m.parts) return null;
      if (id !== m.id || parts.length !== m.parts) { id = m.id; parts = new Array(m.parts); got = 0; }
      if (parts[m.part] === undefined) got += 1;
      parts[m.part] = m.text;
      if (got < m.parts) return null;
      const all = parts.join('');
      id = null; parts = []; got = 0;
      return (async () => {
        try { return checkManifest(JSON.parse(m.z ? await unsquash(fromB64(all)) : all)); } catch { return null; }
      })();
    },
    progress: () => (id && got < parts.length ? { id, got, parts: parts.length } : null)
  };
}

/* ---------- control messages ---------- */

const offerId = z.string().check(z.regex(/^[A-Za-z0-9_-]{22}$/));
const ranges = z.array(z.tuple([z.int().check(z.gte(0)), z.int().check(z.gte(0))])).check(z.maxLength(10_000));
export const Control = z.discriminatedUnion('t', [
  z.object({ t: z.literal('hello'), v: z.int(), device: z.string().check(z.maxLength(60)), name: z.optional(z.string().check(z.maxLength(40))), kind: z.oneOf(['phone', 'tablet', 'computer']), mode: z.optional(z.oneOf(['send', 'receive'])), build: z.optional(z.string().check(z.maxLength(40))) }),
  z.object({ t: z.literal('manifest'), id: offerId, part: z.int().check(z.gte(0), z.lte(MAX_PARTS)), parts: z.int().check(z.gte(1), z.lte(MAX_PARTS)), z: z.optional(z.literal(1)), text: z.string().check(z.maxLength(PART)) }),
  // Ahead of the list (which a big folder takes a moment to send): what is coming, for the card meanwhile.
  z.object({ t: z.literal('summary'), id: offerId, name: z.string().check(z.maxLength(200)), files: z.int().check(z.gte(1), z.lte(MAX_ENTRIES)), total: z.int().check(z.gte(0)) }),
  z.object({ t: z.literal('thumb'), id: offerId, entry: z.int().check(z.gte(0), z.lte(MAX_ENTRIES)), data: z.string().check(z.maxLength(THUMB_MAX), z.regex(/^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$/)) }),
  z.object({ t: z.literal('accept'), id: offerId, skip: ranges, from: z.tuple([z.int().check(z.gte(0)), z.int().check(z.gte(0))]), done: z.optional(z.int().check(z.gte(0))) }),
  z.object({ t: z.literal('ack'), id: offerId, bytes: z.int().check(z.gte(0)) }),
  z.object({ t: z.literal('skip'), id: offerId, entry: z.int().check(z.gte(0), z.lte(MAX_ENTRIES)), why: z.optional(z.string().check(z.maxLength(40))) }),
  z.object({ t: z.literal('done'), id: offerId }),
  z.object({ t: z.literal('saved'), id: offerId }),
  z.object({ t: z.literal('decline'), id: offerId }),
  z.object({ t: z.literal('pause'), id: offerId }),
  z.object({ t: z.literal('resume'), id: offerId }),
  z.object({ t: z.literal('cancel'), id: offerId, why: z.optional(z.string().check(z.maxLength(40))) }),
  z.object({ t: z.literal('withdraw'), id: offerId })
]);

/** A control message from the other side, or null. */
export function readControl(text) {
  if (typeof text !== 'string' || text.length > 3 * PART) return null; // a manifest part's text is JSON inside JSON: escaping grows it
  try {
    const parsed = Control.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}

/* ---------- selection ---------- */

/** Ids not wanted, as sorted [first, last] ranges: small even when a whole folder of thousands is left out. */
export function toRanges(ids) {
  const s = [...new Set(ids)].sort((a, b) => a - b), out = [];
  for (const id of s) {
    const last = out[out.length - 1];
    if (last && last[1] === id - 1) last[1] = id;
    else out.push([id, id]);
  }
  return out;
}
export const inRanges = (ranges, id) => ranges.some(([a, b]) => id >= a && id <= b);

/** The entries to send, in order, from `from` = [entry, offset]: [{ entry, offset }]. */
export function plan(manifest, skip = [], from = [0, 0]) {
  const out = [];
  for (const e of manifest.entries) {
    if (e.id < from[0] || inRanges(skip, e.id)) continue;
    out.push({ entry: e, offset: e.id === from[0] ? Math.min(from[1], e.size) : 0 });
  }
  return out;
}

/** Bytes a plan moves. */
export const planBytes = (steps) => steps.reduce((n, s) => n + s.entry.size - s.offset, 0);

/* ---------- what things are ---------- */

const EXT = {
  image: 'jpg jpeg png gif webp heic heif avif bmp tif tiff svg ico raw cr2 nef arw dng psd',
  video: 'mp4 mov m4v webm mkv avi wmv flv 3gp mts',
  audio: 'mp3 m4a wav aac flac ogg opus aiff aif wma mid midi',
  pdf: 'pdf',
  doc: 'doc docx odt rtf pages',
  sheet: 'xls xlsx ods csv tsv numbers',
  slides: 'ppt pptx odp key',
  archive: 'zip rar 7z tar gz tgz bz2 xz zst dmg iso',
  code: 'js mjs cjs ts tsx jsx json html htm css scss py rb go rs java kt swift c h cpp hpp cs php sh zsh sql yml yaml toml xml vue svelte lock gradle',
  text: 'txt md markdown log ini cfg conf env',
  font: 'ttf otf woff woff2',
  book: 'epub mobi azw3',
  app: 'exe msi apk ipa app pkg deb rpm'
};
const KIND_OF = Object.fromEntries(Object.entries(EXT).flatMap(([k, list]) => list.split(' ').map((e) => [e, k])));
/** A broad kind for an icon: image, video, audio, pdf, doc, sheet, slides, archive, code, text, font, book, app or file. */
export function fileKind(path, type = '') {
  const ext = (String(path).split('/').pop().match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  if (ext && KIND_OF[ext]) return KIND_OF[ext];
  const major = String(type).split('/')[0];
  if (['image', 'video', 'audio'].includes(major)) return major;
  if (/pdf/.test(type)) return 'pdf';
  if (/zip|compressed|x-tar/.test(type)) return 'archive';
  if (major === 'text') return 'text';
  return 'file';
}
export const extOf = (path) => ((String(path).split('/').pop().match(/\.([a-z0-9]{1,6})$/i) || [])[1] || '').toUpperCase();

/** Bytes for people: 0 B, 912 KB, 4.2 MB, 1.07 GB (decimal units, like macOS and phones). */
export function formatBytes(n, lang = 'en') {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = n;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
  const digits = i === 0 ? 0 : v < 10 ? 2 : v < 100 ? 1 : 0;
  return new Intl.NumberFormat(lang === 'pl' ? 'pl-PL' : 'en-US', { maximumFractionDigits: digits, minimumFractionDigits: i === 0 ? 0 : Math.min(digits, 1) }).format(v) + ' ' + units[i];
}

/** A short device description from the user agent, shown to the other side: "iPhone · Safari", "Mac · Chrome". */
export function describeDevice(ua = '', touch = 0) {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1) ? 'iPad' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android' : 'Android tablet')
    : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  const kind = os === 'iPhone' || os === 'Android' ? 'phone' : os === 'iPad' || os === 'Android tablet' ? 'tablet' : 'computer';
  return { label: browser ? `${os} · ${browser}` : os, kind };
}

/** Buckets for analytics: never a name, a path or an exact size. */
export const countBucket = (n) => (n <= 1 ? '1' : n <= 10 ? '2-10' : n <= 100 ? '11-100' : n <= 1000 ? '101-1000' : '1000+');
export const sizeBucket = (b) => (b < 1e6 ? '<1MB' : b < 1e8 ? '1-100MB' : b < 1e9 ? '100MB-1GB' : b < 1e10 ? '1-10GB' : '10GB+');

/* ---------- relay servers from the room ---------- */

const iceUrl = z.string().check(z.regex(/^(stun|stuns|turn|turns):[^\s]{1,300}$/));
const iceServer = z.object({ urls: z.union([iceUrl, z.array(iceUrl).check(z.maxLength(12))]), username: z.optional(z.string().check(z.maxLength(500))), credential: z.optional(z.string().check(z.maxLength(500))) });
/** The room's answer with STUN and TURN servers (edge/transfer-room.mjs#relay), checked before a connection uses it. */
export const RelayServers = z.object({ ok: z.literal(true), iceServers: z.array(iceServer).check(z.minLength(1), z.maxLength(8)), expires: z.number() });
