/* app.mjs: the Markdown editor. A plain textarea works from the first paint; Monaco (vendor/monaco.js) replaces it
   when it arrives, on phones too. The preview renders on every change
   (render.mjs + DOMPurify), keeps unchanged blocks, and scrolls with the editor. Files open and save the Excalidraw
   way (fs.mjs), the draft and settings live in IndexedDB (store.mjs), and nothing is ever sent anywhere. */
import { $, $$, track, strings, toast, download, debounce } from '../kit.mjs';
import { stats } from '../character-counter/count.mjs';
import { createRenderer, needs, toggleTask, continueList } from './render.mjs';
import * as files from './fs.mjs';
import * as store from './store.mjs';
import { emailHtml, cleanHtml, writeRich, writeText } from './email.mjs';
import { htmlDocument, printPdf } from './export.mjs';
import { keyLabel, comboLabel } from './keys.mjs';

const U = strings();
const V = U.version ? '?v=' + U.version : '';
const vendor = (f) => new URL('./vendor/' + f + V, import.meta.url).href;
/* Same test as Monaco's, so ⌘ in labels always matches the keys Monaco listens to. */
const MAC = /Macintosh|iPhone|iPad|iPod/.test(navigator.userAgent);
const MOD = MAC ? '⌘' : 'Ctrl+';
const fill = (s, o = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (k in o ? o[k] : k === 'mod' ? MOD : ''));
const UNTITLED = U.untitled + '.md';
const WELCOME = MAC ? U.welcome : U.welcome.replace(/⌘/g, 'Ctrl+');

const app = $('#md-app'), doc = $('#md-doc'), preview = $('#md-preview'), ta = $('#md-text'), nameEl = $('#md-name'), gutter = $('#md-gutter');
const narrow = matchMedia('(max-width: 760px)');
const mqDark = matchMedia('(prefers-color-scheme: dark)');

const S = { name: UNTITLED, handle: null, disk: null, view: 'split', split: 50, theme: 'auto', sync: true, focus: false };
let ed = null, monaco = null, focusKey = null;

/* ---------- Editors: one interface over the textarea and Monaco ---------- */

function textareaEditor(el) {
  const on = { change: new Set(), sel: new Set(), scroll: new Set() };
  const fire = (k) => on[k].forEach((f) => f());
  el.addEventListener('input', () => fire('change'));
  el.addEventListener('scroll', () => fire('scroll'), { passive: true });
  document.addEventListener('selectionchange', () => { if (document.activeElement === el) fire('sel'); });
  const offset = (n) => { const ls = el.value.split('\n'); let s = 0; for (let i = 0; i < n && i < ls.length; i++) s += ls[i].length + 1; return s; };
  /* insertText keeps the native undo stack; when the field cannot take focus (hidden pane) it falls back to setRangeText. */
  const insert = (text, a, b) => {
    el.focus({ preventScroll: true });
    if (document.activeElement === el) { el.setSelectionRange(a, b); if (document.execCommand('insertText', false, text)) return; }
    el.setRangeText(text, a, b, 'end'); fire('change');
  };
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || el.selectionStart !== el.selectionEnd) return;
    const p = el.selectionStart, ls = el.value.lastIndexOf('\n', p - 1) + 1, le = el.value.indexOf('\n', p);
    const next = continueList(el.value.slice(ls, p));
    if (next === null) return;
    e.preventDefault();
    if (next === '') { if (!el.value.slice(p, le === -1 ? undefined : le).trim()) insert('', ls, p); else insert('\n', p, p); return; }
    insert('\n' + next, p, p);
  });
  return {
    kind: 'text', el,
    get: () => el.value,
    set(text, undoable) { if (undoable) insert(text, 0, el.value.length); else { el.value = text; fire('change'); } el.setSelectionRange(0, 0); el.scrollTop = 0; },
    onChange: (f) => on.change.add(f), onSelection: (f) => on.sel.add(f), onScroll: (f) => on.scroll.add(f),
    selection: () => el.value.slice(el.selectionStart, el.selectionEnd),
    position() { const b = el.value.slice(0, el.selectionStart).split('\n'); return { line: b.length, col: b.at(-1).length + 1 }; },
    offset: () => el.selectionStart,
    focus: () => el.focus({ preventScroll: true }),
    lineText: (n) => el.value.split('\n')[n] ?? '',
    replaceLine(n, text) { const a = offset(n); insert(text, a, a + (el.value.split('\n')[n] || '').length); },
    reveal(n) { const a = offset(n); el.focus({ preventScroll: true }); el.setSelectionRange(a, a); el.scrollTop = Math.max(0, n * 24 - el.clientHeight / 3); },
    /* Wrapped lines make line positions unknowable here, so the textarea syncs by scroll fraction. */
    ratio: () => el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight),
    setRatio: (r) => { el.scrollTop = r * (el.scrollHeight - el.clientHeight); }
  };
}

