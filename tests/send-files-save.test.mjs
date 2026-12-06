/* send-files: writing into a picked folder, against a fake disk that behaves as Chrome's File System Access does when
   it refuses a name (TypeError), blocks a file when it is closed, or runs out of space. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folderSink, fallbackName, earlierCopy, fileSink } from '../tools/send-files/save.mjs';

/** A folder on a fake disk. `rules`: refuse(name) → the name is not allowed; block(name) → its close fails (true: an
    AbortError, or the error's name); deny(name) → opening it for writing is a SecurityError; quota bytes. */
function disk(rules = {}) {
  const calls = { lookups: 0 };
  let used = 0;
  class Dir {
    constructor(name) { this.name = name; this.kids = new Map(); }
    async getDirectoryHandle(name, o = {}) { return this.get(name, o, () => new Dir(name), Dir); }
    async getFileHandle(name, o = {}) { return this.get(name, o, () => new FileH(name), FileH); }
    get(name, { create = false }, make, Kind) {
      if (rules.refuse?.(name)) throw new TypeError('Name is not allowed.');
      const kid = this.kids.get(name) ?? (rules.caseless ? [...this.kids].find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] : undefined);
      if (!create) calls.lookups += 1;
      if (kid) { if (!(kid instanceof Kind)) throw new DOMException('type mismatch', 'TypeMismatchError'); return kid; }
      if (!create) throw new DOMException('not found', 'NotFoundError');
      const made = make();
      this.kids.set(name, made);
      return made;
    }
    get kind() { return 'directory'; }
    async *entries() { for (const [name, kid] of this.kids) yield [name, kid]; }
    async removeEntry(name) { this.kids.delete(name); }
    tree(at = '') { return [...this.kids.values()].flatMap((k) => (k instanceof Dir ? k.tree(at + k.name + '/') : [[at + k.name, k.text]])).sort((a, b) => a[0].localeCompare(b[0])); }
  }
  class FileH {
    constructor(name) { this.name = name; this.text = null; }
    get kind() { return 'file'; }
    async getFile() { return { size: Buffer.byteLength(this.text ?? ''), lastModified: this.at || 0 }; }
    async createWritable() {
      if (rules.deny?.(this.name)) throw new DOMException('An operation that depends on state cached in an interface object was made but the state had changed since it was read from disk.', 'SecurityError');
      const parts = [];
      return {
        write: async (blob) => { used += blob.size; if (rules.quota !== undefined && used > rules.quota) throw new DOMException('full', 'QuotaExceededError'); parts.push(Buffer.from(await blob.arrayBuffer())); },
        close: async () => { const b = rules.block?.(this.name); if (b) throw new DOMException('Blocked by the browser.', b === true ? 'AbortError' : b); this.text = Buffer.concat(parts).toString(); this.at = Date.now(); },
        abort: async () => {}
      };
    }
  }
  const root = new Dir('Downloads');
  return { root, calls };
}

async function save(sink, files) {
  for (const [path, text] of files) {
    const w = await sink.open({ path, size: text.length });
    if (text) await w.write(new TextEncoder().encode(text));
    await w.close();
  }
  return sink.finish();
}

test('a file the disk refuses is saved under another name, a blocked one is left out, and the rest arrives', async () => {
  const { root } = disk({ refuse: (n) => /\.lnk$|‍/.test(n), block: (n) => n === 'tool.exe' });
  const r = await save(folderSink(root), [['w/a.txt', 'A'], ['w/sub/link.lnk', 'L'], ['w/sub/zw‍j.md', 'Z'], ['w/tool.exe', 'X'], ['w/z.txt', 'Z!']]);
  assert.deepEqual(root.tree(), [['w/a.txt', 'A'], ['w/sub/link.lnk_', 'L'], ['w/sub/zw_j.md', 'Z'], ['w/z.txt', 'Z!']]);
  assert.equal(r.name, 'w');
  assert.deepEqual(r.problems.map((p) => [p.path, p.error, p.as]).sort(), [['w/sub/link.lnk', 'renamed', 'link.lnk_'], ['w/sub/zw‍j.md', 'renamed', 'zw_j.md'], ['w/tool.exe', 'AbortError', null]]);
});

