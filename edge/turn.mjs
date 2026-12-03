/* send-files relay: Cloudflare Realtime TURN for two browsers that cannot reach each other directly. A port of
   negotium's internal/turn/turn.go (same key: scripts/turn-secrets-from-negotium.sh), behind hamulec, in two steps:

   mintRelay   credentials, handed to both browsers *before* they connect (as negotium does), so a relay candidate is
               there from the first try. Reserves kind 'turn' at its 1 MB minimum: a credential alone carries nothing.
   allowRelay  before a transfer goes through the relay, its bytes (at most 5 GB) are reserved and kept whole, since
               relayed bytes are not known afterwards. A refused reservation throws BudgetError (the localized 429).

   A client that ignores the allowance can still push bytes through a credential it holds: no per-credential byte cap
   exists at the provider. hamulec's Realtime cut (hamulec/src/realtime.mjs) deletes the key at USD 5 a cycle. */
import { reserveCloud, settleCloud } from '../cloud-budget.mjs';
import { RelayAnswer } from './transfer-schemas.mjs';

export const SERVICE = 'free-tools';
export const RELAY_MAX_BYTES = 5e9;
/** Credentials live an hour (the most hamulec reserves for): a TURN allocation stops refreshing when they expire. */
export const RELAY_TTL_S = 3600;
export const STUN = { urls: 'stun:stun.cloudflare.com:3478' };
const API = (key) => `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(key)}/credentials/generate-ice-servers`;

export const hasRelay = (env) => Boolean(env.TURN_KEY_ID && env.TURN_KEY_TOKEN);

/** STUN and TURN servers valid for RELAY_TTL_S, or { ok: false, reason }. Throws BudgetError. */
export async function mintRelay(env, { fetchImpl = fetch } = {}) {
  if (!hasRelay(env)) return { ok: false, reason: 'no_relay' };
  const r = await reserveCloud(env, SERVICE, { kind: 'turn', bytes: 0, minutes: Math.ceil(RELAY_TTL_S / 60) });
  let servers = null;
  try {
    const res = await fetchImpl(API(env.TURN_KEY_ID), { method: 'POST', headers: { Authorization: 'Bearer ' + env.TURN_KEY_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: RELAY_TTL_S }), signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const parsed = RelayAnswer.safeParse(await res.json());
      if (parsed.success) servers = [parsed.data.iceServers].flat();
    }
  } catch { servers = null; }
  finally {
    // Issued: whatever it relays is unknown, so the reservation stands. Not issued: nothing can be relayed on it.
    await settleCloud(env, SERVICE, r.id, servers ? null : 0);
  }
  return servers ? { ok: true, iceServers: [STUN, ...servers], ttl: RELAY_TTL_S } : { ok: false, reason: 'relay_failed' };
}

/** Reserves `bytes` of relayed transfer (kept whole) before they are sent. Throws BudgetError when refused. */
export async function allowRelay(env, bytes) {
  if (!hasRelay(env)) return { ok: false, reason: 'no_relay' };
  if (!Number.isSafeInteger(bytes) || bytes < 0) return { ok: false, reason: 'bad_request' };
  if (bytes > RELAY_MAX_BYTES) return { ok: false, reason: 'too_big' };
  const r = await reserveCloud(env, SERVICE, { kind: 'turn', bytes, minutes: Math.ceil(RELAY_TTL_S / 60) });
  await settleCloud(env, SERVICE, r.id, null);
  return { ok: true, bytes };
}