function monacoEditor(m, e) {
  const model = e.getModel();
  const wrap = (mark) => {
    const sels = e.getSelections(), L = mark.length;
    const edits = sels.map((s) => { const t = model.getValueInRange(s); const un = t.length >= 2 * L && t.startsWith(mark) && t.endsWith(mark); return { range: s, text: un ? t.slice(L, -L) : mark + t + mark, un }; });
    e.pushUndoStop();
    e.executeEdits('format', edits.map(({ range, text }) => ({ range, text })), () => sels.map((s, i) => {
      const d = edits[i].un ? -L : L, one = s.startLineNumber === s.endLineNumber;
      if (s.isEmpty()) return new m.Selection(s.startLineNumber, s.startColumn + L, s.startLineNumber, s.startColumn + L);
      return new m.Selection(s.startLineNumber, s.startColumn, s.endLineNumber, s.endColumn + (one ? 2 * d : d));
    }));
    e.pushUndoStop();
  };
  return {
    kind: 'monaco', e,
    get: () => model.getValue(),
    set(text, undoable) {
      if (undoable) { e.pushUndoStop(); e.executeEdits('replace', [{ range: model.getFullModelRange(), text, forceMoveMarkers: true }]); e.pushUndoStop(); }
      else model.setValue(text);
      e.setPosition({ lineNumber: 1, column: 1 }); e.setScrollTop(0);
    },
    onChange: (f) => model.onDidChangeContent(f),
    onSelection: (f) => e.onDidChangeCursorSelection(f),
    onScroll: (f) => e.onDidScrollChange((x) => { if (x.scrollTopChanged) f(); }),
    selection: () => (e.getSelections() || []).map((s) => model.getValueInRange(s)).filter(Boolean).join('\n'),
    position: () => { const p = e.getPosition() || { lineNumber: 1, column: 1 }; return { line: p.lineNumber, col: p.column }; },
    focus: () => e.focus(),
    lineText: (n) => (n + 1 <= model.getLineCount() ? model.getLineContent(n + 1) : ''),
    replaceLine(n, text) { const l = n + 1; e.pushUndoStop(); e.executeEdits('task', [{ range: new m.Range(l, 1, l, model.getLineMaxColumn(l)), text }]); e.pushUndoStop(); },
    reveal(n) { const l = Math.min(n + 1, model.getLineCount()); e.revealLineInCenterIfOutsideViewport(l); e.setPosition({ lineNumber: l, column: model.getLineMaxColumn(l) }); e.focus(); },
    /* The top visible source line as a fraction (0-based), wrapped lines included. */
    topLine() {
      const top = e.getScrollTop(), n = model.getLineCount();
      let l = e.getVisibleRanges()[0]?.startLineNumber || 1;
      while (l < n && e.getTopForLineNumber(l + 1) <= top) l++;
      while (l > 1 && e.getTopForLineNumber(l) > top) l--;
      const a = e.getTopForLineNumber(l), b = l < n ? e.getTopForLineNumber(l + 1) : a + 24;
      return l - 1 + Math.min(1, Math.max(0, (top - a) / Math.max(1, b - a)));
    },
    scrollToLine(x) {
      const n = model.getLineCount(), l = Math.min(n, Math.floor(x) + 1);
      const a = e.getTopForLineNumber(l), b = l < n ? e.getTopForLineNumber(l + 1) : a;
      e.setScrollTop(a + (b - a) * (x - Math.floor(x)));
    },
    lineCount: () => model.getLineCount(),
    bold: () => wrap('**'), italic: () => wrap('*')
  };
}

/* ---------- Preview ---------- */

let R = null, purify = null, lastSrc = null;
const PURIFY = { ADD_ATTR: ['target'], FORBID_TAGS: ['style', 'form', 'base', 'link', 'meta'] };
const KEY = (n) => (n.nodeType === 1 ? n.outerHTML.replace(/ data-line="\d+"/g, '') : '#' + n.textContent);

/* Keep blocks whose HTML did not change (their highlighted code, math and diagrams stay), update their line numbers. */
function morph(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const pool = new Map();
  for (const el of doc.childNodes) { const k = el._k; if (k == null) continue; if (!pool.has(k)) pool.set(k, []); pool.get(k).push(el); }
  const out = [];
  for (const n of [...tpl.content.childNodes]) {
    if (n.nodeType !== 1 && !n.textContent.trim()) continue;
    const k = KEY(n), old = pool.get(k)?.shift();
    if (old) {
      if (old.nodeType === 1) {
        const a = [old, ...old.querySelectorAll('[data-line]')], b = [n, ...n.querySelectorAll('[data-line]')];
        if (a.length === b.length) a.forEach((el, i) => { const v = b[i].getAttribute('data-line'); if (v != null && el.getAttribute('data-line') !== v) el.setAttribute('data-line', v); });
      }
      out.push(old);
    } else { n._k = k; out.push(n); }
  }
  const cur = [...doc.childNodes];
  if (cur.length !== out.length || cur.some((c, i) => c !== out[i])) doc.replaceChildren(...out);
}

function render() {
  if (!R || !ed) return;
  const src = ed.get();
  if (src === lastSrc) return;
  lastSrc = src;
  /* Document headings stay headings for screen readers (role="heading") without adding h1s to the page; copies and exports turn them back (email.mjs). */
  const html = purify.sanitize(R.render(src), PURIFY).replace(/<h([1-6])(?=[\s>])/g, '<div role="heading" aria-level="$1" data-h="$1"').replace(/<\/h[1-6]>/g, '</div>');
  morph(html);
  decorate(needs(html));
  invalidate();
  if (S.sync && splitOn() && lead !== 'preview') syncFromEditor();
}
let renderT;
const scheduleRender = () => { clearTimeout(renderT); renderT = setTimeout(render, (ed?.get().length || 0) > 60000 ? 220 : 40); };

const css = (href) => new Promise((ok) => {
  if ($(`link[href="${href}"]`)) return ok();
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
  l.onload = l.onerror = () => ok(); document.head.append(l);
});

/* Copy buttons on code, highlighting (Monaco's own tokenizers), math (KaTeX) and diagrams (Mermaid), the last two loaded on demand. */
function decorate(need = needs(doc.innerHTML)) {
  for (const pre of doc.querySelectorAll('pre:not([data-ui])')) {
    pre.dataset.ui = '1';
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'code-copy', textContent: U.copyCode });
    pre.append(b);
  }
  if (need.code && monaco) highlight();
  if (need.math) mathPass();
  if (need.mermaid) mermaidPass();
}

