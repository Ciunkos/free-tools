/* A send-files "Nearby" lobby at Cloudflare's edge: one Durable Object per network (transfer-door.mjs names it), holding
   a WebSocket from each page open there (nearby-core.mjs says what it does with them). A page's first message is its
   hello; until then it hears nothing, and at most MAX_WAITING such lines are kept.

   No timers and no storage: the sockets hibernate, a ping is answered without waking the lobby, and what a page said
   lives on its own socket (its attachment) and goes with it. */
import { DurableObject } from 'cloudflare:workers';
import { LobbyCore, CLOSE } from './nearby-core.mjs';
import { NearbyHello } from './transfer-schemas.mjs';

const MAX_WAITING = 8;

export class NearbyLobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.core = new LobbyCore(() => this.pages());
  }

  pages() {
    const list = [];
    for (const socket of this.ctx.getWebSockets()) {
      const who = socket.deserializeAttachment();
      if (who?.id && socket.readyState === WebSocket.OPEN) list.push({ socket, who });
    }
    return list;
  }

  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const waiting = this.ctx.getWebSockets().filter((s) => s.deserializeAttachment()?.waiting).length;
    if (waiting >= MAX_WAITING) server.close(CLOSE.crowded, 'crowded');
    else server.serializeAttachment({ waiting: true });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    const who = socket.deserializeAttachment();
    if (typeof message !== 'string' || !who) return;
    if (who.waiting) {
      let hello = null;
      try { const parsed = message.length <= 1000 ? NearbyHello.safeParse(JSON.parse(message)) : null; hello = parsed?.success ? parsed.data : null; } catch { hello = null; }
      if (!hello) { socket.close(CLOSE.refused, 'refused'); return; }
      const me = { id: hello.id, name: hello.name.trim() || '?', device: hello.device, kind: hello.kind, visible: hello.visible, sent: [] };
      socket.serializeAttachment(me);
      if (!this.core.join(socket, me)) socket.serializeAttachment({ gone: true });
      return;
    }
    if (!who.id) return;
    const next = this.core.message(socket, who, message);
    if (next) socket.serializeAttachment(next);
  }

  webSocketClose(socket) { this.gone(socket); }
  webSocketError(socket) { this.gone(socket); }

  gone(socket) {
    const who = socket.deserializeAttachment();
    socket.serializeAttachment({ gone: true });
    if (who?.id) this.core.closed(who);
  }
}
