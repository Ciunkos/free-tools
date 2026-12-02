/* Markdown editor: the preview renderer (GFM, task lists, math, Mermaid, data-line), list continuation, task toggling,
   file names, and the Excalidraw-style save logic (same file, picker, download, cancel, lost permission). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import { createRenderer, needs, toggleTask, continueList } from '../tools/markdown-editor/render.mjs';
import { save, open, ensureExt, suggestName, fingerprint, isText } from '../tools/markdown-editor/fs.mjs';

const md = createRenderer({ MarkdownIt, footnote });
const r = (s) => md.render(s);

test('GFM basics: tables, strikethrough, autolinks, footnotes', () => {
  assert.match(r('| a | b |\n|---|--:|\n| 1 | 2 |'), /<table[^>]*>[\s\S]*<th[^>]*>a<\/th>[\s\S]*<td style="text-align:right">2<\/td>/);
  assert.match(r('~~gone~~'), /<s>gone<\/s>/);
  assert.match(r('see https://example.com now'), /<a href="https:\/\/example.com">https:\/\/example.com<\/a>/);
  assert.match(r('or www.example.com too'), /<a href="http:\/\/www.example.com">www.example.com<\/a>/);
  const f = r('Text[^1]\n\n[^1]: The note.');
  assert.match(f, /class="footnote-ref"/);
  assert.match(f, /The note\./);
});

test('every block carries its first source line (0-based) for scroll sync', () => {
  const h = r('# Title\n\nPara one\nstill one\n\n- a\n- b\n\n```js\nx\n```\n\n> quote');
  assert.match(h, /<h1 data-line="0">Title<\/h1>/);
  assert.match(h, /<p data-line="2">Para one/);
  assert.match(h, /<ul data-line="5">/);
  assert.match(h, /<li data-line="6">/);
  assert.match(h, /<pre data-line="8"><code class="language-js" data-lang="js">x\n<\/code><\/pre>/);
  assert.match(h, /<blockquote data-line="12">/);
});

test('task lists: boxes with their line, checked state, classes; normal brackets untouched', () => {
  const h = r('- [ ] todo\n- [x] done\n- [link](x)');
  assert.match(h, /<ul data-line="0" class="task-list">/);
  assert.match(h, /<li data-line="0" class="task-item"><input type="checkbox" class="task" data-line="0" aria-label="To do">todo<\/li>/);
  assert.match(h, /<input type="checkbox" class="task" data-line="1" checked aria-label="Done">done/);
  assert.match(h, /<li data-line="2"><a href="x">link<\/a><\/li>/);
  assert.match(r('1. [X] ordered'), /<ol data-line="0" class="task-list">[\s\S]*checked/);
  assert.doesNotMatch(r('[ ] not in a list'), /checkbox/);
});

test('math: $inline$ and $$display$$ become placeholders with the TeX escaped; prices stay text', () => {
  assert.match(r('Energy $E=mc^2$ here'), /<span class="math">E=mc\^2<\/span>/);
  assert.match(r('$a<b$'), /<span class="math">a&lt;b<\/span>/);
  assert.match(r('$$\n\\sum_{i=1}^n i\n$$'), /<div class="math math-display" data-line="0">\\sum_\{i=1\}\^n i<\/div>/);
  assert.match(r('$$x^2$$'), /<div class="math math-display" data-line="0">x\^2<\/div>/);
  assert.doesNotMatch(r('It costs $5 and $10.'), /class="math/);
  assert.doesNotMatch(r('a $ b $ c'), /class="math/);
  assert.doesNotMatch(r('`$x$` in code'), /class="math/);
  assert.doesNotMatch(r('\\$x$ escaped'), /class="math/);
});

test('mermaid fences become diagram placeholders, other fences keep their language', () => {
  const h = r('```mermaid\ngraph TD; A-->B\n```');
  assert.match(h, /<div class="mermaid" data-line="0">graph TD; A--&gt;B\n<\/div>/);
  assert.match(r('```\nplain\n```'), /<pre data-line="0"><code>plain/);
  assert.match(r('```"><img src=x onerror=alert(1)>\nx\n```'), /class="language-&quot;&gt;&lt;img"/);
});

test('needs() says which lazy libraries a document needs', () => {
  assert.deepEqual(needs(r('# Plain')), { math: false, mermaid: false, code: false });
  assert.deepEqual(needs(r('$x$\n\n```mermaid\na\n```\n\n```py\nx\n```')), { math: true, mermaid: true, code: true });
});

test('raw HTML passes through the renderer (DOMPurify sanitises it in the page)', () => {
  assert.match(r('<details><summary>More</summary>\n\nHidden\n\n</details>'), /<details><summary>More<\/summary>/);
});

test('toggleTask flips a task box and leaves other lines alone', () => {
  assert.equal(toggleTask('- [ ] buy milk'), '- [x] buy milk');
  assert.equal(toggleTask('  * [x] done'), '  * [ ] done');
  assert.equal(toggleTask('3. [X] ok'), '3. [ ] ok');
  assert.equal(toggleTask('- plain'), null);
  assert.equal(toggleTask('[ ] no marker'), null);
});

test('continueList: next bullet, next number, new unchecked task, end the list on an empty item, null otherwise', () => {
  assert.equal(continueList('- item'), '- ');
  assert.equal(continueList('  * nested'), '  * ');
  assert.equal(continueList('9. nine'), '10. ');
  assert.equal(continueList('1) one'), '2) ');
  assert.equal(continueList('- [x] done'), '- [ ] ');
  assert.equal(continueList('- '), '');
  assert.equal(continueList('- [ ] '), '');
  assert.equal(continueList('plain text'), null);
  assert.equal(continueList('-not a list'), null);
});

test('file names: extension added once, unsafe characters stripped, empty becomes Untitled.md', () => {
  assert.equal(ensureExt('notes'), 'notes.md');
  assert.equal(ensureExt('notes.md'), 'notes.md');
  assert.equal(ensureExt('README.markdown'), 'README.markdown');
  assert.equal(ensureExt('todo.txt'), 'todo.txt');
  assert.equal(ensureExt('a/b:c*?.md'), 'abc.md');
  assert.equal(ensureExt('  '), 'Untitled.md');
  assert.equal(ensureExt('', 'Bez tytułu'), 'Bez tytułu.md');
  assert.equal(ensureExt('..hidden'), 'hidden.md');
});

test('suggestName uses the first heading, then the first line, without markdown or links', () => {
  assert.equal(suggestName('intro\n\n# Weekly **notes**\n'), 'Weekly notes.md');
  assert.equal(suggestName('Email to the team about Q3\nmore'), 'Email to the team about Q3.md');
  assert.equal(suggestName('## Spotkanie: plan / budżet ##'), 'Spotkanie plan  budżet.md'.replace('  ', ' '));
  assert.equal(suggestName(''), 'Untitled.md');
  assert.equal(suggestName('', 'Bez tytułu'), 'Bez tytułu.md');
  assert.equal(suggestName('x'.repeat(200)).length, 63);
});

test('fingerprint changes with any edit and is stable for the same text', () => {
  assert.equal(fingerprint('abc'), fingerprint('abc'));
  assert.notEqual(fingerprint('abc'), fingerprint('abd'));
  assert.notEqual(fingerprint(''), fingerprint(' '));
});

test('isText accepts markdown and text files by extension or type', () => {
  assert.equal(isText({ name: 'a.md', type: '' }), true);
  assert.equal(isText({ name: 'A.MARKDOWN', type: '' }), true);
  assert.equal(isText({ name: 'x', type: 'text/plain' }), true);
  assert.equal(isText({ name: 'photo.jpg', type: 'image/jpeg' }), false);
});

/* A fake file system: handles record what was written, pickers can be cancelled or refused. */
function fakeHandle(name, { permission = 'granted', fail = null } = {}) {
  const h = { name, kind: 'file', written: [], permission,
    queryPermission: async () => h.permission, requestPermission: async () => h.permission,
    createWritable: async () => { if (fail) throw Object.assign(new Error(fail), { name: fail }); let buf = ''; return { write: async (b) => { buf += await b.text(); }, close: async () => { h.written.push(buf); } }; },
    getFile: async () => ({ name, text: async () => '# from disk' }) };
  return h;
}
const fakeWin = ({ saveAs = 'picked.md', cancel = false } = {}) => {
  const w = { calls: [] };
  w.showSaveFilePicker = async (o) => { w.calls.push(['save', o.suggestedName]); if (cancel) throw Object.assign(new Error(), { name: 'AbortError' }); return (w.last = fakeHandle(saveAs)); };
  w.showOpenFilePicker = async () => { w.calls.push(['open']); if (cancel) throw Object.assign(new Error(), { name: 'AbortError' }); return [fakeHandle('opened.md')]; };
  return w;
};