let langs;
const langId = (name) => {
  if (!langs) {
    langs = { json: 'javascript', jsonc: 'javascript', sh: 'shell', bash: 'shell', zsh: 'shell', console: 'shell', shell: 'shell', yml: 'yaml', md: 'markdown', html: 'html', xml: 'xml', svg: 'xml', vue: 'html', jsx: 'javascript', tsx: 'typescript' };
    for (const l of monaco.languages.getLanguages()) {
      langs[l.id] = l.id;
      for (const a of l.aliases || []) langs[a.toLowerCase()] ??= l.id;
      for (const x of l.extensions || []) langs[x.replace(/^\./, '').toLowerCase()] ??= l.id;
    }
  }
  return langs[name];
};
function highlight() {
  for (const code of doc.querySelectorAll('pre > code[data-lang]:not([data-hl])')) {
    code.dataset.hl = '1';
    const id = langId(code.dataset.lang);
    if (!id) continue;
    monaco.editor.colorize(code.textContent.replace(/\n$/, ''), id, { tabSize: 2 }).then((h) => { code.innerHTML = h; invalidate(); }).catch(() => {});
  }
}

let katexP;
function mathPass() {
  if (!doc.querySelector('.math:not([data-tex])')) return;
  katexP ||= Promise.all([import(vendor('katex.js')), css(vendor('katex.css'))]).then(([m]) => m.katex);
  katexP.then((katex) => {
    for (const el of doc.querySelectorAll('.math:not([data-tex])')) {
      const tex = el.textContent;
      el.dataset.tex = tex;
      try { katex.render(tex, el, { displayMode: el.classList.contains('math-display'), throwOnError: false, output: 'htmlAndMathml' }); } catch { el.textContent = tex; }
    }
    invalidate();
  }).catch(() => { katexP = null; });
}

let mermaidP, mermaidTheme, mmdN = 0;
function mermaidPass() {
  if (!doc.querySelector('.mermaid:not([data-done])')) return;
  mermaidP ||= import(vendor('mermaid.js')).then((m) => m.mermaid);
  mermaidP.then(async (mermaid) => {
    const theme = dark() ? 'dark' : 'default';
    if (theme !== mermaidTheme) { mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme, fontFamily: 'ui-sans-serif, -apple-system, "Segoe UI", Roboto, sans-serif' }); mermaidTheme = theme; }
    for (const el of doc.querySelectorAll('.mermaid:not([data-done])')) {
      const src = el.dataset.src ?? el.textContent, id = 'mmd-' + ++mmdN;
      el.dataset.src = src; el.dataset.done = '1';
      try {
        const { svg } = await mermaid.render(id, src);
        el.innerHTML = svg; el.setAttribute('role', 'img'); el.setAttribute('aria-label', U.diagram);
      } catch (e) {
        document.getElementById('d' + id)?.remove(); document.getElementById(id)?.remove();
        const box = Object.assign(document.createElement('div'), { className: 'mermaid-error' });
        box.textContent = U.diagramError + '\n' + String(e?.message || e).slice(0, 500);
        el.replaceChildren(box);
      }
    }
    invalidate();
  }).catch(() => { mermaidP = null; });
}
function rethemeDiagrams() {
  if (!mermaidTheme || mermaidTheme === (dark() ? 'dark' : 'default')) return;
  for (const el of doc.querySelectorAll('.mermaid[data-done]')) { el.textContent = el.dataset.src; delete el.dataset.done; el.removeAttribute('role'); }
  mermaidPass();
}

/* ---------- Scroll sync ---------- */

let blocks = null, lead = null, leadT, syncRaf;
const invalidate = () => { blocks = null; };
const splitOn = () => S.view === 'split' && !narrow.matches && !S.focus;
function anchors() {
  if (blocks) return blocks;
  const base = preview.getBoundingClientRect().top - preview.scrollTop, seen = new Set();
  blocks = [];
  for (const el of doc.querySelectorAll('[data-line]')) {
    if (el.tagName === 'INPUT') continue;
    const line = Number(el.dataset.line);
    if (seen.has(line)) continue;
    seen.add(line);
    blocks.push({ line, top: el.getBoundingClientRect().top - base });
  }
  blocks.sort((a, b) => a.line - b.line);
  const last = doc.lastElementChild;
  blocks.end = last ? last.getBoundingClientRect().bottom - base : 0;
  return blocks;
}
const PAD = 24;
function syncFromEditor() {
  if (ed.kind === 'text') { preview.scrollTop = ed.ratio() * (preview.scrollHeight - preview.clientHeight); return; }
  const b = anchors(), L = ed.topLine();
  if (!b.length) return;
  const i = b.findLastIndex((x) => x.line <= L);
  let y;
  if (i < 0) y = b[0].line ? (L / b[0].line) * b[0].top : 0;
  else { const a = b[i], n = b[i + 1] || { line: ed.lineCount(), top: b.end }; y = a.top + (n.line > a.line ? Math.min(1, (L - a.line) / (n.line - a.line)) : 0) * (n.top - a.top); }
  preview.scrollTop = Math.max(0, y - PAD);
}
function syncFromPreview() {
  if (ed.kind === 'text') { ed.setRatio(preview.scrollTop / Math.max(1, preview.scrollHeight - preview.clientHeight)); return; }
  const b = anchors(), y = preview.scrollTop + PAD;
  if (!b.length) return;
  const i = b.findLastIndex((x) => x.top <= y);
  let L;
  if (i < 0) L = b[0].top > 0 ? (y / b[0].top) * b[0].line : 0;
  else { const a = b[i], n = b[i + 1] || { line: ed.lineCount(), top: b.end }; L = a.line + (n.top > a.top ? Math.min(1, (y - a.top) / (n.top - a.top)) : 0) * (n.line - a.line); }
  ed.scrollToLine(Math.max(0, L));
}
const leadBy = (who) => { lead = who; clearTimeout(leadT); leadT = setTimeout(() => { lead = null; }, 140); };
function onEditorScroll() { if (!S.sync || !splitOn() || lead === 'preview') return; leadBy('editor'); cancelAnimationFrame(syncRaf); syncRaf = requestAnimationFrame(syncFromEditor); }
preview.addEventListener('scroll', () => { if (!S.sync || !splitOn() || lead === 'editor' || !ed) return; leadBy('preview'); cancelAnimationFrame(syncRaf); syncRaf = requestAnimationFrame(syncFromPreview); }, { passive: true });
new ResizeObserver(invalidate).observe(doc);
doc.addEventListener('load', invalidate, true);

