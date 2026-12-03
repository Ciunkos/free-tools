/* A send-files room at Cloudflare's edge: one Durable Object per link, holding a WebSocket from each browser in it
   (transfer-room-core.mjs says what it does with them), and handing out relay credentials (turn.mjs) to its browsers.
   A browser's first message is its hello with the link's proof; the room checks SHA-256 of the proof against its own
   name, so knowing the room's name (in request logs) is not enough to get in. Until then a line hears nothing.

   No timers and no storage: the sockets hibernate, so a quiet room is not in memory and costs nothing, and a ping is
   answered without waking it. A line that never says hello is not timed out (a timer would keep the room awake); it
   is not counted, and at most MAX_WAITING such lines are kept. The relay count lives on the host's socket and goes
   with it. */
import { DurableObject } from 'cloudflare:workers';
import { CLOSE, MAX_WAITING, RoomCore } from './transfer-room-core.mjs';
import { Hello, RelayAsk } from './transfer-schemas.mjs';
import { mintRelay, RELAY_MAX_BYTES } from './turn.mjs';
import { roomOf } from '../tools/send-files/crypto.mjs';
import { budgetResponse, isBudgetError } from '../cloud-budget.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export class TransferRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    // Counts and codes only: no session ids, devices or anything a browser said.
    this.core = new RoomCore(() => this.connected(), { log: (event, fields) => console.log(JSON.stringify({ event, ...fields })) });
  }

  connected() {
    const sockets = [];
    for (const socket of this.ctx.getWebSockets()) {
      const who = socket.deserializeAttachment();
      if (who?.session && socket.readyState === WebSocket.OPEN) sockets.push({ socket, who });
    }
    return sockets;
  }

  async fetch(request) {
    const room = request.headers.get('X-Room-Id') ?? '';
    if (request.headers.get('X-Room-Action') === 'relay') return this.relay(request, room);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const waiting = this.ctx.getWebSockets().filter((s) => s.deserializeAttachment()?.waiting).length;
    if (!this.core.hasRoom() || waiting >= MAX_WAITING) server.close(CLOSE.full, 'full');
    else server.serializeAttachment({ waiting: true, room });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    const who = socket.deserializeAttachment();
    if (typeof message !== 'string' || !who) return;
    if (who.waiting) return this.hello(socket, who.room, message);
    this.core.message(socket, who, message);
  }

  async hello(socket, room, text) {
    let hello = null;
    try { const parsed = Hello.safeParse(JSON.parse(text)); hello = parsed.success ? parsed.data : null; } catch { hello = null; }
    if (!hello || (await roomOf(hello.proof)) !== room) { socket.close(CLOSE.refused, 'refused'); return; }
    // A host back on a new line keeps the room's relay count from its old one (closed by join just below).
    const relays = hello.host ? this.ctx.getWebSockets().map((s) => s.deserializeAttachment()).filter((w) => w?.host && w.session === hello.session).reduce((n, w) => Math.max(n, w.relays || 0), 0) : 0;
    socket.serializeAttachment({ session: hello.session, host: hello.host, device: hello.device, relays });
    this.core.join(socket, { session: hello.session, host: hello.host, device: hello.device }, { epoch: hello.epoch ?? '', last: hello.last ?? 0 });
  }

  webSocketClose(socket, code) {
    const who = socket.deserializeAttachment();
    if (who?.session) this.core.closed(who, code);
  }

  webSocketError(socket) {
    const who = socket.deserializeAttachment();
    if (who?.session) this.core.closed(who, 1006);
  }

  /** Relay credentials for a browser in this room, while the other one is here too, at most twice per room. */
  async relay(request, room) {
    let ask = null;
    try {
      const text = await request.text();
      const parsed = text.length <= 2048 ? RelayAsk.safeParse(JSON.parse(text)) : null;
      ask = parsed?.success ? parsed.data : null;
    } catch { ask = null; }
    if (!ask || (await roomOf(ask.proof)) !== room) return json({ ok: false, reason: 'refused' }, 403);
    const host = this.ctx.getWebSockets().find((s) => s.readyState === WebSocket.OPEN && s.deserializeAttachment()?.host);
    const used = host?.deserializeAttachment()?.relays ?? 0;
    const may = host ? this.core.mayRelay(ask.session, used) : 'alone';
    if (may !== 'ok') return json({ ok: false, reason: may }, 409);
    if (!this.env.TURN_KEY_ID || !this.env.TURN_KEY_TOKEN) return json({ ok: false, reason: 'no_relay' }, 503);
    if (ask.bytes > RELAY_MAX_BYTES) return json({ ok: false, reason: 'too_big' }, 413);
    // Counted before the provider is asked, so two asks at once cannot both slip under the limit.
    const w = host.deserializeAttachment();
    host.serializeAttachment({ ...w, relays: used + 1 });
    this.core.log('room_relay', { n: used + 1 });
    try {
      const out = await mintRelay(this.env, ask.bytes);
      return json(out, out.ok ? 200 : out.reason === 'too_big' ? 413 : 503);
    } catch (e) {
      if (isBudgetError(e)) return budgetResponse(e, request);
      throw e;
    }
  }
}
