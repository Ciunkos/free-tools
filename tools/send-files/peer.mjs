/* send-files: the direct connection to one other browser. An RTCPeerConnection with one negotiated, ordered data
   channel (both sides create it with the same id, so neither waits for the other's).

   Over the room: perfect negotiation, ported from negotium's call-engine.ts. The ICE servers (STUN and, when the room
   has a relay, TURN) are given before the connection is made, as negotium does, so a relayed path is among the first
   candidates. The host makes the first offer: when both offer at once, Chrome rolls one back and that side may never
   gather candidates. A link that fails restarts ICE once; one that still does not come up is replaced by a new one
   (app.mjs#heal, rules in retry.mjs), from the second replacement through the relay only. Sealing and the order of
   messages are app.mjs's (one queue per peer, kept across replacements); this file sees plain descriptions and
   candidates.

   Manual mode: the same connection without a room. All candidates are gathered first and the whole description is
   passed as a code (codes.mjs), offer one way, answer back. No relay there: there is no room to vouch for it. */

export const STUN = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const GATHER_MS = 4000;
const RESTART_MS = 3000;

export function newConnection(iceServers = STUN, relayOnly = false) {
  const pc = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle', ...(relayOnly ? { iceTransportPolicy: 'relay' } : {}) });
  const channel = pc.createDataChannel('files', { negotiated: true, id: 0, ordered: true });
  return { pc, channel };
}

/** The pair in use: its path ('lan' when both are on the same network, 'direct' across the internet, or 'relay'). */
export async function pairOf(pc) {
  try {
    const stats = await pc.getStats();
    let pair = null;
    stats.forEach((s) => { if (s.type === 'transport' && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId); });
    if (!pair) stats.forEach((s) => { if (s.type === 'candidate-pair' && s.state === 'succeeded' && (s.nominated || s.selected)) pair = s; });
    if (!pair) return { path: 'unknown' };
    const local = stats.get(pair.localCandidateId), remote = stats.get(pair.remoteCandidateId);
    const types = [local?.candidateType, remote?.candidateType];
    const path = types.includes('relay') ? 'relay' : types.every((t) => t === 'host') ? 'lan' : 'direct';
    return { path, local: local?.candidateType + '/' + (local?.relayProtocol || local?.protocol), remote: remote?.candidateType + '/' + remote?.protocol, rtt: pair.currentRoundTripTime };
  } catch { return { path: 'unknown' }; }
}
export const pathOf = async (pc) => (await pairOf(pc)).path;

export class PeerLink {
  /**
   * @param {{ iceServers: RTCIceServer[], relayOnly: boolean, offerer: boolean, polite: boolean,
   *           signal: (body: object) => void, onState: (state: string, link: PeerLink) => void,
   *           log?: (text: string) => void }} o
   */
  constructor(o) {
    Object.assign(this, o);
    this.log ??= () => {};
    this.makingOffer = false;
    this.ignoreOffer = false;
    this.waiting = [];
    this.restarted = false;
    this.state = 'connecting';
    this.path = 'unknown';
    const { pc, channel } = newConnection(o.iceServers, o.relayOnly);
    this.pc = pc;
    this.channel = channel;
    this.log(`new link: ${o.relayOnly ? 'relay only' : 'any path'}, ${o.iceServers.some((s) => [s.urls].flat().some((u) => u.startsWith('turn'))) ? 'with' : 'without'} relay, ${o.offerer ? 'offers' : 'answers'}`);
    pc.onicecandidate = (e) => {
      if (e.candidate) this.log('candidate ' + (e.candidate.type || '?') + ' ' + (e.candidate.protocol || ''));
      this.signal({ candidate: e.candidate ? e.candidate.toJSON() : null });
    };
    pc.onicegatheringstatechange = () => this.log('gathering ' + pc.iceGatheringState);
    pc.oniceconnectionstatechange = () => this.log('ice ' + pc.iceConnectionState);
    pc.onnegotiationneeded = async () => {
      if (!this.offerer && !pc.remoteDescription) return;
      try {
        this.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) this.signal({ description: pc.localDescription.toJSON() });
      } catch (e) { this.log('offer failed: ' + e?.message); } finally { this.makingOffer = false; }
    };
    pc.onconnectionstatechange = () => this.watch();
  }

  /** A description or candidate from the other browser (already opened and in order). */
  async handle(data) {
    const pc = this.pc;
    if (pc.signalingState === 'closed') return;
    if (data.description && typeof data.description.type === 'string' && typeof data.description.sdp === 'string') {
      const d = data.description;
      const collision = d.type === 'offer' && (this.makingOffer || pc.signalingState !== 'stable');
      this.ignoreOffer = !this.polite && collision;
      if (this.ignoreOffer) { this.log('offer ignored (collision)'); return; }
      await pc.setRemoteDescription(d);
      for (const c of this.waiting.splice(0)) await pc.addIceCandidate(c).catch(() => undefined);
      if (d.type === 'offer') {
        await pc.setLocalDescription();
        if (pc.localDescription) this.signal({ description: pc.localDescription.toJSON() });
      }
    } else if (data.candidate !== undefined) {
      if (data.candidate === null) return;
      if (!pc.remoteDescription) { this.waiting.push(data.candidate); return; }
      try { await pc.addIceCandidate(data.candidate); } catch (e) { if (!this.ignoreOffer) this.log('candidate refused: ' + e?.message); }
    }
  }

  watch() {
    const s = this.pc.connectionState;
    this.log('connection ' + s);
    if (s === 'connected') {
      this.set('connected');
      pairOf(this.pc).then((pair) => {
        this.path = pair.path;
        this.log(`path ${pair.path} (${pair.local} → ${pair.remote}${pair.rtt !== undefined ? ', ' + Math.round(pair.rtt * 1000) + ' ms' : ''})`);
        this.set('connected');
      });
    } else if (s === 'failed') {
      this.set('reconnecting');
      if (!this.restarted) { this.restarted = true; this.pc.restartIce(); }
    } else if (s === 'disconnected') {
      this.set('reconnecting');
      setTimeout(() => { if (this.pc.connectionState === 'disconnected') this.pc.restartIce(); }, RESTART_MS);
    } else if (s === 'closed') this.set('closed');
  }

  set(state) { this.state = state; this.onState?.(state, this); }

  /** The pair in use again (ICE may move to a better one while connected): onState when its path changed. */
  async refreshPath() {
    if (this.pc.connectionState !== 'connected') return;
    const pair = await pairOf(this.pc);
    if (pair.path === 'unknown' || pair.path === this.path) return;
    this.log(`path now ${pair.path} (${pair.local} → ${pair.remote})`);
    this.path = pair.path;
    if (this.pc.connectionState === 'connected') this.set('connected');
  }

  /** Looks for a direct path while the link goes on: every path allowed, and (the offering side) a new ICE round. ICE
      keeps the relayed pair until a better one answers, so nothing in flight is lost either way. */
  tryDirect() {
    try {
      const c = this.pc.getConfiguration();
      if (c.iceTransportPolicy !== 'all') this.pc.setConfiguration({ ...c, iceTransportPolicy: 'all' });
      this.relayOnly = false;
      if (this.offerer) { this.log('looking for a direct path'); this.pc.restartIce(); }
    } catch (e) { this.log('direct path: ' + (e?.message || e)); }
  }

  close() {
    this.onState = null;
    try { this.channel.close(); } catch { /* closed */ }
    try { this.pc.close(); } catch { /* closed */ }
    this.state = 'closed';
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
