import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RoomCore, CLOSE, MAX_SOCKETS, MAX_MESSAGE, RATE_LIMIT, KEEP_MS, MAX_RELAYS, MAX_RELAY_BYTES } from '../edge/transfer-room-core.mjs';
import { TRANSFER_PATH, transferRequest } from '../edge/transfer-door.mjs';
import { Hello, RelayAsk, RelayAnswer } from '../edge/transfer-schemas.mjs';

function room() {
  let now = 1_000_000;
  const list = [];
  const core = new RoomCore(() => list.filter((x) => !x.socket.closedWith), { now: () => now, epoch: 'E1' });
  const connect = (session, host = false) => {
    const socket = { sent: [], closedWith: null, send(t) { this.sent.push(JSON.parse(t)); }, close(code) { this.closedWith = code; } };
    const who = { session, host, device: host ? 'Mac · Chrome' : 'iPhone · Safari' };
    const entry = { socket, who };
    list.push(entry);
    const joined = core.join(socket, who);
    return { socket, who, joined, say: (m) => core.message(socket, who, typeof m === 'string' ? m : JSON.stringify(m)), drop: (code = 1006) => { socket.closedWith = code; core.closed(who, code); } };
  };
  return { core, connect, tick: (ms) => { now += ms; } };
}

test('a guest is welcomed with the host in the room, and the host hears it joined', () => {
  const r = room();
  const host = r.connect('H'.repeat(22), true);
  const guest = r.connect('G'.repeat(22));
  assert.equal(guest.socket.sent[0].t, 'welcome');
  assert.deepEqual(guest.socket.sent[0].peers.map((p) => p.session), ['H'.repeat(22)]);
  assert.equal(host.socket.sent.at(-1).t, 'joined');
});

test('signals go to the named browser only, numbered, and a made-up session gets nothing kept', () => {
  const r = room();
  const host = r.connect('H'.repeat(22), true);
  const a = r.connect('A'.repeat(22));
  const b = r.connect('B'.repeat(22));
  host.say({ t: 'signal', to: 'A'.repeat(22), data: { n: 1, b: '{}', m: 'x' } });
  const got = a.socket.sent.at(-1);
  assert.equal(got.t, 'signal');
  assert.equal(got.from, 'H'.repeat(22));
  assert.ok(got.seq > 0);
  assert.ok(!b.socket.sent.some((m) => m.t === 'signal'));
  host.say({ t: 'signal', to: 'Z'.repeat(22), data: {} });
  assert.equal(r.core.kept.has('Z'.repeat(22)), false);
});

test('a dropped guest gets what it missed when it comes back within a minute, not after', () => {
  const r = room();
  const host = r.connect('H'.repeat(22), true);
  const guest = r.connect('G'.repeat(22));
  const last = guest.socket.sent[0].seq || 0;
  guest.drop();
  assert.equal(host.socket.sent.at(-1).t, 'away');
  host.say({ t: 'signal', to: 'G'.repeat(22), data: { n: 2 } });
  const socket = { sent: [], send(t) { this.sent.push(JSON.parse(t)); }, close() {} };
  r.core.join(socket, guest.who, { epoch: 'E1', last });
  assert.equal(socket.sent[0].replay.length, 1);
  r.tick(KEEP_MS + 1);
  host.say({ t: 'signal', to: 'G'.repeat(22), data: { n: 3 } });
  // Gone over a minute and not back: nothing more is kept for it.
  assert.equal((r.core.kept.get('G'.repeat(22)) || []).some((e) => JSON.parse(e.text).data.n === 3), false);
});

test('a second browser claiming to be the host is refused; the same host on a new line replaces the old', () => {
  const r = room();
  const first = r.connect('H'.repeat(22), true);
  const other = r.connect('X'.repeat(22), true);
  assert.equal(other.joined, false);
  assert.equal(other.socket.closedWith, CLOSE.hostTaken);
  const again = r.connect('H'.repeat(22), true);
  assert.equal(again.joined, true);
  assert.equal(first.socket.closedWith, CLOSE.replaced);
});

test('leaving is for good: the others hear it and the session cannot come back', () => {
  const r = room();
  const host = r.connect('H'.repeat(22), true);
  const guest = r.connect('G'.repeat(22));
  guest.say({ t: 'leave' });
  assert.equal(guest.socket.closedWith, CLOSE.left);
  assert.equal(host.socket.sent.at(-1).t, 'left');
  const back = r.connect('G'.repeat(22));
  assert.equal(back.socket.closedWith, CLOSE.gone);
});