/* ---------- Status: counts, cursor, saved state ---------- */

const plural = new Intl.PluralRules(U.lang === 'pl' ? 'pl' : 'en'), nf = new Intl.NumberFormat(U.lang === 'pl' ? 'pl-PL' : 'en-US');
const many = (forms, n) => fill(forms[plural.select(n)] || forms.other, { n: nf.format(n) });
/* Count what a reader sees: link text without the URL, no markup characters. */
const plain = (s) => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, ' ').replace(/^\s{0,3}(?:#{1,6}|>|[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '').replace(/^(?:```|~~~).*$/gm, '').replace(/[*_~`|#>]/g, ' ').replace(/[ \t]+/g, ' ');
function statsText(text) {
  const s = stats(plain(text).trim(), U.lang);
  const out = [many(U.words, s.words), many(U.chars, s.chars)];
  if (s.words) out.push(fill(U.read, { n: Math.max(1, Math.round(s.readingSeconds / 60)) }));
  return out.join(' · ');
}
const updateStats = debounce(() => { const sel = ed.selection(); $('#md-stats').textContent = sel ? fill(U.selection, { s: statsText(sel) }) : statsText(ed.get()); }, 150);
const updatePos = () => { const p = ed.position(); $('#md-pos').textContent = fill(U.pos, { l: nf.format(p.line), c: nf.format(p.col) }); };
function updateSaved() {
  const dirty = !!S.disk && files.fingerprint(ed.get()) !== S.disk;
  const el = $('#md-saved');
  el.dataset.state = !S.disk ? 'local' : dirty ? 'dirty' : 'disk';
  el.textContent = !S.disk ? U.savedLocal : fill(dirty ? U.dirtyDisk : U.savedDisk, { name: S.name });
  $('#md-dirty').hidden = !dirty;
  document.title = (dirty ? '● ' : '') + S.name + ' · ' + U.app;
  return dirty;
}
addEventListener('beforeunload', (e) => { if (ed && S.handle && updateSaved()) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- Persistence ---------- */

const saveDoc = () => store.set('doc', { text: ed.get(), name: S.name, handle: S.handle, disk: S.disk });
const persist = debounce(saveDoc, 400);
/* Settings are small and read before the first paint, so they go to localStorage (synchronous: a reload right after a change keeps it). */
const PREFS = 'md-editor:prefs';
const savePrefs = () => { try { localStorage.setItem(PREFS, JSON.stringify({ view: S.view, split: S.split, theme: S.theme, sync: S.sync })); } catch { /* blocked storage: defaults next time */ } };
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREFS) || 'null'); } catch { return null; } };
addEventListener('pagehide', () => ed && saveDoc());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && ed) saveDoc(); });

function changed() { scheduleRender(); persist(); updateSaved(); updateStats(); }

function wire(x) {
  x.onChange(changed);
  x.onSelection(() => { updateStats(); updatePos(); });
  x.onScroll(onEditorScroll);
}

/* ---------- Files ---------- */

const pick = () => new Promise((ok) => {
  const i = Object.assign(document.createElement('input'), { type: 'file', accept: files.ACCEPT.join(',') + ',text/*' });
  i.addEventListener('change', () => ok(i.files[0] || null), { once: true });
  i.addEventListener('cancel', () => ok(null), { once: true });
  i.click();
});
function load({ text, name, handle }, how) {
  const before = ed.get(), had = before.trim() && before !== WELCOME && before !== text;
  ed.set(text, true);
  S.name = name || UNTITLED; S.handle = handle || null; S.disk = handle ? files.fingerprint(text) : null;
  nameEl.value = S.name;
  changed(); saveDoc();
  toast(fill(U.opened, { name: S.name }) + (had ? ' ' + fill(U.undoHint) : ''), had ? 3600 : 1800);
  track('md_opened', { how, handle: !!handle });
}
async function doOpen() {
  try { const r = await files.open({ pick }); if (r) load(r, 'picker'); }
  catch { toast(U.openFail); }
}
let saving = false, warnedDownload = false;
async function doSave(as) {
  if (saving) return;
  saving = true;
  const text = ed.get();
  const name = !S.handle && S.name === UNTITLED ? files.suggestName(text, U.untitled) : S.name;
  try {
    const r = await files.save({ text, name, handle: S.handle, as, download: (n, t) => download(n, t, 'text/markdown;charset=utf-8') });
    if (!r) return;
    S.name = r.name; nameEl.value = S.name;
    if (r.how === 'download') {
      S.handle = null; S.disk = null;
      toast(fill(U.downloaded, { name: S.name }) + (warnedDownload ? '' : ' ' + U.downloadNote), warnedDownload ? 1800 : 4200);
      warnedDownload = true;
    } else { S.handle = r.handle; S.disk = files.fingerprint(text); toast(fill(U.saved, { name: S.name })); }
    updateSaved(); saveDoc();
    track('md_saved', { how: r.how });
  } catch { toast(U.saveFail); }
  finally { saving = false; }
}
function newDoc() {
  const had = ed.get().trim() && ed.get() !== WELCOME;
  ed.set('', true);
  S.name = UNTITLED; S.handle = null; S.disk = null; nameEl.value = S.name;
  changed(); saveDoc();
  if (had) toast(fill(U.newDone), 3200);
  ed.focus();
  track('md_new');
}

/* "Start writing" below the fold: back to the editor, with the cursor in it. */
$$('[data-md-start]').forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault();
  scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  if (app.dataset.view === 'preview') setView('edit', true);
  ed?.focus();
  track('md_start_from_page');
}));

