import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  encodeFrame, decodeFrame, CHUNK, HEADER, safePath, uniquePaths, CLUTTER, buildManifest, checkManifest, manifestParts, manifestCollector, packManifest,
  readControl, toRanges, inRanges, plan, planBytes, fileKind, extOf, formatBytes, describeDevice, countBucket, sizeBucket, PART
} from '../tools/send-files/protocol.mjs';
import { derive, seal, open, randomId, counter, KEY_RE, proofOf, roomOf } from '../tools/send-files/crypto.mjs';
import { packCode, unpackCode, squeeze } from '../tools/send-files/codes.mjs';
import { Outbox, Inbox } from '../tools/send-files/transfer.mjs';

test('frames carry the entry and a 53-bit offset, and refuse what is too short or too long', () => {
  const f = decodeFrame(encodeFrame(7, 2 ** 40 + 5, new Uint8Array([1, 2, 3])));
  assert.equal(f.id, 7);
  assert.equal(f.offset, 2 ** 40 + 5);
  assert.deepEqual([...f.data], [1, 2, 3]);
  assert.equal(decodeFrame(encodeFrame(0, 0)).data.byteLength, 0);
  assert.equal(decodeFrame(new ArrayBuffer(HEADER - 1)), null);
  assert.equal(decodeFrame(new ArrayBuffer(HEADER + CHUNK + 1)), null);
});

test('paths from the other side cannot leave the chosen folder or break a disk', () => {
  assert.equal(safePath('../../etc/passwd'), 'etc/passwd');
  assert.equal(safePath('/abs/x.txt'), 'abs/x.txt');
  assert.equal(safePath('C:\\Users\\me\\a.txt'), 'C_/Users/me/a.txt');
  assert.equal(safePath('a/./b/../c.txt'), 'a/b/c.txt');
  assert.equal(safePath('dir/CON.txt'), 'dir/_CON.txt');
  assert.equal(safePath('name. '), 'name');
  assert.equal(safePath('a\u0000b<>|?.txt'), 'a_b____.txt');
  assert.equal(safePath('..'), null);
  assert.equal(safePath(''), null);
  assert.equal(safePath(Array(70).fill('d').join('/')), null);
});

test('same names become unique like a file manager does', () => {
  assert.deepEqual(uniquePaths(['a.png', 'A.png', 'a.png', 'dir/x', 'dir/x']), ['a.png', 'A (2).png', 'a (3).png', 'dir/x', 'dir/x (2)']);
  assert.ok(CLUTTER.test('project/.DS_Store'));
  assert.ok(CLUTTER.test('Thumbs.db'));
  assert.ok(CLUTTER.test('photos/._IMG_1.jpg'));
  assert.ok(!CLUTTER.test('src/.env.example'));
});

test('a big list goes compressed, in fewer parts, and arrives whole; its progress shows', async () => {
  const big = buildManifest(Array.from({ length: 12_000 }, (_, i) => ({ path: `workspace/project-${i % 40}/src/module-${i}.ts`, file: new File(['x'], 'f') })), 'C'.repeat(22), 'workspace');
  const plain = manifestParts(big), packed = await packManifest(big);
  assert.ok(packed.length * 4 < plain.length, `${packed.length} packed vs ${plain.length} plain parts`);
  assert.ok(packed.every((p) => p.z === 1 && p.text.length <= PART && readControl(JSON.stringify(p))));
  const c = manifestCollector();
  let whole = null;
  for (const p of packed.slice(0, -1)) assert.equal(c.add(readControl(JSON.stringify(p))), null);
  assert.deepEqual(c.progress(), { id: big.id, got: packed.length - 1, parts: packed.length });
  whole = c.add(readControl(JSON.stringify(packed.at(-1))));
  const got = await whole;
  assert.equal(got.entries.length, 12_000);
  assert.equal(got.entries[11_999].path, big.entries[11_999].path);
  assert.equal(c.progress(), null);
  const bad = manifestCollector().add({ ...packed[0], part: 0, parts: 1, text: 'not-deflate' });
  assert.equal(await bad, null, 'a list that does not unpack is refused, not thrown');
});

