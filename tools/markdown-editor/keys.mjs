/* keys.mjs: shortcut labels, shared by the page (build) and app.mjs. Written as {mod}S, {alt}1, {mod}⇧E; shown as
   Ctrl+S, Alt+1, Ctrl+Shift+E on Windows and Linux, ⌘S, ⌥1, ⌘⇧E on a Mac. Also the same shortcuts as "Mod+Shift+E"
   names (data-key on buttons) for tooltips. */
export const keyLabel = (k, mac = false) => k.replace(/\{mod\}/g, mac ? '⌘' : 'Ctrl+').replace(/\{alt\}/g, mac ? '⌥' : 'Alt+').replace(/⇧/g, mac ? '⇧' : 'Shift+');

/** "Mod+Shift+E" → "⌘⇧E" or "Ctrl+Shift+E". */
export const comboLabel = (combo, mac = false) => {
  const parts = combo.split('+');
  if (!mac) return parts.map((p) => (p === 'Mod' ? 'Ctrl' : p)).join('+');
  return parts.map((p) => ({ Mod: '⌘', Shift: '⇧', Alt: '⌥' }[p] || p)).join('');
};
