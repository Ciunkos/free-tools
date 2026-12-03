/* send-files relay: short-lived Cloudflare Realtime TURN credentials, for two browsers that cannot reach each other
   directly. A port of negotium's internal/turn/turn.go, behind hamulec: every mint first reserves the declared transfer
   (kind 'turn', both legs at USD 0.05/GB, at most 5 GB) and keeps the whole reservation, since relayed bytes are not
   known afterwards. A refused reservation throws BudgetError, which the Worker turns into the localized 429. */
import { reserveCloud, settleCloud } from '../cloud-budget.mjs';
import { RelayAnswer } from './transfer-schemas.mjs';

export const SERVICE = 'free-tools';
export const RELAY_MAX_BYTES = 5e9;
/** Credentials live an hour (the most hamulec reserves for): a TURN allocation stops refreshing when they expire. */
export const RELAY_TTL_S = 3600;
export const STUN = { urls: 'stun:stun.cloudflare.com:3478' };
const API = (key) => `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(key)}/credentials/generate-ice-servers`;

/** Relay servers for `bytes`, or { ok: false, reason } when there is no relay or it is too big. Throws BudgetError. */
export async function mintRelay(env, bytes, { fetchImpl = fetch } = {}) {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_TOKEN) return { ok: false, reason: 'no_relay' };
  if (!Number.isSafeInteger(bytes) || bytes < 0) return { ok: false, reason: 'bad_request' };
  if (bytes > RELAY_MAX_BYTES) return { ok: false, reason: 'too_big' };
  const r = await reserveCloud(env, SERVICE, { kind: 'turn', bytes, minutes: Math.ceil(RELAY_TTL_S / 60) });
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