const files = (spec) => spec.map(([path, text]) => ({ path, file: new File([text], path.split('/').pop(), { type: 'text/plain', lastModified: 1700000000000 }) }));

test('a manifest is built from picked files, sent in parts, and checked on arrival', async () => {
  const picked = files([['folder/a.txt', 'hello'], ['folder/sub/b.txt', ''], ['../evil.txt', 'x']]);
  const m = buildManifest(picked, 'A'.repeat(22), 'folder');
  assert.equal(m.total, 6);
  assert.equal(m.entries[2].path, 'evil.txt');
  const many = buildManifest(Array.from({ length: 3000 }, (_, i) => ({ path: `deep/folder/structure/file-${i}.txt`, file: new File(['x'], 'f') })), 'B'.repeat(22), 'deep');
  const parts = manifestParts(many);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.text.length <= PART));
  const c = manifestCollector();
  let got = null;
  for (const p of parts.reverse()) got = c.add(readControl(JSON.stringify(p))) || got;
  assert.equal((await got).entries.length, 3000);
  assert.equal(checkManifest({ ...m, total: 999 }), null, 'total must match');
  assert.equal(checkManifest({ ...m, entries: [{ ...m.entries[0], id: 5 }] }), null, 'ids are positions');
  const sneaky = checkManifest({ ...m, entries: [{ ...m.entries[0], path: '../../x' }, ...m.entries.slice(1)] });
  assert.equal(sneaky.entries[0].path, 'x');
});

test('control messages from the other side are checked', () => {
  const id = 'C'.repeat(22);
  assert.deepEqual(readControl(JSON.stringify({ t: 'ack', id, bytes: 10 })), { t: 'ack', id, bytes: 10 });
  assert.equal(readControl(JSON.stringify({ t: 'ack', id, bytes: -1 })), null);
  assert.equal(readControl(JSON.stringify({ t: 'nope', id })), null);
  assert.equal(readControl('{not json'), null);
  assert.equal(readControl(JSON.stringify({ t: 'thumb', id, entry: 0, data: 'data:text/html;base64,PHNjcmlwdD4=' })), null);
  assert.ok(readControl(JSON.stringify({ t: 'thumb', id, entry: 0, data: 'data:image/jpeg;base64,/9j/4AAQ' })));
  assert.ok(readControl(JSON.stringify({ t: 'accept', id, skip: [[1, 3]], from: [4, 100], done: 20 })));
});

test('a selection is sent as ranges, and a plan resumes mid-file', () => {
  assert.deepEqual(toRanges([5, 1, 2, 3, 9, 10]), [[1, 3], [5, 5], [9, 10]]);
  assert.ok(inRanges([[1, 3]], 2) && !inRanges([[1, 3]], 4));
  const m = buildManifest(files([['a', '1234'], ['b', '56'], ['c', '789']]), 'D'.repeat(22), 'x');
  const p = plan(m, [[1, 1]], [0, 2]);
  assert.deepEqual(p.map((s) => [s.entry.path, s.offset]), [['a', 2], ['c', 0]]);
  assert.equal(planBytes(p), 5);
});

test('kinds, sizes, devices and analytics buckets', () => {
  assert.equal(fileKind('IMG_0001.HEIC'), 'image');
  assert.equal(fileKind('report.pdf'), 'pdf');
  assert.equal(fileKind('notes', 'text/plain'), 'text');
  assert.equal(fileKind('src/app.tsx'), 'code');
  assert.equal(fileKind('mystery.bin'), 'file');
  assert.equal(extOf('a/b/photo.jpeg'), 'JPEG');
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1_234_567), '1.23 MB');
  assert.equal(formatBytes(45_600_000_000), '45.6 GB');
  assert.equal(formatBytes(1_234_567, 'pl'), '1,23 MB');
  assert.deepEqual(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'), { label: 'iPhone · Safari', kind: 'phone' });
  assert.deepEqual(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'), { label: 'Mac · Chrome', kind: 'computer' });
  assert.deepEqual(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 5), { label: 'iPad · Safari', kind: 'tablet' });
  assert.equal(countBucket(1), '1');
  assert.equal(sizeBucket(5e9), '1-10GB');
});