test('a refused folder name falls back too, and the files in it still arrive', async () => {
  const { root } = disk({ refuse: (n) => n.endsWith('.url') });
  const r = await save(folderSink(root), [['w/site.url/index.html', '<p>'], ['w/site.url/b.css', 'b{}']]);
  assert.deepEqual(root.tree(), [['w/site.url_/b.css', 'b{}'], ['w/site.url_/index.html', '<p>']]);
  assert.equal(r.problems.length, 0, 'a folder renamed is seen in the tree; its files are not listed one by one');
});

test('a full disk stops the transfer, with its reason; what was saved whole is counted, the file that failed is not', async () => {
  const { root } = disk({ quota: 3 });
  const sink = folderSink(root);
  await assert.rejects(save(sink, [['w/a.txt', 'AB'], ['w/b.txt', 'CD']]), { name: 'QuotaExceededError' });
  assert.deepEqual(sink.saved, { files: 1, bytes: 2 });
});

test('twenty files in a row that cannot be written stop it: the folder is the trouble, not the files', async () => {
  const { root } = disk({ block: () => 'InvalidStateError' });
  const files = Array.from({ length: 30 }, (_, i) => [`w/f${i}.txt`, 'x']);
  await assert.rejects(save(folderSink(root), files), { name: 'InvalidStateError' });
});

test('a folder of files the browser refuses one by one (.git/hooks, a bin folder) is listed, and the rest arrives', async () => {
  const { root } = disk({ block: (n) => (n.endsWith('.sample') ? 'SecurityError' : n.endsWith('.exe') ? 'AbortError' : false) });
  const hooks = Array.from({ length: 30 }, (_, i) => [`w/.git/hooks/h${i}.sample`, '#!/bin/sh']);
  const bins = Array.from({ length: 30 }, (_, i) => [`w/bin/t${i}.exe`, 'MZ']);
  const r = await save(folderSink(root), [...hooks, ...bins, ['w/readme.md', 'hi']]);
  assert.deepEqual(root.tree(), [['w/readme.md', 'hi']]);
  assert.equal(r.problems.length, 60);
});

test('a file refused when opened for writing is tried once more under a plainer name', async () => {
  const { root } = disk({ deny: (n) => n === 'update.sample' });
  const r = await save(folderSink(root), [['w/hooks/update.sample', '#!'], ['w/hooks/ok.txt', 'ok']]);
  assert.deepEqual(root.tree(), [['w/hooks/_update.sample', '#!'], ['w/hooks/ok.txt', 'ok']]);
  assert.deepEqual(r.problems.map((p) => [p.path, p.as]), [['w/hooks/update.sample', '_update.sample']]);
});

/** A copy that stopped after `n` files: what the folder holds. */
async function stoppedAfter(root, files, n) {
  const sink = folderSink(root);
  for (const [path, text] of files.slice(0, n)) { const w = await sink.open({ path, size: text.length }); await w.write(new TextEncoder().encode(text)); await w.close(); }
  await sink.finish();
}
const entriesOf = (files) => files.map(([path, text], id) => ({ id, path, size: Buffer.byteLength(text) }));

