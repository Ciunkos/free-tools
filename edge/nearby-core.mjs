/* send-files "Nearby": what a lobby decides, without the Workers runtime, so Node can test it.

   A lobby is one Durable Object per network: pages opened from the same public address (an IPv4 address, or an IPv6
   /64) share one, as with AirDrop's "devices around you", but by network rather than radio (a web page cannot use
   Bluetooth to find other devices). Each open page that wants to be seen says who it is (a made-up name and its kind of
   device) and sees the others. One page can then pass another a short message: an invitation with a link's key, or the
   answer to one. The lobby keeps nothing: no storage, nothing after a page leaves.

   Messages a page sends:
     { t: 'hello', id, name, device, kind, visible }  first, once
     { t: 'update', name, visible }                    a new name, or seen / not seen
     { t: 'to', to, data }                             a message for one page in the lobby (data: a small object)
   Messages it gets:
     { t: 'peers', you, peers: [peer] }  /  { t: 'joined', peer }  /  { t: 'left', id }  /  { t: 'from', from, data } */

/** A home or office has a few devices; a lobby this full is a shared address (a carrier, a campus), not "nearby". */
export const MAX_DEVICES = 24;
export const MAX_MESSAGE = 4_000;
/** Messages a page may send (invitations included) in RATE_WINDOW_MS. */
export const RATE_LIMIT = 30;
export const RATE_WINDOW_MS = 60_000;
export const CLOSE = { crowded: 4409, refused: 4401, replaced: 4000 };

/** The network a request comes from: an IPv4 address as is, an IPv6 address cut to its /64 (one home network). */
export function networkOf(ip) {
  const text = String(ip || '').trim().toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) return text;
  if (!text.includes(':')) return '';
  const v4 = text.match(/^::ffff:(\d{1,3}(\.\d{1,3}){3})$/);
  if (v4) return v4[1];
  // Expand "::" so the first four groups are the real ones.
  const [head, tail = ''] = text.split('::');
  const a = head ? head.split(':') : [];
  const b = text.includes('::') ? (tail ? tail.split(':') : []) : [];
  const groups = text.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return '';
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

/** What others see of a page. */
export const peerOf = (who) => ({ id: who.id, name: who.name, device: who.device, kind: who.kind });

export class LobbyCore {
  /** @param {() => Array<{ socket, who }>} sockets the pages that said hello, with what they said */
  constructor(sockets, { now = () => Date.now() } = {}) {
    this.sockets = sockets;
    this.now = now;
  }

  /** A page said hello: it is told who else is here; the others hear of it if it wants to be seen. */
  join(socket, who) {
    const others = this.sockets().filter((o) => o.socket !== socket);
    const same = others.filter((o) => o.who.id === who.id);
    for (const o of same) try { o.socket.close(CLOSE.replaced, 'replaced'); } catch { /* gone */ }
    const rest = others.filter((o) => o.who.id !== who.id);
    if (rest.length >= MAX_DEVICES) { socket.close(CLOSE.crowded, 'crowded'); return false; }
    socket.send(JSON.stringify({ t: 'peers', you: who.id, peers: rest.filter((o) => o.who.visible).map((o) => peerOf(o.who)) }));
    if (who.visible) this.toOthers(who.id, { t: 'joined', peer: peerOf(who) });
    return true;
  }

  /** A page's message after its hello. Returns the page's new `who` when it changed (to be stored), else null. */
  message(socket, who, text) {
    if (typeof text !== 'string' || text.length > MAX_MESSAGE) return null;
    const now = this.now();
    const sent = (who.sent || []).filter((at) => now - at < RATE_WINDOW_MS);
    if (sent.length >= RATE_LIMIT) return null;
    let m;
    try { m = JSON.parse(text); } catch { return null; }
    const next = { ...who, sent: [...sent, now] };
    if (m?.t === 'update') {
      const name = typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 40) : who.name;
      const visible = typeof m.visible === 'boolean' ? m.visible : who.visible;
      next.name = name;
      next.visible = visible;
      if (visible) this.toOthers(who.id, { t: 'joined', peer: peerOf(next) });
      else if (who.visible) this.toOthers(who.id, { t: 'left', id: who.id });
    } else if (m?.t === 'to' && typeof m.to === 'string' && m.data && typeof m.data === 'object' && m.to !== who.id) {
      // Only to a page that is here; a hidden page can still be answered (it may have sent an invitation).
      const target = this.sockets().find((o) => o.who.id === m.to);
      if (target) try { target.socket.send(JSON.stringify({ t: 'from', from: peerOf(next), data: m.data })); } catch { /* closing */ }
    }
    return next;
  }

  /** A page left (or its line dropped): the others hear it is gone, unless a newer line of the same page is here. */
  closed(who) {
    if (this.sockets().some((o) => o.who.id === who.id)) return;
    if (who.visible) this.toOthers(who.id, { t: 'left', id: who.id });
  }

  toOthers(id, message) {
    const text = JSON.stringify(message);
    for (const o of this.sockets()) {
      if (o.who.id === id) continue;
      try { o.socket.send(text); } catch { /* closing as we speak */ }
    }
  }
}
