/* send-files manual mode: a whole connection offer or answer as one short code, for a QR code or copy and paste,
   when there is no server to pass it (or someone prefers none). The session description is squeezed (TCP candidates
   and duplicate lines dropped), deflated and written in base64url: a data-channel offer is about 400-700 characters.
   Codes start with "o" (offer) or "a" (answer) and a version digit. */
import { b64url, unb64url } from './crypto.mjs';

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const MAX_CODE = 6000;

/** The lines a data-channel connection needs; ICE over TCP and repeated lines only make the code longer. */
export function squeeze(sdp) {
  const seen = new Set();
  return String(sdp).split(/\r?\n/).filter((l) => l && !/^a=candidate:\S+ \d+ tcp /i.test(l) && !(l.startsWith('a=candidate') && seen.has(l)) && (seen.add(l), true)).join('\r\n') + '\r\n';
}

export async function packCode(kind, sdp) {
  if (kind !== 'o' && kind !== 'a') throw new Error('bad_kind');
  return kind + '1' + b64url(await pipe(new TextEncoder().encode(squeeze(sdp)), new CompressionStream('deflate-raw')));
}

/** { kind: 'o'|'a', sdp } from a code, a pasted link with #o=… or #a=…, or text around it; null when it is none. */
export async function unpackCode(text) {
  const m = String(text || '').trim().match(/(?:#|^|[\s=])([oa])1([A-Za-z0-9_-]{20,})/);
  if (!m || m[2].length > MAX_CODE) return null;
  try {
    const sdp = new TextDecoder().decode(await pipe(unb64url(m[2]), new DecompressionStream('deflate-raw')));
    if (!/^v=0\r?\n/.test(sdp) || sdp.length > 20000) return null;
    return { kind: m[1], sdp };
  } catch { return null; }
}