nameEl.addEventListener('focus', () => { const dot = nameEl.value.lastIndexOf('.'); requestAnimationFrame(() => nameEl.setSelectionRange(0, dot > 0 ? dot : nameEl.value.length)); });
nameEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ed?.focus(); } else if (e.key === 'Escape') { nameEl.value = S.name; ed?.focus(); } });
nameEl.addEventListener('change', () => {
  const n = files.ensureExt(nameEl.value, U.untitled);
  nameEl.value = n;
  if (n === S.name) return;
  S.name = n;
  if (S.handle && S.handle.name !== n) { S.handle = null; S.disk = null; toast(fill(U.renamed, { name: n }), 3200); }
  updateSaved(); saveDoc();
});

/* Drag a file anywhere on the app. Capture phase, so Monaco does not paste the file into the text. */
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
app.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); dragDepth++; $('#md-drop').hidden = false; }, true);
app.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; }, true);
app.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; if (--dragDepth <= 0) { dragDepth = 0; $('#md-drop').hidden = true; } }, true);
app.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); e.stopPropagation();
  dragDepth = 0; $('#md-drop').hidden = true;
  const file = [...e.dataTransfer.files][0];
  if (!file || !files.isText(file)) { toast(U.notText); return; }
  files.fromDrop(e.dataTransfer.items).then((r) => r && load(r, 'drop')).catch(() => toast(U.openFail));
}, true);

/* ---------- Copy, export ---------- */

function fresh() { clearTimeout(renderT); render(); }
function copyEmail() {
  if (!R) return;
  fresh();
  writeRich({ html: emailHtml(doc, { mermaidAlt: U.diagram }), text: ed.get() }).then((ok) => toast(ok ? U.copiedEmail : fill(U.copyFail), ok ? 2400 : 4000));
  track('md_copied', { kind: 'email' });
}
function copyHtml() { if (!R) return; fresh(); writeText(cleanHtml(doc)).then((ok) => toast(ok ? U.copiedHtml : fill(U.copyFail))); track('md_copied', { kind: 'html' }); }
function copyMd() { writeText(ed.get()).then((ok) => toast(ok ? U.copiedMd : fill(U.copyFail))); track('md_copied', { kind: 'markdown' }); }
async function exportHtml() {
  if (!R) return;
  fresh();
  const title = doc.querySelector('[data-h="1"], h1')?.textContent.trim() || S.name.replace(/\.[a-z]+$/i, '');
  download(S.name.replace(/\.[a-z]+$/i, '') + '.html', await htmlDocument(doc, { title, lang: U.lang }), 'text/html;charset=utf-8');
  track('md_exported', { kind: 'html' });
}
function exportPdf() { if (R) fresh(); printPdf(S.name); track('md_exported', { kind: 'pdf' }); }

doc.addEventListener('click', (e) => {
  const box = e.target.closest('input.task');
  if (box) {
    e.preventDefault();
    const n = Number(box.dataset.line), next = toggleTask(ed.lineText(n));
    if (next != null) { ed.replaceLine(n, next); track('md_task_toggled'); }
    return;
  }
  const cp = e.target.closest('.code-copy');
  if (cp) { writeText(cp.parentElement.querySelector('code')?.textContent ?? '').then((ok) => toast(ok ? U.copiedCode : fill(U.copyFail))); return; }
  const a = e.target.closest('a[href^="#"]');
  if (a) {
    e.preventDefault();
    let id = a.getAttribute('href').slice(1);
    try { id = decodeURIComponent(id); } catch { /* keep as is */ }
    const t = id && doc.querySelector('#' + CSS.escape(id));
    if (t) preview.scrollTo({ top: t.getBoundingClientRect().top - preview.getBoundingClientRect().top + preview.scrollTop - PAD, behavior: 'smooth' });
  }
});
/* Double-click a paragraph in the preview to jump to its source. */
doc.addEventListener('dblclick', (e) => {
  if (!splitOn() || e.target.closest('a, input, button, summary')) return;
  const el = e.target.closest('[data-line]');
  if (el) ed.reveal(Number(el.dataset.line));
});

/* ---------- View, split, theme, focus ---------- */

function setView(v, user) {
  if (!['edit', 'split', 'preview'].includes(v)) v = 'split';
  S.view = v; app.dataset.view = v;
  for (const b of $$('.md-view')) b.setAttribute('aria-checked', String(b.dataset.view === v || (v === 'split' && narrow.matches && b.dataset.view === 'edit')));
  invalidate();
  if (user) {
    savePrefs(); track('md_view', { view: v });
    if (v === 'preview') preview.focus({ preventScroll: true }); else ed?.focus();
    if (v === 'split' && S.sync && ed) requestAnimationFrame(syncFromEditor);
  }
}
function setSplit(p) {
  S.split = Math.round(Math.min(80, Math.max(20, p)) * 10) / 10;
  app.style.setProperty('--split', S.split + '%');
  gutter.setAttribute('aria-valuenow', String(Math.round(S.split)));
  invalidate();
}
gutter.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  gutter.setPointerCapture(e.pointerId);
  app.classList.add('is-resizing'); gutter.classList.add('is-drag');
  const r = $('#md-panes').getBoundingClientRect();
  const move = (ev) => setSplit(((ev.clientX - r.left) / r.width) * 100);
  const up = () => { gutter.removeEventListener('pointermove', move); app.classList.remove('is-resizing'); gutter.classList.remove('is-drag'); savePrefs(); };
  gutter.addEventListener('pointermove', move);
  gutter.addEventListener('pointerup', up, { once: true });
  gutter.addEventListener('pointercancel', up, { once: true });
});
gutter.addEventListener('dblclick', () => { setSplit(50); savePrefs(); });
gutter.addEventListener('keydown', (e) => {
  const d = { ArrowLeft: -5, ArrowRight: 5, Home: -100, End: 100 }[e.key];
  if (d) { e.preventDefault(); setSplit(S.split + d); savePrefs(); }
});