test('save: with a handle, Save writes to the same file without a picker', async () => {
  const w = fakeWin(), h = fakeHandle('notes.md');
  const res = await save({ text: 'v2', name: 'notes.md', handle: h }, w);
  assert.equal(res.how, 'same');
  assert.equal(res.handle, h);
  assert.deepEqual(h.written, ['v2']);
  assert.deepEqual(w.calls, []);
});

test('save: no handle opens the picker with a suggested name and returns the new handle', async () => {
  const w = fakeWin({ saveAs: 'chosen.md' });
  const res = await save({ text: 'hello', name: 'draft' }, w);
  assert.deepEqual(w.calls, [['save', 'draft.md']]);
  assert.equal(res.how, 'picker');
  assert.equal(res.name, 'chosen.md');
  assert.deepEqual(w.last.written, ['hello']);
});

test('save: Save as always asks, even with a handle', async () => {
  const w = fakeWin(), h = fakeHandle('notes.md');
  const res = await save({ text: 'x', name: 'notes.md', handle: h, as: true }, w);
  assert.equal(res.how, 'picker');
  assert.deepEqual(h.written, []);
});

test('save: a refused permission or a vanished file falls back to the picker', async () => {
  for (const h of [fakeHandle('a.md', { permission: 'denied' }), fakeHandle('a.md', { fail: 'NotFoundError' })]) {
    const w = fakeWin();
    const res = await save({ text: 'x', name: 'a.md', handle: h }, w);
    assert.equal(res.how, 'picker');
    assert.deepEqual(w.calls, [['save', 'a.md']]);
  }
});

test('save: cancelling the picker returns null and writes nothing', async () => {
  const w = fakeWin({ cancel: true });
  assert.equal(await save({ text: 'x', name: 'a' }, w), null);
});

test('save: without the API it downloads the file', async () => {
  const got = [];
  const res = await save({ text: 'body', name: 'mail', download: (n, t) => got.push([n, t]) }, {});
  assert.equal(res.how, 'download');
  assert.deepEqual(got, [['mail.md', 'body']]);
});

test('open: picker gives text, name and handle; cancel gives null; fallback uses the file input', async () => {
  const got = await open({}, fakeWin());
  assert.equal(got.text, '# from disk');
  assert.equal(got.name, 'opened.md');
  assert.ok(got.handle);
  assert.equal(await open({}, fakeWin({ cancel: true })), null);
  const fb = await open({ pick: async () => ({ name: 'in.md', text: async () => 'typed' }) }, {});
  assert.deepEqual(fb, { text: 'typed', name: 'in.md', handle: null });
  assert.equal(await open({ pick: async () => null }, {}), null);
});