test('the link key gives a proof, a room and an auth key; the room alone does not give the proof', async () => {
  const key = randomId();
  assert.match(key, KEY_RE);
  const d = await derive(key);
  assert.equal(d.proof, await proofOf(key));
  assert.equal(d.room, await roomOf(d.proof));
  assert.notEqual(d.room, d.proof);
  await assert.rejects(derive('short'));
});

test('sealed signals open only for the right room, pair and order', async () => {
  const a = await derive(randomId()), b = await derive(randomId());
  const next = counter(() => 1000);
  const s = await seal(a.auth, 'host', 'guest', next(), '{"x":1}');
  assert.equal(await open(a.auth, 'host', 'guest', s), '{"x":1}');
  assert.equal(await open(b.auth, 'host', 'guest', s), null, 'another room');
  assert.equal(await open(a.auth, 'evil', 'guest', s), null, 'claimed sender');
  assert.equal(await open(a.auth, 'host', 'other', s), null, 'another recipient');
  assert.equal(await open(a.auth, 'host', 'guest', { ...s, b: '{"x":2}' }), null, 'changed body');
  assert.equal(await open(a.auth, 'host', 'guest', s, s.n), null, 'replayed');
  assert.ok(next() > s.n);
});

const SDP = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\na=group:BUNDLE 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\nc=IN IP4 0.0.0.0\r\na=candidate:1 1 udp 2122260223 192.168.1.20 54321 typ host\r\na=candidate:2 1 tcp 1518280447 192.168.1.20 9 typ host tcptype active\r\na=candidate:1 1 udp 2122260223 192.168.1.20 54321 typ host\r\na=ice-ufrag:abcd\r\na=ice-pwd:0123456789abcdefghijklmn\r\na=fingerprint:sha-256 ' + 'AB:'.repeat(31) + 'AB\r\na=setup:actpass\r\na=mid:0\r\na=sctp-port:5000\r\n';

test('manual codes round-trip, drop TCP and repeated candidates, and read from a pasted link', async () => {
  assert.ok(!/ tcp /.test(squeeze(SDP)));
  assert.equal((squeeze(SDP).match(/a=candidate/g) || []).length, 1);
  const code = await packCode('o', SDP);
  assert.match(code, /^o1[A-Za-z0-9_-]+$/);
  assert.ok(code.length < SDP.length);
  assert.deepEqual(await unpackCode(code), { kind: 'o', sdp: squeeze(SDP) });
  assert.equal((await unpackCode('https://example.com/free-tools/send-files#c=' + code)).kind, 'o');
  assert.equal(await unpackCode('a1' + 'x'.repeat(40)), null);
  assert.equal(await unpackCode('hello'), null);
});

/* Two ends of a data channel in memory: messages arrive asynchronously and in order, like an ordered RTCDataChannel. */
function channelPair() {
  const make = () => ({ readyState: 'open', bufferedAmount: 0, binaryType: 'arraybuffer', listeners: {}, other: null, received: [],
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); },
    send(d) { const o = this.other; const copy = typeof d === 'string' ? d : d.slice(0); setImmediate(() => o.onmessage?.(copy)); } });
  const a = make(), b = make();
  a.other = b; b.other = a;
  return [a, b];
}
const fakeWire = (ch) => ({ channel: ch, open: true, json: (m) => ch.send(JSON.stringify(m)), bytes: (b) => ch.send(b), drain: async () => {} });

function memorySink() {
  const out = new Map();
  return { out, async open(e) { const parts = []; return { write: (b) => { parts.push(b.slice()); }, close: () => { out.set(e.path, Buffer.concat(parts)); } }; }, async finish() { return out; } };
}