const dark = () => S.theme === 'dark' || (S.theme === 'auto' && mqDark.matches);
function setTheme(t, user) {
  S.theme = ['auto', 'light', 'dark'].includes(t) ? t : 'auto';
  if (S.theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = S.theme;
  monaco?.editor.setTheme(dark() ? 'md-dark' : 'md-light');
  rethemeDiagrams();
  reflect();
  if (user) { savePrefs(); track('md_theme', { theme: S.theme }); }
}
mqDark.addEventListener('change', () => { if (S.theme === 'auto') setTheme('auto'); });

function toggleFocus(on = !S.focus) {
  S.focus = on;
  if (on) app.dataset.focus = ''; else delete app.dataset.focus;
  focusKey?.set(on);
  if (on) { app.requestFullscreen?.().catch(() => {}); toast(U.focusHint, 2200); ed?.focus(); track('md_focus'); }
  else if (document.fullscreenElement === app) document.exitFullscreen().catch(() => {});
  reflect();
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && S.focus) toggleFocus(false); });

function reflect() {
  for (const b of $$('[data-cmd^="theme-"]')) b.setAttribute('aria-checked', String(b.dataset.cmd === 'theme-' + S.theme));
  $('[data-cmd="sync"][role="menuitemcheckbox"]')?.setAttribute('aria-checked', String(S.sync));
  $('[data-cmd="focus"][role="menuitemcheckbox"]')?.setAttribute('aria-checked', String(S.focus));
}

/* ---------- Commands, menus, shortcuts ---------- */

const CMD = {
  open: doOpen, save: () => doSave(false), saveAs: () => doSave(true), newDoc,
  copyEmail, copyHtml, copyMd, exportHtml, exportPdf,
  sync: () => { S.sync = !S.sync; reflect(); savePrefs(); if (S.sync && splitOn()) syncFromEditor(); },
  focus: () => toggleFocus(), keys: () => $('#md-keys').showModal(),
  'theme-auto': () => setTheme('auto', true), 'theme-light': () => setTheme('light', true), 'theme-dark': () => setTheme('dark', true),
  'view-edit': () => setView('edit', true), 'view-split': () => setView('split', true), 'view-preview': () => setView('preview', true),
  bold: () => ed?.bold?.(), italic: () => ed?.italic?.()
};
const run = (c) => { if (ed) CMD[c]?.(); };

const closers = [];
function menu(btn, panel) {
  const items = () => $$('[role^="menuitem"]', panel);
  const outside = (e) => { if (!panel.contains(e.target) && !btn.contains(e.target)) close(); };
  function close(refocus) { if (panel.hidden) return; panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', outside, true); if (refocus) btn.focus(); }
  function open(at = 0) { closers.forEach((c) => c()); panel.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.addEventListener('pointerdown', outside, true); const its = items(); its[at < 0 ? its.length - 1 : at]?.focus(); }
  btn.addEventListener('click', () => (panel.hidden ? open() : close()));
  btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); open(0); } else if (e.key === 'ArrowUp') { e.preventDefault(); open(-1); } });
  panel.addEventListener('keydown', (e) => {
    const its = items(), i = its.indexOf(document.activeElement);
    const go = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: its.length - 1 }[e.key];
    if (go != null) { e.preventDefault(); its[(go + its.length) % its.length].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'Tab') close();
  });
  panel.addEventListener('click', (e) => { const it = e.target.closest('[data-cmd]'); if (!it) return; const keep = it.getAttribute('role') !== 'menuitem'; if (!keep) close(true); run(it.dataset.cmd); });
  closers.push(() => close());
}
menu($('#md-copy-more'), $('#md-copy-menu'));
$('#md-keys').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
menu($('#md-more'), $('#md-more-menu'));
for (const b of $$('.md-bar > * > [data-cmd], .md-split-btn > [data-cmd]')) b.addEventListener('click', () => run(b.dataset.cmd));
for (const b of $$('.md-view')) b.addEventListener('click', () => setView(b.dataset.view, true));
$('.md-views').addEventListener('keydown', (e) => {
  const vs = $$('.md-view').filter((b) => b.offsetParent), i = vs.indexOf(document.activeElement), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (d && i >= 0) { e.preventDefault(); const n = vs[(i + d + vs.length) % vs.length]; n.focus(); setView(n.dataset.view, true); }
});

/* Shortcuts outside Monaco (it handles its own, and these same ones, as actions in F1). */
const KEYS = [
  { k: 's', cmd: 'save' }, { k: 's', shift: true, cmd: 'saveAs' }, { k: 'o', cmd: 'open' }, { k: 'e', shift: true, cmd: 'copyEmail' }, { k: 'f', shift: true, cmd: 'focus' },
  { code: 'Digit1', cmd: 'view-edit' }, { code: 'Digit2', cmd: 'view-split' }, { code: 'Digit3', cmd: 'view-preview' }
];
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.isComposing || !ed) return;
  const mod = MAC ? e.metaKey : e.ctrlKey;
  for (const b of KEYS) {
    const hit = b.code ? e.code === b.code && e.altKey && !mod && !e.shiftKey : mod && !e.altKey && !!b.shift === e.shiftKey && e.key.toLowerCase() === b.k;
    if (hit) { e.preventDefault(); run(b.cmd); return; }
  }
  if (e.key === 'Escape' && S.focus && !e.target.closest?.('dialog, .md-menu')) toggleFocus(false);
});

