import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../tools/converter/page.mjs';
import { PAIRS } from '../tools/converter/pairs.mjs';
import { pairPath } from '../src/meta.mjs';

for (const lang of ['en', 'pl']) {
  test(lang + ' directory explains missing audio and offers only supported routes', () => {
    const make = pair => render({ lang, pair, wersja: 'test', updated: '2026-12-28' });
    const html = make();
    assert.match(html, /href="#formats"/);
    const guide = html.split('id="formats"')[1].split('</section>')[0];
    for (const format of ['heic', 'gif', 'mov']) {
      const row = guide.split('id="from-' + format + '"')[1].split('</details>')[0];
      const links = [...row.matchAll(/href="(\/[^"]+)"/g)].map(m => m[1]);
      assert.deepEqual(links, PAIRS.filter(p => p.from === format).map(p => '/' + pairPath(p, lang)));
      if (format !== 'mov') assert.ok(!links.some(l => l.endsWith('mp3')));
    }
    const question = lang === 'pl' ? 'Czy można zamienić HEIC na MP3?' : 'Can I convert HEIC to MP3?';
    assert.ok(html.split(question).length >= 3, 'answer is in both the FAQ and schema');
    for (const p of PAIRS) {
      const target = make(p.id);
      assert.ok(!target.includes('#formats') && !target.includes(question));
    }
  });
}