test('a stopped copy is continued in the same folder: what is there whole is not sent again', async () => {
  const { root } = disk();
  const files = [['w/a.txt', 'A'], ['w/sub/b.txt', 'BB'], ['w/sub/deep/c.txt', 'CCC'], ['w/d.txt', 'DDDD']];
  await stoppedAfter(root, files, 2);
  // Left by a copy killed while writing c.txt: an empty file of a name it was making.
  (await (await (await root.getDirectoryHandle('w')).getDirectoryHandle('sub')).getDirectoryHandle('deep', { create: true })).getFileHandle('c.txt', { create: true });
  const found = await earlierCopy(root, entriesOf(files));
  assert.deepEqual([...found.have], [0, 1]);
  assert.equal(found.bytes, 3);
  const r = await save(folderSink(root, found), files.filter((_, i) => !found.have.has(i)));
  assert.deepEqual(root.tree(), [['w/a.txt', 'A'], ['w/d.txt', 'DDDD'], ['w/sub/b.txt', 'BB'], ['w/sub/deep/c.txt', 'CCC']]);
  assert.equal(r.name, 'w');
  assert.deepEqual(r.problems, []);
});

test('a file of another size there is kept, and the one sent goes next to it', async () => {
  const { root } = disk();
  await stoppedAfter(root, [['w/a.txt', 'old text']], 1);
  const files = [['w/a.txt', 'new'], ['w/b.txt', 'B']];
  const found = await earlierCopy(root, entriesOf(files));
  assert.equal(found.have.size, 0);
  // Nothing of it there: a new copy, as before.
  await save(folderSink(root, found), files);
  assert.deepEqual(root.tree(), [['w (2)/a.txt', 'new'], ['w (2)/b.txt', 'B'], ['w/a.txt', 'old text']]);
});

test('a size that differs inside a continued copy does not overwrite: "name (2)"', async () => {
  const { root } = disk();
  await stoppedAfter(root, [['w/a.txt', 'A'], ['w/b.txt', 'mine']], 2);
  const files = [['w/a.txt', 'A'], ['w/b.txt', 'theirs!']];
  const found = await earlierCopy(root, entriesOf(files));
  await save(folderSink(root, found), files.filter((_, i) => !found.have.has(i)));
  assert.deepEqual(root.tree(), [['w/a.txt', 'A'], ['w/b (2).txt', 'theirs!'], ['w/b.txt', 'mine']]);
});

test('the picked folder may be the stopped copy itself', async () => {
  const { root } = disk();
  await stoppedAfter(root, [['w/a.txt', 'A'], ['w/s/b.txt', 'B']], 2);
  const w = await root.getDirectoryHandle('w');
  const files = [['w/a.txt', 'A'], ['w/s/b.txt', 'B'], ['w/s/c.txt', 'C']];
  const found = await earlierCopy(w, entriesOf(files));
  assert.equal(found.inside, 'w');
  assert.deepEqual([...found.have], [0, 1]);
  const r = await save(folderSink(w, found), files.slice(2));
  assert.deepEqual(root.tree(), [['w/a.txt', 'A'], ['w/s/b.txt', 'B'], ['w/s/c.txt', 'C']]);
  assert.equal(r.name, 'w');
});

test('a file changed since the stopped copy is sent again, even at the same size', async () => {
  const { root } = disk();
  const files = [['w/a.txt', 'v1'], ['w/b.txt', 'B']];
  await stoppedAfter(root, files, 2);
  const later = Date.now() + 60_000;
  const found = await earlierCopy(root, [{ id: 0, path: 'w/a.txt', size: 2, mtime: later }, { id: 1, path: 'w/b.txt', size: 1, mtime: Date.now() - 60_000 }]);
  assert.deepEqual([...found.have], [1]);
});

test('names that are one on the disk (A.txt, a.txt) never share a file in a continued copy', async () => {
  const { root } = disk({ caseless: true });
  await stoppedAfter(root, [['w/x.txt', 'X']], 1);
  const files = [['w/x.txt', 'X'], ['w/A.txt', 'upper'], ['w/a.txt', 'lower']];
  const found = await earlierCopy(root, entriesOf(files));
  // Two files open at once, the first still empty while the second is named: the order the sink sees them.
  const sink = folderSink(root, found);
  const one = await sink.open({ path: 'w/A.txt', size: 5 });
  const two = await sink.open({ path: 'w/a.txt', size: 5 });
  await one.write(new TextEncoder().encode('upper')); await two.write(new TextEncoder().encode('lower'));
  await one.close(); await two.close();
  await sink.finish();
  assert.deepEqual(root.tree(), [['w/a (2).txt', 'lower'], ['w/A.txt', 'upper'], ['w/x.txt', 'X']]);
});

