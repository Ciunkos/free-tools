/* send-files: what the person picks, as [{ path, file }]. From the file and folder pickers, a drop (files and whole
   folders, read recursively), or a paste (a screenshot). Also the small thumbnails the other side sees before it
   accepts. Nothing here leaves the browser except through the connection the person opened. */
import { CLUTTER, MAX_THUMBS, THUMB_MAX } from './protocol.mjs';

export const fromInput = (fileList) => [...fileList].map((file) => ({ path: file.webkitRelativePath || file.name, file }));

/** Everything dropped, folders included. Must be called inside the drop event (the items die after it). */
export async function fromDrop(dataTransfer) {
  const items = [...(dataTransfer.items || [])].filter((i) => i.kind === 'file');
  const entries = items.map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return fromInput(dataTransfer.files || []);
  const out = [];
  const fileOf = (e) => new Promise((ok, no) => e.file(ok, no));
  const read = (reader) => new Promise((ok, no) => reader.readEntries(ok, no));
  async function walk(entry, prefix) {
    if (entry.isFile) {
      try { out.push({ path: prefix + entry.name, file: await fileOf(entry) }); } catch { /* unreadable: skipped */ }
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      // readEntries gives at most 100 at a time; keep asking until it gives none.
      for (let batch = await read(reader); batch.length; batch = await read(reader)) for (const child of batch) await walk(child, prefix + entry.name + '/');
    }
  }
  for (const e of entries) await walk(e, '');
  return out;
}

const two = (n) => String(n).padStart(2, '0');
/** A pasted screenshot is called "image.png" by every browser; it gets a name like the one the system would give it. */
export function fromPaste(clipboardData, now = new Date()) {
  const files = [...(clipboardData?.files || [])];
  return files.map((file, i) => {
    if (!/^image\.(png|jpe?g|gif|webp)$/i.test(file.name) && file.name) return { path: file.name, file };
    const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
    const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`;
    return { path: `Screenshot ${stamp}${files.length > 1 ? ' (' + (i + 1) + ')' : ''}.${ext}`, file };
  });
}

export const withoutClutter = (picked) => picked.filter((p) => !CLUTTER.test(p.path));

/** The title the receiver sees: the one folder, the one file, or null (the page then says "N files"). */
export function titleOf(picked) {
  if (picked.length === 1) return picked[0].path.split('/').pop();
  const tops = new Set(picked.map((p) => (p.path.includes('/') ? p.path.split('/')[0] : '')));
  return tops.size === 1 && !tops.has('') ? [...tops][0] : null;
}

/** Small JPEG previews of the first images, as data URLs, for the receiver's preview. Best effort: any failure is skipped. */
export async function thumbnails(picked, max = MAX_THUMBS) {
  const out = [];
  for (let i = 0; i < picked.length && out.length < max; i++) {
    const { file } = picked[i];
    if (!/^image\/(jpeg|png|gif|webp|avif|heic|heif|bmp)$/.test(file.type) || file.size > 40e6) continue;
    try {
      const bitmap = await createImageBitmap(file, { resizeWidth: 192, resizeQuality: 'medium' });
      const scale = Math.min(1, 192 / bitmap.width), w = Math.max(1, Math.round(bitmap.width * scale)), h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
      bitmap.close?.();
      let data = canvas.toDataURL('image/jpeg', 0.72);
      if (data.length > THUMB_MAX) data = canvas.toDataURL('image/jpeg', 0.45);
      if (data.length <= THUMB_MAX && data.startsWith('data:image/jpeg;base64,')) out.push({ entry: i, data });
    } catch { /* this browser cannot decode it (HEIC outside Safari): an icon instead */ }
  }
  return out;
}