async function transfer({ spec, skip = [], dropAfter = Infinity, unreadable = {} }) {
  const picked = files(spec);
  const manifest = buildManifest(picked, 'E'.repeat(22), 'x');
  const [sendEnd, recvEnd] = channelPair();
  const sw = fakeWire(sendEnd), rw = fakeWire(recvEnd);
  // unreadable: { index: error name } → that file fails to read, as one deleted after it was picked does.
  const gone = (name) => ({ size: 1, slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException('gone', name)) }) });
  const out = new Outbox({ manifest, files: picked.map((p, i) => (unreadable[i] ? gone(unreadable[i]) : p.file)) });
  const sink = memorySink();
  const collect = manifestCollector();
  let inbox = null, frames = 0, finished;
  const done = new Promise((ok) => { finished = ok; });
  recvEnd.onmessage = (d) => {
    if (typeof d === 'string') {
      const m = readControl(d);
      if (m.t === 'manifest') { const whole = collect.add(m); if (whole) whole.then((got) => { inbox = new Inbox(got, sink, { onState: (s) => s === 'saved' && finished() }); rw.json(inbox.accept(skip)); }); }
      if (m.t === 'done') inbox.done(rw);
      if (m.t === 'skip') inbox.leaveOut(m.entry, m.why);
      return;
    }
    frames += 1;
    if (frames === dropAfter) { dropAfter = Infinity; out.run++; queueMicrotask(() => rw.json(inbox.resumeMessage())); }
    inbox.frame(decodeFrame(d), rw);
  };
  sendEnd.onmessage = (d) => {
    const m = readControl(d);
    if (m.t === 'accept') out.accept(sw, m);
    if (m.t === 'ack') out.ack(m.bytes);
    if (m.t === 'saved') out.saved();
  };
  out.announce(sw);
  await done;
  await new Promise((ok) => setTimeout(ok, 5)); // the sender hears "saved" a moment later
  return { sink, out, inbox };
}

test('files, an empty file and a large file arrive whole and in order', async () => {
  const big = Buffer.alloc(3 * CHUNK + 123, 7).toString();
  const { sink, out } = await transfer({ spec: [['a/one.txt', 'first'], ['a/empty.txt', ''], ['b/big.bin', big]] });
  assert.equal(sink.out.get('a/one.txt').toString(), 'first');
  assert.equal(sink.out.get('a/empty.txt').length, 0);
  assert.equal(sink.out.get('b/big.bin').length, big.length);
  assert.equal(out.state, 'saved');
});

test('skipped files are not sent, and the sender says which file it is on (a skipped one never)', async () => {
  const { sink, out } = await transfer({ spec: [['a', '1'], ['b', '2'], ['c', '3'], ['d', '4']], skip: [[1, 1], [3, 3]] });
  assert.deepEqual([...sink.out.keys()], ['a', 'c']);
  assert.equal(out.current.path, 'c');
});

test('a file gone since it was picked is skipped and listed on both sides; the rest arrives', async () => {
  const { sink, out, inbox } = await transfer({ spec: [['w/a', '1'], ['w/b', '2'], ['w/c', '3']], unreadable: { 1: 'NotFoundError' } });
  assert.deepEqual([...sink.out.keys()], ['w/a', 'w/c']);
  assert.equal(out.state, 'saved');
  assert.deepEqual(out.skipped, [{ path: 'w/b', error: 'NotFoundError' }]);
  assert.deepEqual(inbox.result.problems.map((x) => [x.path, x.error]), [['w/b', 'unreadable']]);
  assert.equal(out.acked, out.planned, 'the sender ends at 100%');
  assert.equal(inbox.written, inbox.planned, 'so does the receiver');
});

test('after a dropped run the receiver resumes from where it stopped, without gaps or repeats', async () => {
  const big = Array.from({ length: 5 * CHUNK }, (_, i) => String.fromCharCode(97 + (i % 26))).join('');
  const { sink, inbox } = await transfer({ spec: [['x.txt', 'small'], ['big.txt', big]], dropAfter: 3 });
  assert.equal(sink.out.get('big.txt').toString(), big);
  assert.equal(inbox.written, big.length + 5);
});