test('room size, message size and rate are bounded', () => {
  const r = room();
  r.connect('H'.repeat(22), true);
  for (let i = 1; i < MAX_SOCKETS; i++) r.connect(String(i).repeat(22).slice(0, 22));
  assert.equal(r.core.hasRoom(), false);
  const r2 = room();
  const host = r2.connect('H'.repeat(22), true);
  const g = r2.connect('G'.repeat(22));
  host.say('x'.repeat(MAX_MESSAGE + 1));
  assert.ok(!g.socket.sent.some((m) => m.t === 'signal'));
  for (let i = 0; i < RATE_LIMIT + 5; i++) host.say({ t: 'signal', to: 'G'.repeat(22), data: { i } });
  assert.equal(g.socket.sent.filter((m) => m.t === 'signal').length, RATE_LIMIT);
});

test('relay credentials only for a browser in the room, with someone else there, at most MAX_RELAYS times', () => {
  const r = room();
  r.connect('H'.repeat(22), true);
  assert.equal(r.core.mayRelay('H'.repeat(22), 0), 'alone');
  r.connect('G'.repeat(22));
  assert.equal(r.core.mayRelay('Q'.repeat(22), 0), 'not_here');
  assert.equal(r.core.mayRelay('G'.repeat(22), 0), 'ok');
  assert.equal(r.core.mayRelay('G'.repeat(22), MAX_RELAYS), 'used_up');
});

test('relayed bytes are reserved per room up to MAX_RELAY_BYTES, only with both sides here', () => {
  const r = room();
  r.connect('H'.repeat(22), true);
  assert.equal(r.core.mayAllow('H'.repeat(22), 0, 1e9), 'alone');
  r.connect('G'.repeat(22));
  assert.equal(r.core.mayAllow('Q'.repeat(22), 0, 1e9), 'not_here');
  assert.equal(r.core.mayAllow('G'.repeat(22), 0, MAX_RELAY_BYTES), 'ok');
  assert.equal(r.core.mayAllow('H'.repeat(22), MAX_RELAY_BYTES - 1e9, 1e9), 'ok');
  assert.equal(r.core.mayAllow('H'.repeat(22), MAX_RELAY_BYTES - 1e9, 1e9 + 1), 'used_up');
});

test('the door takes only a WebSocket for signals and a small POST for the relay, and names the room itself', async () => {
  const room43 = 'r'.repeat(43);
  assert.deepEqual('/free-tools/send-files/signal/'.concat(room43).match(TRANSFER_PATH).slice(1), ['signal', room43]);
  assert.equal('/free-tools/send-files/signal/short'.match(TRANSFER_PATH), null);
  assert.equal('/free-tools/send-files/other/'.concat(room43).match(TRANSFER_PATH), null);
  const asked = [];
  const env = { TRANSFER_ROOM: { getByName: (name) => ({ fetch: (req) => (asked.push({ name, room: req.headers.get('X-Room-Id'), action: req.headers.get('X-Room-Action') }), new Response('ok')) }) } };
  assert.equal(transferRequest(new Request('https://x/'), env, 'signal', room43).status, 426);
  assert.equal(transferRequest(new Request('https://x/'), env, 'relay', room43).status, 405);
  assert.equal(transferRequest(new Request('https://x/', { method: 'POST', headers: { 'Content-Length': '5000' }, body: 'x'.repeat(5000) }), env, 'relay', room43).status, 413);
  await transferRequest(new Request('https://x/', { headers: { Upgrade: 'websocket', 'X-Room-Id': 'forged' } }), env, 'signal', room43);
  assert.deepEqual(asked, [{ name: room43, room: room43, action: 'signal' }]);
});

test('hello, relay asks and relay answers are checked', () => {
  const ok = { t: 'hello', proof: 'p'.repeat(43), session: 's'.repeat(22), host: false, device: 'iPhone · Safari' };
  assert.equal(Hello.safeParse(ok).success, true);
  assert.equal(Hello.safeParse({ ...ok, proof: 'short' }).success, false);
  assert.equal(Hello.safeParse({ ...ok, device: 'x'.repeat(61) }).success, false);
  assert.equal(RelayAsk.safeParse({ proof: 'p'.repeat(43), session: 's'.repeat(22) }).success, true);
  assert.equal(RelayAsk.safeParse({ proof: 'p'.repeat(43), session: 's'.repeat(22), allow: 5e9 }).success, true);
  assert.equal(RelayAsk.safeParse({ proof: 'p'.repeat(43), session: 's'.repeat(22), allow: 1.5 }).success, false);
  assert.equal(RelayAsk.safeParse({ proof: 'p'.repeat(43), session: 's'.repeat(22), allow: 0 }).success, false);
  assert.equal(RelayAnswer.safeParse({ iceServers: { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' } }).success, true);
  assert.equal(RelayAnswer.safeParse({ iceServers: [{ urls: 'javascript:alert(1)' }] }).success, false);
});
