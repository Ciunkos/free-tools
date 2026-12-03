import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mintRelay, allowRelay, RELAY_MAX_BYTES, STUN } from '../edge/turn.mjs';

function budget({ refuse = false } = {}) {
  const calls = [];
  return {
    calls,
    CLOUD_BUDGET: {
      reserve: async (x) => (calls.push(['reserve', x]), refuse ? { ok: false, reason: 'daily_limit', renews: new Date(Date.now() + 3600e3).toISOString() } : { ok: true, id: x.id }),
      settle: async (x) => (calls.push(['settle', x]), { ok: true })
    }
  };
}
const KEY = { TURN_KEY_ID: 'k', TURN_KEY_TOKEN: 't' };
const answer = { iceServers: { urls: ['stun:stun.cloudflare.com:3478', 'turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' } };
const ok = async () => new Response(JSON.stringify(answer), { headers: { 'Content-Type': 'application/json' } });

test('without a TURN key there is no relay, and nothing is reserved', async () => {
  const b = budget();
  assert.deepEqual(await mintRelay({ ...b }, { fetchImpl: ok }), { ok: false, reason: 'no_relay' });
  assert.deepEqual(await allowRelay({ ...b }, 1000), { ok: false, reason: 'no_relay' });
  assert.equal(b.calls.length, 0);
});

test('a mint reserves the 1 MB minimum first, for an hour, and keeps it once issued', async () => {
  const b = budget();
  const asked = [];
  const out = await mintRelay({ ...b, ...KEY }, { fetchImpl: async (url, init) => (asked.push({ url, init }), ok()) });
  assert.equal(out.ok, true);
  assert.deepEqual(out.iceServers[0], STUN);
  assert.equal(out.iceServers.length, 2);
  assert.equal(out.ttl, 3600);
  assert.deepEqual(b.calls.map((c) => c[0]), ['reserve', 'settle']);
  assert.deepEqual(b.calls[0][1].operation, { kind: 'turn', bytes: 0, minutes: 60 });
  assert.equal(b.calls[1][1].actual, null);
  assert.match(asked[0].url, /\/turn\/keys\/k\/credentials\/generate-ice-servers$/);
  assert.equal(asked[0].init.headers.Authorization, 'Bearer t');
  assert.equal(JSON.parse(asked[0].init.body).ttl, 3600);
});

test('a failed or malformed provider answer settles at zero', async () => {
  for (const fetchImpl of [async () => new Response('no', { status: 500 }), async () => new Response(JSON.stringify({ iceServers: [{ urls: 'http://evil' }] })), async () => { throw new Error('down'); }]) {
    const b = budget();
    const out = await mintRelay({ ...b, ...KEY }, { fetchImpl });
    assert.deepEqual(out, { ok: false, reason: 'relay_failed' });
    assert.equal(b.calls[1][1].actual, 0);
  }
});

test('an allowance reserves the transfer\'s bytes before they move and keeps them whole', async () => {
  const b = budget();
  assert.deepEqual(await allowRelay({ ...b, ...KEY }, 2e9), { ok: true, bytes: 2e9 });
  assert.deepEqual(b.calls[0][1].operation, { kind: 'turn', bytes: 2e9, minutes: 60 });
  assert.equal(b.calls[1][1].actual, null);
});

test('too big or malformed is refused before reserving; a refused budget throws a BudgetError with its renewal', async () => {
  const b = budget();
  assert.deepEqual(await allowRelay({ ...b, ...KEY }, RELAY_MAX_BYTES + 1), { ok: false, reason: 'too_big' });
  assert.deepEqual(await allowRelay({ ...b, ...KEY }, 1.5), { ok: false, reason: 'bad_request' });
  assert.equal(b.calls.length, 0);
  const refused = budget({ refuse: true });
  await assert.rejects(allowRelay({ ...refused, ...KEY }, 10), (e) => e.budget === true && !!e.renews);
  await assert.rejects(mintRelay({ ...refused, ...KEY }, { fetchImpl: ok }), (e) => e.budget === true && !!e.renews);
});