import { pauseBefore, throughRelayOnly, shouldStartOver, MAX_TRIES, lookForDirect, DIRECT_TRIES } from '../tools/send-files/retry.mjs';
import { RelayServers } from '../tools/send-files/protocol.mjs';

test('a connection gets at least ten seconds, more after each try, and is started over only after that', () => {
  assert.equal(pauseBefore(0, () => 0), 10_000);
  assert.ok(pauseBefore(5, () => 0.99) > pauseBefore(1, () => 0.99));
  assert.ok(pauseBefore(30, () => 0.99) <= 25_000);
  const link = { connected: false, since: 0, pause: 10_000, tries: 0, polite: false };
  assert.equal(shouldStartOver({ ...link, now: 9_000 }), false);
  assert.equal(shouldStartOver({ ...link, now: 10_001 }), true);
  // The polite side waits five seconds more, so the two do not both start over at once.
  assert.equal(shouldStartOver({ ...link, polite: true, now: 12_000 }), false);
  assert.equal(shouldStartOver({ ...link, polite: true, now: 15_001 }), true);
  assert.equal(shouldStartOver({ ...link, connected: true, now: 60_000 }), false);
  assert.equal(shouldStartOver({ ...link, tries: MAX_TRIES, now: 60_000 }), false);
});

test('from the second start-over, through the relay only, when there is one', () => {
  assert.equal(throughRelayOnly(0, true), false);
  assert.equal(throughRelayOnly(1, true), false);
  assert.equal(throughRelayOnly(2, true), true);
  assert.equal(throughRelayOnly(5, false), false);
  // Every other try after that still looks for a direct path: failures are counted since the link last worked.
  assert.deepEqual([3, 4, 5, 6].map((n) => throughRelayOnly(n, true)), [false, true, false, true]);
});

test('a relayed link looks for a direct path again: soon after it came up, then each minute, a few times', () => {
  const at = (since, now, tries, relayed = true) => lookForDirect({ relayed, since, now, tries });
  assert.equal(at(0, 9_000, 0), false);
  assert.equal(at(0, 10_000, 0), true);
  assert.equal(at(0, 59_000, 1), false);
  assert.equal(at(0, 60_000, 1), true);
  assert.equal(at(0, 1e9, DIRECT_TRIES), false);
  assert.equal(at(0, 1e9, 0, false), false, 'a direct link stays as it is');
});

test('relay servers from the room are checked before a connection uses them', () => {
  const ok = { ok: true, expires: Date.now() + 3600e3, iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'u', credential: 'c' }] };
  assert.equal(RelayServers.safeParse(ok).success, true);
  assert.equal(RelayServers.safeParse({ ...ok, iceServers: [{ urls: 'https://evil' }] }).success, false);
  assert.equal(RelayServers.safeParse({ ...ok, iceServers: [] }).success, false);
  assert.equal(RelayServers.safeParse({ ok: false, reason: 'alone' }).success, false);
});

test('nearby pages are shown as devices: two tabs of one browser are one device, invited through both', async () => {
  const { byDevice } = await import('../tools/send-files/nearby.mjs');
  const fox = { name: 'Green Bison', device: 'Mac · Chrome', kind: 'computer' };
  const list = [{ id: 'a', ...fox }, { id: 'b', name: 'Mint Gecko', device: 'iPhone · Safari', kind: 'phone' }, { id: 'c', ...fox }];
  const d = byDevice(list);
  assert.deepEqual(d.map((x) => [x.name, x.ids]), [['Green Bison', ['c', 'a']], ['Mint Gecko', ['b']]]);
  assert.equal(d[0].id, 'c', 'the newest tab stands for the device');
  assert.equal(byDevice([{ id: 'x', ...fox, device: 'Mac · Safari' }, { id: 'y', ...fox }]).length, 2, 'another browser is another device');
});
