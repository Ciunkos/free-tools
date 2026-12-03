/* send-files: this browser's line to its room at the edge (edge/transfer-room.mjs), ported from negotium's
   web/src/ui/call-room.ts. One WebSocket that carries what two browsers tell each other while they connect.

   The line is kept: when it drops it is made again after a growing, jittered wait, and the room gives back what was
   missed. A line silent for too long is taken for dead. The first message is the hello with the link's proof
   (in the message, never in the address, which ends up in request logs). */

const PING_MS = 20_000;
const SILENT_MS = 45_000;
const OPEN_DEADLINE_MS = 10_000;

/** Full jitter: anything between nothing and the doubled step (negotium's domain/backoff.ts). */
export function backoff(attempt, random = Math.random, base = 500, cap = 15_000) {
  return Math.floor(random() * Math.min(cap, base * 2 ** Math.max(0, Math.min(attempt, 30))));
}

/**
 * @param {{ room: string, hello: () => object, on: { welcome?, joined?, away?, left?, signal?, line?, refused? } }} o
 *   hello() gives { proof, session, host, device }; on.line(state) gets 'connecting' | 'open' | 'reconnecting' | 'closed'.
 */
export function roomLine({ room, hello, on }) {
  let socket = null, welcomed = false, everWelcomed = false, closedForGood = false;
  let attempt = 0, epoch = '', last = 0, heardAt = Date.now(), retry, pinger;
  const outbox = [];

  const take = (m) => {
    if (m.t === 'signal') {
      if (m.seq <= last) return; // given twice: once live, once from what was kept
      last = m.seq;
      on.signal?.(m.from, m.data);
    } else if (m.t === 'joined') on.joined?.(m.peer);
    else if (m.t === 'away') on.away?.(m.session);
    else if (m.t === 'left') on.left?.(m.session);
    else if (m.t === 'welcome') {
      if (m.fresh) last = 0;
      epoch = m.epoch;
      attempt = 0;
      on.line?.('open');
      on.welcome?.(m.peers, { again: everWelcomed || m.fresh });
      for (const missed of m.replay) take(missed);
      welcomed = true;
      for (const text of outbox.splice(0)) socket?.send(text);
      everWelcomed = true;
    }
  };

  const again = (code) => {
    if (closedForGood) return;
    if (code === 4000) return; // replaced by a newer line of this same page
    if (code === 4403 || code === 4401 || code === 4410) { closedForGood = true; on.line?.('closed'); on.refused?.(code); return; }
    welcomed = false;
    on.line?.('reconnecting');
    const wait = code === 4409 ? Math.max(10_000, backoff(attempt)) : backoff(attempt);
    attempt += 1;
    retry = setTimeout(open, wait);
  };

  const open = () => {
    if (closedForGood) return;
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const line = new WebSocket(`${scheme}//${location.host}/free-tools/send-files/signal/${room}`);
    socket = line;
    welcomed = false;
    heardAt = Date.now();
    const deadline = setTimeout(() => { if (line.readyState === WebSocket.CONNECTING) drop(line, 4001); }, OPEN_DEADLINE_MS);
    line.addEventListener('open', () => {
      clearTimeout(deadline);
      line.send(JSON.stringify({ t: 'hello', ...hello(), ...(epoch ? { epoch, last } : {}) }));
    });
    line.addEventListener('message', (event) => {
      if (socket !== line) return;
      heardAt = Date.now();
      if (event.data === 'pong' || typeof event.data !== 'string') return;
      try { take(JSON.parse(event.data)); } catch { /* not something this version understands */ }
    });
    line.addEventListener('close', (event) => {
      clearTimeout(deadline);
      if (socket !== line) return;
      socket = null;
      if (closedForGood || event.code === 1000) return;
      again(event.code);
    });
  };

  const drop = (line, code) => {
    if (socket !== line) return;
    socket = null;
    try { line.close(code, 'dropped'); } catch { /* already closing */ }
    again(code);
  };

  const send = (message) => {
    const text = JSON.stringify(message);
    if (socket?.readyState === WebSocket.OPEN && welcomed) socket.send(text);
    else if (outbox.push(text) > 200) outbox.shift();
  };

  pinger = setInterval(() => {
    if (socket?.readyState !== WebSocket.OPEN) return;
    if (Date.now() - heardAt > SILENT_MS) drop(socket, 4002);
    else socket.send('ping');
  }, PING_MS);

  /* Back from the background (phones suspend pages): check the line at once instead of at the next ping. */
  const visible = () => {
    if (document.visibilityState !== 'visible' || closedForGood) return;
    if (!socket) { clearTimeout(retry); attempt = 0; open(); }
    else if (socket.readyState === WebSocket.OPEN) socket.send('ping');
  };
  document.addEventListener('visibilitychange', visible);

  const shut = (goodbye) => {
    if (goodbye && socket?.readyState === WebSocket.OPEN && !closedForGood) socket.send(JSON.stringify({ t: 'leave' }));
    closedForGood = true;
    clearTimeout(retry);
    clearInterval(pinger);
    document.removeEventListener('visibilitychange', visible);
    try { socket?.close(1000, 'left'); } catch { /* already closed */ }
    socket = null;
  };

  on.line?.('connecting');
  open();
  return { send: (to, data) => send({ t: 'signal', to, data }), leave: () => shut(true), close: () => shut(false) };
}
