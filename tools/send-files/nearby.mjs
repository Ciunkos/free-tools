/* send-files "Nearby": this page's line to the lobby of its network (edge/nearby-lobby.mjs), where pages open on the
   same Wi-Fi see each other's made-up names and pass invitations. Kept like the room's line (signal.mjs): made again
   after a growing, jittered wait when it drops, and pinged so a dead one is noticed. Everything that arrives from it is
   checked here before the page sees it. */
import * as z from './vendor/zod.js';
import { backoff } from './signal.mjs';
import { KEY_RE } from './crypto.mjs';

const PING_MS = 20_000;
const SILENT_MS = 45_000;

const id = z.string().check(z.regex(/^[A-Za-z0-9_-]{22}$/));
const Peer = z.object({ id, name: z.string().check(z.maxLength(40)), device: z.string().check(z.maxLength(60)), kind: z.oneOf(['phone', 'tablet', 'computer']) });
const Data = z.discriminatedUnion('t', [
  // An invitation: the key of a link (the receiving page opens it), what is on offer, to show before accepting.
  z.object({ t: z.literal('invite'), key: z.string().check(z.regex(KEY_RE)), title: z.string().check(z.maxLength(120)), files: z.int().check(z.gte(1)), size: z.int().check(z.gte(0)) }),
  z.object({ t: z.literal('reply'), ok: z.boolean() }),
  z.object({ t: z.literal('withdraw') })
]);
const Message = z.discriminatedUnion('t', [
  z.object({ t: z.literal('peers'), you: id, peers: z.array(Peer).check(z.maxLength(30)) }),
  z.object({ t: z.literal('joined'), peer: Peer }),
  z.object({ t: z.literal('left'), id }),
  z.object({ t: z.literal('from'), from: Peer, data: Data })
]);

/**
 * The pages nearby as devices: two tabs of one browser have the same made-up name and device, and are one device to a
 * person (as AirDrop shows a Mac once). Each keeps its pages' ids, newest first (an invitation goes to all of them);
 * `k` names the device across lists.
 */
export function byDevice(list) {
  // In the order devices came (a second tab does not move a bubble); a newer tab stands for its device.
  const out = new Map();
  for (const p of list) {
    const k = [p.name, p.device, p.kind].join('|');
    const d = out.get(k);
    if (d) { d.ids.unshift(p.id); d.id = p.id; } else out.set(k, { ...p, k, ids: [p.id] });
  }
  return [...out.values()];
}

/**
 * @param {{ me: () => { id: string, name: string, device: string, kind: string, visible: boolean },
 *           on: { peers: (list: object[]) => void, state: (s: 'open'|'reconnecting'|'crowded'|'off') => void,
 *                 message: (from: object, data: object) => void } }} o
 */
export function nearbyLine({ me, on }) {
  const peers = new Map();
  let socket = null, attempt = 0, heardAt = 0, retry, pinger, stopped = false;
  const list = () => on.peers([...peers.values()]);

  const take = (m) => {
    if (m.t === 'peers') { peers.clear(); for (const p of m.peers) peers.set(p.id, p); list(); }
    else if (m.t === 'joined') { peers.set(m.peer.id, m.peer); list(); }
    else if (m.t === 'left') { if (peers.delete(m.id)) list(); }
    else if (m.t === 'from') on.message(m.from, m.data);
  };

  const again = (code) => {
    clearInterval(pinger);
    if (stopped) return;
    peers.clear();
    list();
    if (code === 4409) { on.state('crowded'); retry = setTimeout(open, 60_000 + backoff(attempt++)); return; }
    on.state(attempt > 2 ? 'off' : 'reconnecting');
    retry = setTimeout(open, Math.max(1000, backoff(attempt++, Math.random, 1000, 30_000)));
  };

  const open = () => {
    if (stopped) return;
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let s;
    try { s = new WebSocket(`${scheme}//${location.host}/free-tools/send-files/nearby`); } catch { again(1006); return; }
    socket = s;
    heardAt = Date.now();
    s.onopen = () => {
      const m = me();
      s.send(JSON.stringify({ t: 'hello', id: m.id, name: m.name, device: m.device.slice(0, 60), kind: m.kind, visible: m.visible }));
      attempt = 0;
      on.state('open');
      pinger = setInterval(() => {
        if (Date.now() - heardAt > SILENT_MS) { try { s.close(); } catch { /* gone */ } return; }
        try { s.send('ping'); } catch { /* closing */ }
      }, PING_MS);
    };
    s.onmessage = (e) => {
      heardAt = Date.now();
      if (e.data === 'pong') return;
      let parsed;
      try { parsed = Message.safeParse(JSON.parse(e.data)); } catch { return; }
      if (parsed.success) take(parsed.data);
    };
    s.onclose = (e) => { if (socket === s) { socket = null; again(e.code); } };
  };

  const send = (text) => { if (socket?.readyState === WebSocket.OPEN) { socket.send(text); return true; } return false; };
  open();
  return {
    peers,
    /** A small message for one page here: an invitation, an answer to one. */
    to: (to, data) => send(JSON.stringify({ t: 'to', to, data })),
    update: (name, visible) => send(JSON.stringify({ t: 'update', name, visible })),
    close: () => { stopped = true; clearTimeout(retry); clearInterval(pinger); try { socket?.close(1000); } catch { /* gone */ } }
  };
}
