/* send-files: the direct connection to one other browser. An RTCPeerConnection with one negotiated, ordered data
   channel (both sides create it with the same id, so neither waits for the other's).

   Over the room: perfect negotiation, ported from negotium's call-engine.ts (the polite side is decided by session
   order; descriptions and candidates for a peer are handled one at a time, in order; early candidates wait for their
   description). Every message is sealed with the room's auth key (crypto.mjs) and opened only if genuine.
   When the direct path fails (or nothing connects within DIRECT_MS), it asks the room once for relay credentials and
   restarts ICE with them added. A path that drops comes back by itself or after an ICE restart.

   Manual mode: the same connection without a room. All candidates are gathered first and the whole description is
   passed as a code (codes.mjs), offer one way, answer back. No relay there: there is no room to vouch for it. */
import { seal, open } from './crypto.mjs';

export const STUN = [{ urls: 'stun:stun.cloudflare.com:3478' }];
/** How long a direct connection gets before the relay is tried. */
const DIRECT_MS = 9000;
const GATHER_MS = 4000;

export function newConnection(iceServers = STUN) {
  const pc = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' });
  const channel = pc.createDataChannel('files', { negotiated: true, id: 0, ordered: true });
  return { pc, channel };
}

/** 'lan' (both on the same network), 'direct' (across the internet) or 'relay', from the pair in use. */
export async function pathOf(pc) {
  try {
    const stats = await pc.getStats();
    let pair = null;
    stats.forEach((s) => { if (s.type === 'transport' && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId); });
    if (!pair) stats.forEach((s) => { if (s.type === 'candidate-pair' && s.state === 'succeeded' && (s.nominated || s.selected)) pair = s; });
    if (!pair) return 'unknown';
    const local = stats.get(pair.localCandidateId), remote = stats.get(pair.remoteCandidateId);
    const types = [local?.candidateType, remote?.candidateType];
    if (types.includes('relay')) return 'relay';
    if (types.every((t) => t === 'host')) return 'lan';
    return 'direct';
  } catch { return 'unknown'; }
}

export class PeerLink {
  /**
   * @param {{ me: string, them: string, auth: CryptoKey, send: (to: string, data: object) => void,
   *           relay: () => Promise<RTCIceServer[] | null>, onState: (state: string, link: PeerLink) => void,
   *           next: () => number, offerer: boolean }} o
   */
  constructor(o) {
    Object.assign(this, o);
    this.polite = o.me < o.them;
    this.makingOffer = false;
    this.ignoreOffer = false;
    this.waiting = [];
    this.queue = Promise.resolve();
    this.lastN = 0;
    this.relayTried = false;
    this.state = 'connecting';
    this.path = 'unknown';
    const { pc, channel } = newConnection();
    this.pc = pc;
    this.channel = channel;
    this.startedAt = Date.now();
    pc.onicecandidate = (e) => this.signal({ candidate: e.candidate ? e.candidate.toJSON() : null });
    pc.onnegotiationneeded = async () => {
      // The first offer comes from one side only (the host): when both offer at once, Chrome rolls one back and that
      // side may never gather candidates again. Later offers (an ICE restart) can come from either side.
      if (!this.offerer && !pc.remoteDescription) return;
      try {
        this.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) await this.signal({ description: pc.localDescription.toJSON() });
      } catch { /* closed meanwhile */ } finally { this.makingOffer = false; }
    };
    pc.onconnectionstatechange = () => this.watch();
    this.timer = setTimeout(() => { if (pc.connectionState !== 'connected') this.toRelay(); }, DIRECT_MS);
  }

  async signal(body) {
    const sealed = await seal(this.auth, this.me, this.them, this.next(), JSON.stringify(body));
    this.send(this.them, sealed);
  }

  /** A sealed message from the other browser, through the room. */
  receive(sealed) {
    this.queue = this.queue.then(async () => {
      const body = await open(this.auth, this.them, this.me, sealed, this.lastN);
      if (body === null) return; // not from this room's key, or replayed
      this.lastN = sealed.n;
      let data;
      try { data = JSON.parse(body); } catch { return; }
      await this.handle(data);
    }).catch(() => undefined);
  }

  async handle(data) {
    const pc = this.pc;
    if (pc.signalingState === 'closed') return;
    if (data.description && typeof data.description.type === 'string' && typeof data.description.sdp === 'string') {
      const d = data.description;
      const collision = d.type === 'offer' && (this.makingOffer || pc.signalingState !== 'stable');
      this.ignoreOffer = !this.polite && collision;
      if (this.ignoreOffer) return;
      await pc.setRemoteDescription(d);
      for (const c of this.waiting.splice(0)) await pc.addIceCandidate(c).catch(() => undefined);
      if (d.type === 'offer') {
        await pc.setLocalDescription();
        if (pc.localDescription) await this.signal({ description: pc.localDescription.toJSON() });
      }
    } else if (data.candidate !== undefined) {
      if (data.candidate === null) return;
      if (!pc.remoteDescription) { this.waiting.push(data.candidate); return; }
      try { await pc.addIceCandidate(data.candidate); } catch (e) { if (!this.ignoreOffer) throw e; }
    }
  }

  watch() {
    const s = this.pc.connectionState;
    if (s === 'connected') {
      clearTimeout(this.timer);
      this.set('connected');
      pathOf(this.pc).then((p) => { this.path = p; this.set('connected'); });
    } else if (s === 'failed') {
      if (!this.relayTried) this.toRelay();
      else { this.pc.restartIce(); this.set('reconnecting'); }
    } else if (s === 'disconnected') {
      this.set('reconnecting');
      setTimeout(() => { if (this.pc.connectionState === 'disconnected') this.pc.restartIce(); }, 3000);
    } else if (s === 'closed') this.set('closed');
  }

  /** Once per connection: relay credentials from the room, then an ICE restart that can use them. */
  async toRelay() {
    if (this.relayTried || this.pc.connectionState === 'closed') return;
    this.relayTried = true;
    this.set('relaying');
    const servers = await this.relay().catch(() => null);
    if (!servers || this.pc.connectionState === 'closed' || this.pc.connectionState === 'connected') {
      if (!servers && this.pc.connectionState !== 'connected') this.set('no-relay');
      return;
    }
    try { this.pc.setConfiguration({ ...this.pc.getConfiguration(), iceServers: servers }); } catch { /* keep what we had */ }
    this.pc.restartIce();
  }

  set(state) { this.state = state; this.onState?.(state, this); }

  close() {
    clearTimeout(this.timer);
    try { this.channel.close(); } catch { /* closed */ }
    try { this.pc.close(); } catch { /* closed */ }
    this.set('closed');
  }
}

/* ---------- manual mode ---------- */

function gathered(pc) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((ok) => {
    const done = () => { if (pc.iceGatheringState === 'complete') { pc.removeEventListener('icegatheringstatechange', done); ok(); } };
    pc.addEventListener('icegatheringstatechange', done);
    setTimeout(ok, GATHER_MS); // enough candidates by then; a slow STUN server should not hold the code back
  });
}

/** The offering side: a connection and its offer, with every candidate in it. */
export async function manualOffer() {
  const { pc, channel } = newConnection();
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  return { pc, channel, sdp: pc.localDescription.sdp };
}

/** The answering side, from the offer it was given. */
export async function manualAnswer(offerSdp) {
  const { pc, channel } = newConnection();
  await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  return { pc, channel, sdp: pc.localDescription.sdp };
}

export const applyAnswer = (pc, answerSdp) => pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