test('the picked folder counts as the copy itself only when all that is sent is in that one folder', async () => {
  const { root } = disk();
  await stoppedAfter(root, [['w/a.txt', 'A']], 1);
  const w = await root.getDirectoryHandle('w');
  const found = await earlierCopy(w, entriesOf([['w/a.txt', 'A'], ['loose.txt', 'L']]));
  assert.equal(found.inside, null);
});

test('the temporary file a closed tab left (name.crswap) is listed to remove, unless it is one of the files sent', async () => {
  const { root } = disk();
  await stoppedAfter(root, [['w/a.txt', 'A'], ['w/keep.crswap', 'mine']], 2);
  const w = await root.getDirectoryHandle('w');
  await (await w.getFileHandle('b.txt.crswap', { create: true })).createWritable().then((x) => x.close());
  await (await w.getFileHandle('other.crswap', { create: true })).createWritable().then((x) => x.close());
  const found = await earlierCopy(root, entriesOf([['w/a.txt', 'A'], ['w/b.txt', 'B'], ['w/keep.crswap', 'mine'], ['w/keep', 'K']]));
  assert.deepEqual(found.stale.map((x) => x.name), ['b.txt.crswap']);
  await found.clean();
  assert.deepEqual(root.tree().map((x) => x[0]), ['w/a.txt', 'w/keep.crswap', 'w/other.crswap']);
});

test('loose files continue too', async () => {
  const { root } = disk();
  await stoppedAfter(root, [['1.jpg', 'one']], 1);
  const files = [['1.jpg', 'one'], ['2.jpg', 'two']];
  const found = await earlierCopy(root, entriesOf(files));
  assert.deepEqual([...found.have], [0]);
  await save(folderSink(root, found), files.slice(1));
  assert.deepEqual(root.tree(), [['1.jpg', 'one'], ['2.jpg', 'two']]);
});

test('the same folder sent twice goes to "name (2)"; inside a folder it made, the disk is not asked about every name', async () => {
  const { root, calls } = disk();
  await save(folderSink(root), [['w/a.txt', '1']]);
  const before = calls.lookups;
  const files = Array.from({ length: 200 }, (_, i) => [`w/d${i % 5}/f${i}.txt`, String(i)]);
  const r = await save(folderSink(root), files);
  assert.equal(r.name, 'w (2)');
  assert.equal(root.tree().filter(([p]) => p.startsWith('w (2)/')).length, 200);
  assert.ok(calls.lookups - before <= 4, `${calls.lookups - before} lookups for 200 files`);
});

test('fallback names keep dotfiles and never come back unchanged', () => {
  assert.equal(fallbackName('.env.url'), '.env.url_');
  assert.equal(fallbackName('ok.txt'), '_ok.txt');
  assert.equal(fallbackName('a​b.txt '), 'a_b.txt');
  assert.equal(fallbackName('   '), 'file');
});

test('one file to a file picked: written as it arrives, and a cancel leaves nothing half done', async () => {
  const { root } = disk();
  const handle = await root.getFileHandle('movie.mov', { create: true });
  const sink = await fileSink(handle);
  const w = await sink.open({ path: 'movie.mov', size: 6 });
  await w.write(new TextEncoder().encode('abc')); await w.write(new TextEncoder().encode('def'));
  await w.close();
  assert.deepEqual(await sink.finish(), { kind: 'file', name: 'movie.mov' });
  assert.deepEqual(root.tree(), [['movie.mov', 'abcdef']]);
  let aborted = false;
  const other = await fileSink({ name: 'x', createWritable: async () => ({ write: async () => {}, close: async () => {}, abort: async () => { aborted = true; } }) });
  await other.abort();
  assert.equal(aborted, true);
});
