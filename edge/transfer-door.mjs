/* The way into a send-files room (transfer-room.mjs) from the Worker:
   GET  /free-tools/send-files/signal/<room>  WebSocket, the line between browsers while they connect;
   POST /free-tools/send-files/relay/<room>   relay credentials when a direct connection failed.
   <room> is SHA-256 of the link's proof (43 base64url characters); the key itself never reaches the server.
   Kept apart from the room so it can be tested in Node. */
export const TRANSFER_PATH = /^\/free-tools\/send-files\/(signal|relay)\/([A-Za-z0-9_-]{43})$/;

export function transferRequest(request, env, action, room) {
  const plain = (text, status, headers = {}) => new Response(text, { status, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', ...headers } });
  if (action === 'signal' && request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return plain('A room is reached by WebSocket.', 426, { Upgrade: 'websocket' });
  if (action === 'relay' && request.method !== 'POST') return plain('Method not allowed', 405, { Allow: 'POST' });
  if (action === 'relay' && Number(request.headers.get('Content-Length') || 0) > 2048) return plain('Too large', 413);
  const headers = new Headers(request.headers);
  // Set here, whatever the browser sent: the room trusts only these.
  headers.set('X-Room-Id', room);
  headers.set('X-Room-Action', action);
  return env.TRANSFER_ROOM.getByName(room).fetch(new Request(request, { headers }));
}
