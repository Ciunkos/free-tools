/* send-files: file-type icons, drawn here (no image requests): a page with a folded corner in the kind's colour, and
   the extension on a band, like the icons people know from their own file manager. Plus a folder and UI glyphs. */
export const KIND_COLOR = {
  image: '#0891b2', video: '#7c3aed', audio: '#db2777', pdf: '#dc2626', doc: '#2563eb', sheet: '#16a34a', slides: '#ea580c',
  archive: '#a16207', code: '#475569', text: '#64748b', font: '#9333ea', book: '#b45309', app: '#0f766e', file: '#6b7280'
};

/** A document icon for a kind (protocol.fileKind) and extension (letters and digits only, up to 4 shown). */
export function fileIcon(kind, ext = '') {
  const c = KIND_COLOR[kind] || KIND_COLOR.file;
  const label = String(ext).replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase();
  const size = label.length > 3 ? 7.5 : 9;
  return `<svg class="ficon" viewBox="0 0 40 48" aria-hidden="true"><path d="M6 1.5h20l12 12V44a2.5 2.5 0 0 1-2.5 2.5h-29A2.5 2.5 0 0 1 4 44V4A2.5 2.5 0 0 1 6.5 1.5z" style="fill:color-mix(in srgb, ${c} 9%, var(--surface));stroke:color-mix(in srgb, ${c} 45%, transparent)"/><path d="M26 1.5V11a2.5 2.5 0 0 0 2.5 2.5H38" style="fill:none;stroke:color-mix(in srgb, ${c} 45%, transparent)"/>${label ? `<rect x="2" y="28" width="${Math.max(18, label.length * 7 + 8)}" height="13" rx="3" fill="${c}"/><text x="${2 + Math.max(18, label.length * 7 + 8) / 2}" y="37.6" text-anchor="middle" font-family="ui-sans-serif,system-ui,sans-serif" font-weight="800" font-size="${size}" fill="#fff" letter-spacing=".3">${label}</text>` : `<circle cx="21" cy="30" r="5" fill="${c}"/>`}</svg>`;
}

export const folderIcon = () => `<svg class="ficon" viewBox="0 0 40 48" aria-hidden="true"><path d="M3 14.5A3.5 3.5 0 0 1 6.5 11h9.6l3.4 3.6H33.5A3.5 3.5 0 0 1 37 18.1V37a3.5 3.5 0 0 1-3.5 3.5h-27A3.5 3.5 0 0 1 3 37z" fill="#60a5fa"/><path d="M3 20h34v17a3.5 3.5 0 0 1-3.5 3.5h-27A3.5 3.5 0 0 1 3 37z" fill="#3b82f6"/></svg>`;

const ic = (d, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const GLYPH = {
  phone: ic('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
  tablet: ic('<rect x="4.5" y="2.5" width="15" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
  computer: ic('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  copy: ic('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2"/>'),
  share: ic('<path d="M12 3v12m0-12-4 4m4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>'),
  check: ic('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  pause: ic('<path d="M9 5v14M15 5v14"/>'),
  play: ic('<path d="M7 4.5v15l12-7.5z"/>'),
  x: ic('<path d="M6 6l12 12M18 6 6 18"/>'),
  lock: ic('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  plus: ic('<path d="M12 5v14M5 12h14"/>'),
  camera: ic('<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.7l1.5-2h4.6l1.5 2h1.7A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.5"/>'),
  download: ic('<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/>'),
  folder: ic('<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>'),
  zip: ic('<path d="M6 3h8l4 4v14H6z"/><path d="M11 3v2h2v2h-2v2h2v2h-2v2"/>'),
  files: ic('<path d="M8 3h7l4 4v11H8z"/><path d="M5 7v13h10"/>'),
  wifi: ic('<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.2" r=".6" fill="currentColor"/>', 14),
  globe: ic('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>', 14),
  relay: ic('<path d="M4 12h5l3-5 3 10 3-5h2"/>', 14),
  qr: ic('<rect x="3.5" y="3.5" width="6" height="6" rx="1"/><rect x="14.5" y="3.5" width="6" height="6" rx="1"/><rect x="3.5" y="14.5" width="6" height="6" rx="1"/><path d="M14.5 14.5h2.5v2.5M20.5 14.5v6h-3M14.5 20.5v-2"/>')
};