/* Platform labels: ⌘ on a Mac. Tooltips carry the shortcut. */
for (const el of $$('[data-keys]')) if (MAC) el.innerHTML = keyLabel(el.dataset.keys, true).split(' ').map((p) => (/^[/…]$/.test(p) ? p : `<kbd>${p.replace(/</g, '&lt;')}</kbd>`)).join(' ');
for (const el of $$('.md-key[data-key]')) el.textContent = comboLabel(el.dataset.key, MAC);
for (const b of $$('button[data-key]')) b.title = (b.textContent.trim() || b.getAttribute('aria-label') || '') + ' (' + comboLabel(b.dataset.key, MAC) + ')';

/* ---------- Monaco ---------- */

const FONT = 'ui-monospace, "SF Mono", SFMono-Regular, "Cascadia Mono", Menlo, Consolas, "Liberation Mono", monospace';
function themes(m) {
  m.editor.defineTheme('md-light', { base: 'vs', inherit: true, rules: [
    { token: 'keyword.md', foreground: '1d4ed8', fontStyle: 'bold' }, { token: 'strong.md', fontStyle: 'bold' }, { token: 'emphasis.md', fontStyle: 'italic' },
    { token: 'variable.md', foreground: 'b4441c' }, { token: 'variable.source.md', foreground: '4b5563' }, { token: 'string.md', foreground: '8a8f98' },
    { token: 'string.link.md', foreground: '1f4fd1' }, { token: 'comment.md', foreground: '6b7078', fontStyle: 'italic' }, { token: 'meta.separator.md', foreground: 'a0a4ab' }
  ], colors: {
    'editor.background': '#ffffff', 'editorGutter.background': '#ffffff', 'editor.lineHighlightBackground': '#f7f7f5', 'editor.lineHighlightBorder': '#00000000',
    'editorLineNumber.foreground': '#75797f', 'editorLineNumber.activeForeground': '#3b3f45', 'editor.selectionBackground': '#d6e2ff', 'editor.inactiveSelectionBackground': '#e7edfb',
    'editorCursor.foreground': '#1d4ed8', 'editorIndentGuide.background1': '#00000000', 'editorIndentGuide.activeBackground1': '#00000000', 'scrollbarSlider.background': '#11131614',
    'scrollbarSlider.hoverBackground': '#11131628', 'scrollbarSlider.activeBackground': '#1113163a', 'editorWidget.background': '#ffffff', 'editorWidget.border': '#e3e3de', 'focusBorder': '#00000000'
  } });
  m.editor.defineTheme('md-dark', { base: 'vs-dark', inherit: true, rules: [
    { token: 'keyword.md', foreground: '8fb0ff', fontStyle: 'bold' }, { token: 'strong.md', fontStyle: 'bold' }, { token: 'emphasis.md', fontStyle: 'italic' },
    { token: 'variable.md', foreground: 'e6a26e' }, { token: 'variable.source.md', foreground: 'b8bcc4' }, { token: 'string.md', foreground: '6b7078' },
    { token: 'string.link.md', foreground: '8fb0ff' }, { token: 'comment.md', foreground: '9b9a94', fontStyle: 'italic' }, { token: 'meta.separator.md', foreground: '6b7078' }
  ], colors: {
    'editor.background': '#141517', 'editorGutter.background': '#141517', 'editor.lineHighlightBackground': '#1b1d20', 'editor.lineHighlightBorder': '#00000000',
    'editorLineNumber.foreground': '#8b8f96', 'editorLineNumber.activeForeground': '#d4d3cf', 'editor.selectionBackground': '#2b4470', 'editor.inactiveSelectionBackground': '#24324a',
    'editorCursor.foreground': '#8fb0ff', 'editorIndentGuide.background1': '#00000000', 'editorIndentGuide.activeBackground1': '#00000000', 'scrollbarSlider.background': '#ffffff14',
    'scrollbarSlider.hoverBackground': '#ffffff26', 'scrollbarSlider.activeBackground': '#ffffff38', 'editorWidget.background': '#1c1e21', 'editorWidget.border': '#2a2d31', 'focusBorder': '#00000000'
  } });
}

