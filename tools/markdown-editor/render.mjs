/* render.mjs: Markdown to HTML for the preview. markdown-it (CommonMark, GFM tables, strikethrough, autolinks) with
   footnotes, task lists, math and Mermaid placeholders, and a data-line on every block for scroll sync.
   The libraries come in as arguments (browser: vendor/md.js, tests: node_modules), so this file has no imports.
   The HTML is not sanitised here: the page runs it through DOMPurify before it touches the DOM. */

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* Every block token with a source position gets data-line (0-based first line) so preview and editor can follow each other. */
function lines(md) {
  md.core.ruler.after('block', 'data_line', (state) => {
    for (const t of state.tokens) if (t.map && t.block && (t.nesting === 1 || t.nesting === 0) && t.type !== 'inline' && t.type !== 'html_block') t.attrSet('data-line', String(t.map[0]));
  });
}

/* GFM task lists: "- [ ] todo" and "- [x] done". The checkbox carries the source line, so a click in the preview ticks the box in the text. */
function tasks(md) {
  md.core.ruler.after('inline', 'task_lists', (state) => {
    const tk = state.tokens;
    for (let i = 2; i < tk.length; i++) {
      const inl = tk[i], para = tk[i - 1], li = tk[i - 2];
      if (inl.type !== 'inline' || para.type !== 'paragraph_open' || li.type !== 'list_item_open') continue;
      const m = /^\[([ xX])\][ \t]/.exec(inl.content) || (/^\[([ xX])\]$/.exec(inl.content));
      if (!m || !inl.children?.length || inl.children[0].type !== 'text') continue;
      const first = inl.children[0];
      first.content = first.content.slice(m[0].length);
      const box = new state.Token('html_inline', '', 0);
      const line = li.map ? li.map[0] : '';
      box.content = `<input type="checkbox" class="task" data-line="${line}"${m[1] === ' ' ? '' : ' checked'} aria-label="${m[1] === ' ' ? 'To do' : 'Done'}">`;
      inl.children.unshift(box);
      li.attrJoin('class', 'task-item');
      for (let j = i - 3; j >= 0; j--) if ((tk[j].type === 'bullet_list_open' || tk[j].type === 'ordered_list_open') && tk[j].level === li.level - 1) { if (!/\btask-list\b/.test(tk[j].attrGet('class') || '')) tk[j].attrJoin('class', 'task-list'); break; }
    }
  });
}

/* Math: $inline$ and $$display$$ (pandoc rules: no space just inside the dollars, no digit right after the closing one,
   so "$5 and $10" stays text). Rendered as placeholders that keep the TeX; KaTeX loads only when one exists. */
function math(md) {
  md.inline.ruler.after('escape', 'math_inline', (state, silent) => {
    const s = state.src, p = state.pos;
    if (s[p] !== '$' || s[p + 1] === '$') return false;
    if (/\s/.test(s[p + 1] || ' ')) return false;
    let e = p + 1;
    while ((e = s.indexOf('$', e)) !== -1) {
      if (s[e - 1] === '\\') { e++; continue; }
      if (/\s/.test(s[e - 1]) || /\d/.test(s[e + 1] || '')) { e++; continue; }
      break;
    }
    if (e === -1 || e === p + 1) return false;
    if (!silent) { const t = state.push('math_inline', 'span', 0); t.content = s.slice(p + 1, e); t.markup = '$'; }
    state.pos = e + 1;
    return true;
  });
  md.block.ruler.after('blockquote', 'math_block', (state, start, end, silent) => {
    let pos = state.bMarks[start] + state.tShift[start], max = state.eMarks[start];
    if (state.sCount[start] - state.blkIndent >= 4 || state.src.slice(pos, pos + 2) !== '$$') return false;
    const firstRest = state.src.slice(pos + 2, max);
    if (silent) return true;
    let content, line = start, closed = false;
    if (firstRest.trim().endsWith('$$')) { content = firstRest.trim().slice(0, -2); closed = true; }
    else {
      const parts = [firstRest];
      while (++line < end) {
        pos = state.bMarks[line] + state.tShift[line]; max = state.eMarks[line];
        const l = state.src.slice(pos, max);
        if (l.trimEnd().endsWith('$$')) { parts.push(l.trimEnd().slice(0, -2)); closed = true; break; }
        parts.push(state.src.slice(state.bMarks[line], max));
      }
      content = parts.join('\n');
    }
    state.line = (closed ? line : line - 1) + 1;
    const t = state.push('math_block', 'div', 0);
    t.block = true; t.content = content.trim(); t.map = [start, state.line]; t.markup = '$$';
    return true;
  }, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  md.renderer.rules.math_inline = (tk, i) => `<span class="math">${esc(tk[i].content)}</span>`;
  md.renderer.rules.math_block = (tk, i) => `<div class="math math-display" data-line="${tk[i].map[0]}">${esc(tk[i].content)}</div>\n`;
}

/* Fences: ```mermaid becomes a diagram placeholder; other code keeps its language for highlighting (Monaco colorize). */
function fences(md) {
  md.renderer.rules.fence = (tk, i) => {
    const t = tk[i], lang = (t.info || '').trim().split(/\s+/)[0].toLowerCase(), line = t.map ? ` data-line="${t.map[0]}"` : '';
    if (lang === 'mermaid') return `<div class="mermaid"${line}>${esc(t.content)}</div>\n`;
    return `<pre${line}><code${lang ? ` class="language-${esc(lang)}" data-lang="${esc(lang)}"` : ''}>${esc(t.content)}</code></pre>\n`;
  };
}

/** A markdown-it instance with everything the preview needs. */
export function createRenderer({ MarkdownIt, footnote }) {
  const md = new MarkdownIt({ html: true, linkify: true, typographer: false, breaks: false });
  /* linkify-it 6 (markdown-it 15) no longer links bare www.example.com by default; GitHub does, so this does too. */
  md.linkify.set({ fuzzyLink: true });
  md.use(footnote);
  lines(md); tasks(md); math(md); fences(md);
  return md;
}

/** What a rendered document needs loaded: KaTeX for math, Mermaid for diagrams, the highlighter for code. */
export const needs = (html) => ({ math: html.includes('class="math'), mermaid: html.includes('class="mermaid"'), code: html.includes('<code class="language-') });

/** The text of line `n` (0-based) with its task box flipped, or null when that line is not a task item. */
export function toggleTask(line) {
  const m = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\].*)$/.exec(line);
  return m ? m[1] + (m[2] === ' ' ? 'x' : ' ') + m[3] : null;
}

/** Enter in a list: the next line's prefix ("- ", "2. ", "- [ ] "), '' to end the list on an empty item, or null (not a list). */
export function continueList(before) {
  const m = /^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?(.*)$/.exec(before);
  if (!m) return null;
  const [, ind, marker, num, delim, gap, task, rest] = m;
  if (!rest.trim()) return '';
  const next = num ? String(Number(num) + 1) + delim : marker;
  return ind + next + gap + (task ? '[ ] ' : '');
}
