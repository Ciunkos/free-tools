/* send-files: writing into a picked folder, against a fake disk that behaves as Chrome's File System Access does when
   it refuses a name (TypeError), blocks a file when it is closed, or runs out of space. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folderSink, fallbackName } from '../tools/send-files/save.mjs';

/** A folder on a fake disk. `rules`: refuse(name) → the name is not allowed; block(name) → its close fails; quota bytes. */
function disk(rules = {}) {
  const calls = { lookups: 0 };
  let used = 0;
  class Dir {
    constructor(name) { this.name = name; this.kids = new Map(); }
    async getDirectoryHandle(name, o = {}) { return this.get(name, o, () => new Dir(name), Dir); }
    async getFileHandle(name, o = {}) { return this.get(name, o, () => new FileH(name), FileH); }
    get(name, { create = false }, make, Kind) {
      if (rules.refuse?.(name)) throw new TypeError('Name is not allowed.');
      const kid = this.kids.get(name);
      if (!create) calls.lookups += 1;
      if (kid) { if (!(kid instanceof Kind)) throw new DOMException('type mismatch', 'TypeMismatchError'); return kid; }
      if (!create) throw new DOMException('not found', 'NotFoundError');
      const made = make();
      this.kids.set(name, made);
      return made;
    }
    async removeEntry(name) { this.kids.delete(name); }
    tree(at = '') { return [...this.kids.values()].flatMap((k) => (k instanceof Dir ? k.tree(at + k.name + '/') : [[at + k.name, k.text]])).sort((a, b) => a[0].localeCompare(b[0])); }
  }
  class FileH {
    constructor(name) { this.name = name; this.text = null; }
    async createWritable() {
      const parts = [];
      return {
        write: async (blob) => { used += blob.size; if (rules.quota !== undefined && used > rules.quota) throw new DOMException('full', 'QuotaExceededError'); parts.push(Buffer.from(await blob.arrayBuffer())); },
        close: async () => { if (rules.block?.(this.name)) throw new DOMException('Blocked by the browser.', 'AbortError'); this.text = Buffer.concat(parts).toString(); },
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

test('a full disk stops the transfer, with its reason', async () => {
  const { root } = disk({ quota: 3 });
  await assert.rejects(save(folderSink(root), [['w/a.txt', 'AB'], ['w/b.txt', 'CD']]), { name: 'QuotaExceededError' });
});

test('twenty files in a row that cannot be written stop it: the folder is the trouble, not the files', async () => {
  const { root } = disk({ block: () => true });
  const files = Array.from({ length: 30 }, (_, i) => [`w/f${i}.txt`, 'x']);
  await assert.rejects(save(folderSink(root), files), { name: 'AbortError' });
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
