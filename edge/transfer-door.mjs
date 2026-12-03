/* The way into a send-files room (transfer-room.mjs) from the Worker:
   GET  /free-tools/send-files/signal/<room>  WebSocket, the line between browsers while they connect;
   POST /free-tools/send-files/relay/<room>   relay credentials (asked before connecting) and relayed bytes reserved.
   <room> is SHA-256 of the link's proof (43 base64url characters); the key itself never reaches the server.
   Kept apart from the room so it can be tested in Node. */
import { networkOf } from './nearby-core.mjs';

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

/* GET /free-tools/send-files/nearby  WebSocket, the lobby of pages open on the same network (nearby-lobby.mjs). Its name
   is SHA-256 of a secret salt and the network (nearby-core.mjs#networkOf), so the name says nothing about the address. */
export const NEARBY_PATH = /^\/free-tools\/send-files\/nearby$/;

export async function nearbyRequest(request, env) {
  const plain = (text, status, headers = {}) => new Response(text, { status, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', ...headers } });
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return plain('The lobby is reached by WebSocket.', 426, { Upgrade: 'websocket' });
  // Only this site's own pages: another site must not list the devices on a visitor's network.
  let origin = '';
  try { origin = new URL(request.headers.get('Origin') || '').host; } catch { origin = ''; }
  if (origin !== new URL(request.url).host) return plain('Forbidden', 403);
  const network = networkOf(request.headers.get('CF-Connecting-IP'));
  if (!env.NEARBY_SALT || !network) return plain('Nearby is not available.', 503);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.NEARBY_SALT + '|' + network)));
  const name = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return env.NEARBY_LOBBY.getByName(name).fetch(request);
}