async function startMonaco() {
  self.MonacoEnvironment = { getWorker: () => new Worker(vendor('editor.worker.js'), { type: 'module', name: 'monaco-editor' }) };
  const [m] = await Promise.all([import(vendor('monaco.js')), css(vendor('monaco.css'))]);
  monaco = m;
  themes(m);
  const host = $('#md-editor'), hadFocus = document.activeElement === ta, value = ta.value, at = ta.selectionStart, top = ta.scrollTop;
  ta.remove();
  const e = m.editor.create(host, {
    value, language: 'markdown', theme: dark() ? 'md-dark' : 'md-light', ariaLabel: U.editor,
    /* 16px on phones: iOS zooms the page into any text field set smaller. */
    fontFamily: FONT, fontSize: narrow.matches ? 16 : 15, lineHeight: narrow.matches ? 25 : 24, letterSpacing: 0, fontLigatures: false,
    wordWrap: 'on', wrappingIndent: 'same', wrappingStrategy: 'simple', minimap: { enabled: false }, lineNumbers: narrow.matches ? 'off' : 'on', lineNumbersMinChars: 3, lineDecorationsWidth: narrow.matches ? 6 : 14,
    glyphMargin: false, folding: false, renderLineHighlight: 'line', renderLineHighlightOnlyWhenFocus: true, scrollBeyondLastLine: true, padding: { top: 20, bottom: 20 },
    automaticLayout: true, smoothScrolling: true, cursorBlinking: 'smooth', cursorSmoothCaretAnimation: 'on', cursorWidth: 2,
    overviewRulerLanes: 0, overviewRulerBorder: false, hideCursorInOverviewRuler: true, scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false, alwaysConsumeMouseWheel: false },
    quickSuggestions: false, suggestOnTriggerCharacters: false, wordBasedSuggestions: 'off', parameterHints: { enabled: false }, snippetSuggestions: 'none',
    occurrencesHighlight: 'off', selectionHighlight: false, unicodeHighlight: { ambiguousCharacters: false, invisibleCharacters: false, nonBasicASCII: false },
    stickyScroll: { enabled: false }, guides: { indentation: false, bracketPairs: false }, matchBrackets: 'never', renderWhitespace: 'none', links: true,
    tabSize: 2, insertSpaces: true, detectIndentation: false, autoClosingBrackets: 'languageDefined', autoClosingQuotes: 'never', dragAndDrop: true, dropIntoEditor: { enabled: false },
    contextmenu: true, fixedOverflowWidgets: true, accessibilitySupport: 'auto'
  });
  /* Rotating a tablet or resizing a window moves between the phone and desktop layouts. */
  narrow.addEventListener('change', () => e.updateOptions({ fontSize: narrow.matches ? 16 : 15, lineHeight: narrow.matches ? 25 : 24, lineNumbers: narrow.matches ? 'off' : 'on', lineDecorationsWidth: narrow.matches ? 6 : 14 }));
  const model = e.getModel();
  model.setEOL(m.editor.EndOfLineSequence.LF);
  focusKey = e.createContextKey('mdFocus', S.focus);
  const K = m.KeyMod, C = m.KeyCode;
  const action = (id, label, keys, fn, extra = {}) => e.addAction({ id: 'md.' + id, label, keybindings: keys, run: fn, ...extra });
  action('save', U.save, [K.CtrlCmd | C.KeyS], () => run('save'));
  action('saveAs', U.saveAs.replace('…', ''), [K.CtrlCmd | K.Shift | C.KeyS], () => run('saveAs'));
  action('open', U.open, [K.CtrlCmd | C.KeyO], () => run('open'));
  action('new', U.newDoc, [], () => run('newDoc'));
  action('copyEmail', U.copyEmail, [K.CtrlCmd | K.Shift | C.KeyE], () => run('copyEmail'));
  action('copyHtml', U.copyHtml, [], () => run('copyHtml'));
  action('copyMd', U.copyMd, [], () => run('copyMd'));
  action('exportHtml', U.exportHtml, [], () => run('exportHtml'));
  action('exportPdf', U.exportPdf.replace('…', ''), [], () => run('exportPdf'));
  action('viewEdit', U.view + ': ' + U.edit, [K.Alt | C.Digit1], () => run('view-edit'));
  action('viewSplit', U.view + ': ' + U.split, [K.Alt | C.Digit2], () => run('view-split'));
  action('viewPreview', U.view + ': ' + U.preview, [K.Alt | C.Digit3], () => run('view-preview'));
  action('focus', U.focus, [K.CtrlCmd | K.Shift | C.KeyF], () => run('focus'));
  e.addCommand(C.Escape, () => toggleFocus(false), 'mdFocus && editorTextFocus && !suggestWidgetVisible && !findWidgetVisible');
  action('sync', U.sync, [], () => run('sync'));
  action('keys', U.keys, [], () => run('keys'));
  action('bold', U.bold, [K.CtrlCmd | C.KeyB], () => ed.bold(), { contextMenuGroupId: '1_modification', contextMenuOrder: 1 });
  action('italic', U.italic, [K.CtrlCmd | C.KeyI], () => ed.italic(), { contextMenuGroupId: '1_modification', contextMenuOrder: 2 });
  /* Enter continues a list (next bullet or number, a fresh task box) and ends it on an empty item. */
  e.addCommand(C.Enter, () => {
    const sels = e.getSelections();
    const type = () => e.trigger('keyboard', 'type', { text: '\n' });
    if (sels.length !== 1 || !sels[0].isEmpty()) return type();
    const p = e.getPosition(), line = model.getLineContent(p.lineNumber), next = continueList(line.slice(0, p.column - 1));
    if (next === null) return type();
    e.pushUndoStop();
    if (next === '') {
      if (line.slice(p.column - 1).trim()) return type();
      e.executeEdits('list', [{ range: new m.Range(p.lineNumber, 1, p.lineNumber, line.length + 1), text: '' }]);
    } else e.executeEdits('list', [{ range: new m.Range(p.lineNumber, p.column, p.lineNumber, p.column), text: '\n' + next, forceMoveMarkers: true }]);
    e.pushUndoStop();
  }, 'editorTextFocus && !suggestWidgetVisible && !inSnippetMode && !editorReadonly');

  const pos = model.getPositionAt(at || 0);
  e.setPosition(pos);
  ed = monacoEditor(m, e);
  wire(ed);
  if (hadFocus) e.focus();
  if (top) e.revealPositionInCenter(pos);
  lastSrc = null;
  decorate();
  updatePos();
  app.classList.add('has-monaco');
}

/* ---------- Start ---------- */

const prefs = loadPrefs();
if (prefs) { S.split = prefs.split ?? 50; S.sync = prefs.sync ?? true; S.theme = prefs.theme || 'auto'; S.view = prefs.view || 'split'; }
setSplit(S.split); setView(S.view); setTheme(S.theme);

(async () => {
  const saved = await store.get('doc');
  if (saved && typeof saved.text === 'string') { ta.value = saved.text; S.name = saved.name || UNTITLED; S.handle = saved.handle || null; S.disk = S.handle ? saved.disk || null : null; }
  else ta.value = WELCOME;
  ta.placeholder = '';
  ta.setSelectionRange(0, 0);
  nameEl.value = S.name;
  ed = textareaEditor(ta);
  wire(ed);
  updateSaved(); updateStats(); updatePos(); reflect();
  import(vendor('md.js')).then((m) => {
    R = createRenderer(m); purify = m.DOMPurify;
    purify.addHook('afterSanitizeAttributes', (n) => {
      if (n.tagName === 'A') { const h = n.getAttribute('href') || ''; if (h && !h.startsWith('#')) { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); } }
    });
    render();
  }).catch(() => {});
  startMonaco().catch(() => { /* the textarea keeps working */ });
})();
