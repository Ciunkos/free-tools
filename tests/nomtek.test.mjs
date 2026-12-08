/* Since December 2026 the author works at Nomtek: the author card on every page says so and offers Nomtek's team
   (a regular followed link, the web development page for developer tools, the services page otherwise). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorCard, ui, NOMTEK_LINE } from '../src/shell.mjs';
import { LIVE } from '../src/meta.mjs';

const links = (html) => html.match(/<a [^>]*nomtek\.com[^>]*>/g) || [];

test('author card: one followed Nomtek link on every page, in both languages', () => {
  for (const id of [...LIVE, 'hub']) for (const lang of ['en', 'pl']) {
    const html = authorCard(lang, id), a = links(html);
    assert.equal(a.length, 1, id + ' ' + lang);
    assert.match(a[0], /rel="noopener"/);
    assert.doesNotMatch(a[0], /nofollow|noreferrer/);
    assert.match(a[0], /utm_source=ciunkos\.com&amp;utm_medium=referral&amp;utm_campaign=fde&amp;utm_content=free-tools-/);
    assert.match(a[0], /data-track="nomtek_clicked"/);
    assert.ok(html.includes(ui(lang).nomtek));
    assert.match(html, /cal\.com/, 'the call stays as a second option');
  }
});

test('developer tools link to web development, the rest to all services', () => {
  assert.match(links(authorCard('en', 'markdown-editor'))[0], /nomtek\.com\/services\/web-development\?/);
  assert.match(links(authorCard('pl', 'jwt-decoder'))[0], /nomtek\.com\/services\/web-development\?/);
  assert.match(links(authorCard('en', 'send-files'))[0], /nomtek\.com\/services\?/);
  assert.match(links(authorCard('en', 'hub'))[0], /nomtek\.com\/services\?/);
});

test('the card no longer says building tools for companies is a solo day job', () => {
  assert.doesNotMatch(ui('en').author, /day job/);
  assert.doesNotMatch(ui('pl').author, /codzienna praca/);
});

test('every tool page has its own Nomtek line, written for that tool', () => {
  const ids = [...LIVE, 'hub'];
  assert.deepEqual(Object.keys(NOMTEK_LINE).sort(), [...ids].sort());
  for (const lang of ['en', 'pl']) {
    const lines = ids.map((id) => NOMTEK_LINE[id][lang]);
    assert.equal(new Set(lines).size, lines.length, lang + ': no repeated line');
    assert.equal(new Set(lines.map((l) => l.split(' ').slice(0, 2).join(' '))).size, lines.length, lang + ': no shared opening');
    for (const id of ids) {
      const l = NOMTEK_LINE[id][lang];
      assert.match(l, /Nomtek/, id);
      assert.match(l, /🎉/, id);
      assert.ok(l.length <= 140, `${id} ${lang}: ${l.length}`);
      assert.doesNotMatch(l, /—|not just|nie tylko/i);
      assert.ok(authorCard(lang, id).includes(l.replace(/'/g, '&#39;')), id + ' ' + lang);
    }
  }
});
