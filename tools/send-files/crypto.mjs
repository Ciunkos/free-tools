/* send-files: the room key and what is derived from it. Plain WebCrypto, so the browser and Node (tests) share it.
   The link carries a 256-bit key in its #fragment, which browsers never send to a server. From it:
   - proof  = SHA-256("proof|" + key): shown to the room to get in;
   - roomId = SHA-256("room|" + proof): the room's name, the only thing in a URL the server sees;
   - auth   = HMAC key from SHA-256("auth|" + key): signs every connection message, so the signaling server
              (which never learns the key) cannot swap one browser's connection details for its own. */
const enc = new TextEncoder();

export const b64url = (bytes) => {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const unb64url = (text) => {
  const s = atob(String(text).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(text).length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

/** A room key, a session id: random, base64url. */
export const randomId = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
/** A key as it appears in a link: 43 base64url characters (256 bits). */
export const KEY_RE = /^[A-Za-z0-9_-]{43}$/;

const sha = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));

export const proofOf = async (key) => b64url(await sha('proof|' + key));
export const roomOf = async (proof) => b64url(await sha('room|' + proof));

/** Everything a browser needs from a key. */
export async function derive(key) {
  if (!KEY_RE.test(key)) throw new Error('bad_key');
  const proof = await proofOf(key);
  const auth = await crypto.subtle.importKey('raw', await sha('auth|' + key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  return { key, proof, room: await roomOf(proof), auth };
}

const what = (from, to, n, body) => enc.encode(`${from}|${to}|${n}|${body}`);

/** Signs one message for one browser: { n, b, m }. n grows with the clock, so a replayed message is refused. */
export async function seal(auth, from, to, n, body) {
  const m = b64url(await crypto.subtle.sign('HMAC', auth, what(from, to, n, body)));
  return { n, b: body, m };
}

/** The body of a sealed message, or null when it was not signed with this room's key, for this pair, or is old. */
export async function open(auth, from, to, sealed, lastN = 0) {
  if (!sealed || typeof sealed.b !== 'string' || typeof sealed.m !== 'string' || !Number.isSafeInteger(sealed.n) || sealed.n <= lastN) return null;
  let mac;
  try { mac = unb64url(sealed.m); } catch { return null; }
  const ok = await crypto.subtle.verify('HMAC', auth, mac, what(from, to, sealed.n, sealed.b));
  return ok ? sealed.b : null;
}

/** A counter that keeps growing across reloads: microseconds of the clock, plus one for every call within one. */
export function counter(now = () => Date.now()) {
  let last = 0;
  return () => (last = Math.max(last + 1, now() * 1000));
}
