/* What a send-files room decides, without the Workers runtime, so Node can test it. Adapted from negotium's call room
   (edge/call-room-core.mjs there). The room (transfer-room.mjs) is one Durable Object per link; the browser that made
   the link (the host) and up to four that opened it (guests) keep a WebSocket to it. It passes on what one browser tells
   another so the two can connect directly. It never sees files, names or the link's key, and keeps nothing beyond the
   last minute, in memory.

   Messages a browser sends (after its hello, see transfer-room.mjs):
     { t: 'signal', to: <session>, data }   to one other browser (data is sealed by the browsers; the room cannot read it)
     { t: 'leave' }                         gone for good, not just a dropped line
   Messages it gets:
     { t: 'welcome', epoch, you, peers: [who], replay: [message], fresh }
     { t: 'joined', peer: who } / { t: 'away', session } / { t: 'left', session }
     { t: 'signal', from, data, seq }

   Delivery holds across a dropped connection, as in negotium: each message is numbered by the clock, kept for a minute,
   and a browser that comes back says the last number it got (and the room's epoch) to get what it missed. */

export const KEEP_MS = 60_000;
export const KEEP_COUNT = 200;
/** A session description for a data channel is about 1-3 KB; sealed and wrapped, well under this. */
export const MAX_MESSAGE = 16_000;
/** One host and four guests. */
export const MAX_SOCKETS = 5;
/** Lines that have not said hello yet, on top of MAX_SOCKETS; more are closed at once. */
export const MAX_WAITING = 8;
export const RATE_LIMIT = 200;
export const RATE_WINDOW_MS = 10_000;
/** Relay credentials one room may mint: both sides share one (cached in the room for its hour), so this covers a
    room that slept and lost the cache, or stayed open for hours. */
export const MAX_RELAYS = 4;
/** Relayed bytes one room may reserve in all: two full transfers. */
export const MAX_RELAY_BYTES = 10e9;

export const CLOSE = { replaced: 4000, refused: 4401, gone: 4403, full: 4409, hostTaken: 4410, left: 1000 };

export class RoomCore {
  /** @param {() => Array<{ socket: { send(text: string): void, close(code: number, reason: string): void }, who: { session: string, host: boolean, device: string } }>} sockets */
  constructor(sockets, { now = () => Date.now(), epoch = crypto.randomUUID(), log = () => {} } = {}) {
    this.sockets = sockets;
    this.now = now;
    this.epoch = epoch;
    this.log = log;
    this.seq = 0;
    this.kept = new Map();
    this.seen = new Map();
    this.gone = new Set();
    this.rates = new Map();
  }

  hasRoom() { return this.sockets().length < MAX_SOCKETS; }

  /** A browser came in (or back), having shown the room's proof. */
  join(socket, who, { epoch = '', last = 0 } = {}) {
    if (this.gone.has(who.session)) { socket.close(CLOSE.gone, 'gone'); return false; }
    // One host per room. The same host on a new line replaces its old one below; another browser claiming it is refused.
    if (who.host && this.sockets().some((o) => o.socket !== socket && o.who.host && o.who.session !== who.session)) { socket.close(CLOSE.hostTaken, 'host taken'); return false; }
    this.seen.set(who.session, this.now());
    for (const other of this.sockets()) if (other.socket !== socket && other.who.session === who.session) other.socket.close(CLOSE.replaced, 'replaced');
    const fresh = epoch !== '' && epoch !== this.epoch;
    const replay = fresh ? [] : (this.kept.get(who.session) ?? []).filter((e) => e.seq > last).map((e) => JSON.parse(e.text));
    const peers = unique(this.sockets().filter((o) => o.who.session !== who.session).map((o) => o.who));
    socket.send(JSON.stringify({ t: 'welcome', epoch: this.epoch, you: who.session, peers, replay, fresh }));
    this.toOthers(who.session, { t: 'joined', peer: who });
    this.log('room_join', { host: who.host, peers: peers.length, replayed: replay.length, fresh });
    return true;
  }

  message(socket, who, text) {
    if (typeof text !== 'string' || text.length > MAX_MESSAGE) return;
    if (!this.withinRate(who.session)) return;
    let message;
    try { message = JSON.parse(text); } catch { return; }
    if (message?.t === 'signal' && typeof message.to === 'string' && message.to !== who.session && message.data && typeof message.data === 'object') {
      this.deliver(message.to, { t: 'signal', from: who.session, data: message.data });
    } else if (message?.t === 'leave') {
      this.kept.delete(who.session);
      this.seen.delete(who.session);
      this.gone.add(who.session);
      this.toOthers(who.session, { t: 'left', session: who.session });
      socket.close(CLOSE.left, 'left');
      this.log('room_leave', { host: who.host });
    }
  }

  closed(who, code) {
    if (!this.gone.has(who.session)) this.seen.set(who.session, this.now());
    const stillHere = this.sockets().some((o) => o.who.session === who.session);
    if (!stillHere && code !== CLOSE.left && code !== CLOSE.replaced) this.toOthers(who.session, { t: 'away', session: who.session });
    this.log('room_close', { code, host: who.host });
  }

  /** Whether `session` may ask for relay credentials now: it is here, someone else is too, and the room has some left. */
  mayRelay(session, used) {
    const here = this.sockets();
    if (!here.some((o) => o.who.session === session)) return 'not_here';
    if (unique(here.map((o) => o.who)).length < 2) return 'alone';
    if (used >= MAX_RELAYS) return 'used_up';
    return 'ok';
  }

  /** Whether `session` may reserve `bytes` more of relayed transfer, `allowed` being what the room reserved so far. */
  mayAllow(session, allowed, bytes) {
    const may = this.mayRelay(session, 0);
    if (may !== 'ok') return may;
    return allowed + bytes > MAX_RELAY_BYTES ? 'used_up' : 'ok';
  }

  deliver(session, message) {
    // Only to a browser that is here or was a minute ago: a made-up session gets nothing kept.
    if (!this.recent().has(session)) return;
    this.seq = Math.max(this.seq + 1, this.now() * 1000);
    const text = JSON.stringify({ ...message, seq: this.seq });
    const now = this.now();
    const kept = (this.kept.get(session) ?? []).filter((e) => now - e.at < KEEP_MS);
    kept.push({ seq: this.seq, text, at: now });
    this.kept.set(session, kept.slice(-KEEP_COUNT));
    for (const other of this.sockets()) {
      if (other.who.session !== session) continue;
      try { other.socket.send(text); } catch { /* closing as we speak: it gets this from what is kept */ }
    }
  }

  toOthers(session, message) {
    const text = JSON.stringify(message);
    for (const other of this.sockets()) {
      if (other.who.session === session) continue;
      try { other.socket.send(text); } catch { /* closing as we speak */ }
    }
  }

  recent() {
    const now = this.now();
    const sessions = new Set(this.sockets().map((o) => o.who.session));
    for (const [session, at] of this.seen) {
      if (now - at < KEEP_MS) sessions.add(session);
      else this.seen.delete(session);
    }
    return sessions;
  }

  withinRate(session) {
    const now = this.now();
    const rate = this.rates.get(session);
    if (!rate || now - rate.start >= RATE_WINDOW_MS) { this.rates.set(session, { start: now, count: 1 }); return true; }
    rate.count += 1;
    return rate.count <= RATE_LIMIT;
  }
}

function unique(people) {
  const seen = new Map();
  for (const who of people) seen.set(who.session, who);
  return [...seen.values()];
}
