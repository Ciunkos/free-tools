/* Send files: the page. Pick files (or choose to receive), get a link and QR code, connect browser to browser, preview,
   accept, watch it move, save. Every name, path and thumbnail from the other side is shown as text or a checked data:
   image, never as HTML. Analytics get buckets only (protocol.countBucket/sizeBucket), never names or sizes. */
import { $, track, reportError, strings, toast, copy } from '../kit.mjs';
import { derive, randomId, counter, seal, open, KEY_RE } from './crypto.mjs';
import { roomLine } from './signal.mjs';
import { PeerLink, STUN, manualOffer, manualAnswer, applyAnswer, pathOf } from './peer.mjs';
import { pauseBefore, throughRelayOnly, shouldStartOver, MAX_TRIES, lookForDirect, STALL_MS, DIRECT_TRIES } from './retry.mjs';
import { wire, Outbox, Inbox, whyOf } from './transfer.mjs';
import { readControl, decodeFrame, RelayServers, buildManifest, manifestCollector, manifestParts, packManifest, toRanges, fileKind, extOf, formatBytes, describeDevice, countBucket, sizeBucket, VERSION } from './protocol.mjs';
import { fromInput, fromDrop, fromPaste, withoutClutter, titleOf, thumbnails } from './pick.mjs';
import { can, pickFolder, folderSink, earlierCopy, pickZipFile, zipSink, pickSaveFile, fileSink, memorySink, downloadAll } from './save.mjs';
import { packCode, unpackCode } from './codes.mjs';
import { fileIcon, folderIcon, GLYPH } from './icons.mjs';
import { nearbyLine, byDevice } from './nearby.mjs';

const U = strings();
const lang = U.lang === 'pl' ? 'pl' : 'en';
const RELAY_MAX = 5e9;
const MEMORY_WARN = 1.5e9;
/** This page's build (the ?v= it was loaded with): two pages of different builds may not know each other's messages. */
const BUILD = (() => { try { return new URL(import.meta.url).searchParams.get('v') || ''; } catch { return ''; } })();
/** A file moved, deleted or changed after it was picked: the person's doing, said on the card; not reported as a bug. */
const EXPECTED_READ = new Set(['NotFoundError', 'NotReadableError']);
/** From this size one file is saved to a picked file by default rather than downloaded. */
const SAVE_TO_AT = 200e6;
const ME = describeDevice(navigator.userAgent, navigator.maxTouchPoints);
const touch = matchMedia('(pointer: coarse)').matches;
const rules = new Intl.PluralRules(lang === 'pl' ? 'pl-PL' : 'en-US');
const num = new Intl.NumberFormat(lang === 'pl' ? 'pl-PL' : 'en-US');
const say = (tpl, vars = {}) => String(tpl).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
const count = (forms, n) => say(forms[rules.select(n)] ?? forms.other, { n: num.format(n) });
const size = (n) => formatBytes(n, lang);
const next = counter();
const base = location.origin + location.pathname;
const query = new URLSearchParams(location.search);
/** ?relay=1: through the relay only, from the first try (to test it); ?debug: the connection's log on the page. */
/** ?relay=1: through the relay only, all along. ?relay=first: the first link only (then it looks for a direct path). */
const RELAY_FIRST = query.get('relay') === 'first';
const FORCE_RELAY = query.has('relay') && !RELAY_FIRST;
const DEBUG = query.has('debug');

/** DOM without HTML strings: text is always text. `html` only ever takes this file's own SVG icons. */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
function btn(label, icon, onclick, cls = 'btn btn-sm') {
  const b = h('button', { type: 'button', class: cls, onclick });
  if (icon) b.insertAdjacentHTML('afterbegin', icon);
  b.append(h('span', { text: label }));
  return b;
}

function duration(s) {
  if (!Number.isFinite(s) || s < 0) return '';
  if (s < 60) return Math.max(1, Math.round(s)) + ' s';
  if (s < 600) { const m = Math.floor(s / 60), r = Math.round(s % 60); return r ? `${m} min ${r} s` : `${m} min`; }
  if (s < 3600) return Math.round(s / 60) + ' min';
  return Math.floor(s / 3600) + ' h ' + Math.round((s % 3600) / 60) + ' min';
}

/* ---------- state ---------- */

const S = {
  role: null, // 'host' | 'guest' | 'manual'
  hostMode: 'send',
  d: null,
  me: randomId(16),
  line: null,
  lineState: 'idle',
  refused: null,
  offer: null, // { manifest, files, thumbs, picked }
  peers: new Map(),
  hostSeen: false,
  hostAway: false
};
const els = {
  sf: $('#sf'), home: $('#sf-home'), session: $('#sf-session'), connect: $('#sf-connect'), qr: $('#sf-qr'), url: $('#sf-url'),
  status: $('#sf-status'), peers: $('#sf-peers'), out: $('#sf-out'), in: $('#sf-in'), pickbar: $('#sf-pickbar'), pickbarH: $('#sf-pickbar-h'),
  manual: $('#sf-manual-panel'), more: $('#sf-more')
};
els.more.addEventListener('click', () => { S.moreOpen = true; render(); els.connect.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); $('#sf-copy').focus({ preventScroll: true }); });

function show(state) {
  els.sf.dataset.state = state;
  els.home.hidden = state !== 'home';
  els.session.hidden = state !== 'session';
  els.manual.hidden = state !== 'manual';
  if (state !== 'home') els.sf.scrollIntoView({ block: 'start' });
  renderNearby();
}

/* ---------- QR codes ---------- */

async function qrInto(el, text, ecc = 'M') {
  const { qrcode } = await import('./vendor/qr.js');
  const q = qrcode(0, ecc);
  q.addData(text);
  q.make();
  el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 3, scalable: true });
}

/* ---------- the room ---------- */

async function startHost(mode) {
  S.role = 'host';
  S.hostMode = mode;
  const key = randomId();
  S.key = key;
  S.d = await derive(key);
  const url = base + '#k=' + key;
  els.url.value = url;
  els.connect.hidden = false;
  $('#sf-connect-h').textContent = mode === 'receive' ? U.openOtherReceive : U.openOther;
  $('#sf-connect-sub').textContent = mode === 'receive' ? U.openSubReceive : U.openSub;
  $('#sf-share').hidden = !(navigator.share && touch);
  await qrInto(els.qr, url);
  show('session');
  openLine(true);
  track('xfer_session', { role: 'host', mode });
  render();
  renderNearby();
  hidePick();
  if (mode === 'receive') $('#sf-connect-h').focus({ preventScroll: true });
  if (NEAR.target && mode === 'send') { invite(NEAR.target); NEAR.target = null; }
}

async function startGuest(key) {
  S.role = 'guest';
  try { S.d = await derive(key); } catch { S.refused = 'bad'; show('session'); render(); return; }
  show('session');
  openLine(false);
  track('xfer_session', { role: 'guest' });
  setTimeout(() => { if (!S.hostSeen) { S.hostAway = true; render(); } }, 12000);
  render();
}

function openLine(host) {
  S.line = roomLine({
    room: S.d.room,
    hello: () => ({ proof: S.d.proof, session: S.me, host, device: ME.label }),
    on: {
      welcome: (peers) => { for (const who of peers) consider(who); render(); },
      joined: (who) => { consider(who); render(); },
      away: (session) => { debugAll('room: ' + session.slice(0, 4) + ' away'); const p = S.peers.get(session); if (p) { p.here = false; p.awaySince = Date.now(); render(); for (const ms of [GONE_MS, AWAY_MS]) setTimeout(render, ms + 100); } },
      left: (session) => { debugAll('room: ' + session.slice(0, 4) + ' left'); const p = S.peers.get(session); if (p) gone(p); },
      signal: (from, data) => {
        let p = S.peers.get(from);
        if (!p && S.role === 'host') p = addPeer({ session: from, device: '', host: false });
        if (p) receiveSignal(p, data);
      },
      line: (state) => { S.lineState = state; debugAll('room ' + state); render(); },
      refused: (code) => { S.refused = code === 4410 ? 'taken' : 'bad'; render(); }
    }
  });
}

/** The room says this page left for good (it closed, or said goodbye): what was under way with it stops. */
function gone(p) {
  p.here = false;
  p.left = true;
  for (const o of p.outs.values()) if (['offered', 'sending', 'paused'].includes(o.box.state)) o.box.cancel();
  for (const inc of p.ins.values()) if (inc.inbox?.state === 'receiving') { inc.byOther = true; inc.inbox.cancel(); }
  try { p.link?.close(); } catch { /* closed */ }
  p.open = false;
  render();
}

/** The host connects to every guest; a guest only to the host. */
function consider(who) {
  if (S.role === 'host' ? who.host : !who.host) return;
  if (who.host) { S.hostSeen = true; S.hostAway = false; }
  const p = S.peers.get(who.session);
  if (p) { p.here = true; p.awaySince = 0; p.device ||= who.device; return; }
  addPeer(who);
}

function newPeer(session, device) {
  return {
    session, device: device || '', kind: 'computer', here: true, open: false, state: 'connecting', path: 'unknown',
    outs: new Map(), ins: new Map(), collector: manifestCollector(), active: null, link: null, w: null,
    // The connection's tries: `tries` in all, `fails` in a row since it last worked (they decide relay only, retry.mjs).
    tries: 0, fails: 0, since: Date.now(), pause: pauseBefore(0),
    // A relayed link looking for a direct path: when it came up, how often it looked, and whether direct is given up.
    upAt: 0, directTries: 0, noDirect: false, moved: null,
    // Sealed messages in order, both ways, kept across new links; lastN refuses a replayed one.
    lastN: 0, sendQ: Promise.resolve(), recvQ: Promise.resolve(), ready: Promise.resolve()
  };
}

function addPeer(who) {
  const p = newPeer(who.session, who.device);
  S.peers.set(p.session, p);
  p.ready = build(p);
  return p;
}

/** A new link to `p`, with the ICE servers asked of the room first. The old one (if any) is already closed. */
async function build(p) {
  // Only the newest build makes a link: a start-over during the wait for servers replaces this one.
  const gen = (p.gen = (p.gen || 0) + 1), tries = p.tries;
  const ice = await iceServers();
  if (gen !== p.gen || p.left || S.peers.get(p.session) !== p) return;
  p.relay = ice.relay;
  // The side that started over said which kind of link (so both make the same); else the rule, by failures in a row.
  const relayOnly = FORCE_RELAY || (RELAY_FIRST && p.tries === 0) || Boolean(ice.relay && (p.noDirect || (p.nextRelayOnly ?? throughRelayOnly(p.fails, ice.relay))));
  p.nextRelayOnly = undefined;
  const link = new PeerLink({
    iceServers: ice.servers, relayOnly,
    offerer: S.role === 'host', polite: S.me < p.session,
    // Every message says which try it belongs to, so the other side drops what an old link of ours still sends.
    signal: (body) => sendSignal(p, { ...body, g: tries }),
    log: DEBUG ? (text) => debug(p, text) : null,
    onState: (state, l) => {
      if (l !== p.link) return;
      const was = p.path;
      p.state = state;
      p.path = l.path;
      if (state === 'connected') {
        p.fails = 0;
        if (!p.upAt) { p.upAt = Date.now(); p.directTries = 0; p.directAt = 0; }
        if (l.path === 'relay' && !p.relayTracked) { p.relayTracked = true; track('xfer_relay_used'); }
        // Off the relay mid-transfer: watched for a while, in case the direct path only half works (heal).
        if (was === 'relay' && l.path !== 'relay' && l.path !== 'unknown') { p.moved = { at: Date.now(), progress: progressOf(p), still: Date.now() }; track('xfer_direct_found', { path: l.path, tries: p.directTries }); }
      } else p.upAt = 0;
      render();
    }
  });
  p.link = link;
  p.since = Date.now();
  p.pause = pauseBefore(p.fails);
  attach(p, link.channel);
  render();
}

/** Starts the connection to `p` over: try number `tries`. `tell` says so to the other side first, so it does too. */
function rebuild(p, tries, tell, relayOnly = throughRelayOnly(p.fails, p.relay)) {
  debug(p, `start over, try ${tries}${relayOnly ? ', relay only' : ''}`);
  p.tries = tries;
  p.upAt = 0;
  p.directAt = 0;
  p.moved = null;
  // A new link starts with no known path: only a move of this link off the relay is watched (heal's stall guard).
  p.path = 'unknown';
  // Given up on direct paths with this device: the other side hears it too, so it stops asking for them.
  if (tell) { p.nextRelayOnly = relayOnly; sendSignal(p, { reset: tries, r: relayOnly, ...(p.noDirect ? { nd: true } : {}) }); }
  p.link?.close();
  p.link = null;
  p.open = false;
  p.state = 'retrying';
  p.ready = build(p);
  render();
}

function sendSignal(p, body) {
  p.sendQ = p.sendQ.then(async () => S.line?.send(p.session, await seal(S.d.auth, S.me, p.session, next(), JSON.stringify(body)))).catch(() => {});
}

function receiveSignal(p, sealed) {
  p.recvQ = p.recvQ.then(async () => {
    const body = await open(S.d.auth, p.session, S.me, sealed, p.lastN);
    if (body === null) return; // not from this room's key, or replayed
    p.lastN = sealed.n;
    let data;
    try { data = JSON.parse(body); } catch { return; }
    if (Number.isSafeInteger(data.reset)) { if (data.reset > p.tries) { p.nextRelayOnly = data.r === true; if (data.nd === true) p.noDirect = true; rebuild(p, data.reset, false); } return; }
    // From an older try of the other side: stale. From a newer one: it started over without us hearing it, so do too.
    const g = Number.isSafeInteger(data.g) ? data.g : 0;
    if (g < p.tries) { debug(p, 'dropped a message of try ' + g); return; }
    if (g > p.tries) rebuild(p, g, false);
    await p.ready;
    // The other side looks for a direct path on a relayed link: this side allows every path too, then answers its offer.
    if (data.direct === true) { if (!FORCE_RELAY && !p.noDirect) p.link?.tryDirect(); return; }
    await p.link?.handle(data);
  }).catch((e) => debug(p, 'signal: ' + (e?.message || e)));
}

/* A link that has not come up (or went down) within its pause is replaced; negotium's call-retry rules (retry.mjs). */
function heal() {
  if (S.role !== 'host' && S.role !== 'guest') return;
  const now = Date.now();
  for (const p of S.peers.values()) {
    if (p.left || !p.link) continue;
    const up = p.open && p.link.pc.connectionState === 'connected';
    if (up) { p.since = now; direct(p, now); continue; }
    // Nothing can be done now (the other side is away, our line is down): the clock starts again.
    if (!p.here || S.lineState !== 'open') { p.since = now; continue; }
    if (shouldStartOver({ connected: false, since: p.since, now, pause: p.pause, tries: p.fails, polite: p.link.polite })) {
      p.fails += 1;
      rebuild(p, p.tries + 1, true);
    }
  }
}
setInterval(heal, 2000);

/** Bytes `p` has acknowledged so far: what a stalled link does not change. The sending side judges (its state is
    'paused' while either side pauses); it tells the other when it starts over. */
const progressOf = (p) => [...p.outs.values()].reduce((n, o) => n + (o.box.acked || 0), 0);
const movingWith = (p) => [...p.outs.values()].some((o) => o.box.state === 'sending');

/** On an up link: the path in use (ICE may have moved), a relayed one looking for a direct path now and then (the
    offering side asks; both then allow every path), and one moved off the relay that carries nothing going back. */
function direct(p, now) {
  if (now - (p.pathAt || 0) >= 4000) { p.pathAt = now; p.link.refreshPath(); }
  if (p.moved && p.path !== 'relay') {
    const got = progressOf(p);
    if (got !== p.moved.progress || !movingWith(p)) { p.moved.progress = got; p.moved.still = now; }
    else if (now - p.moved.still > STALL_MS) {
      debug(p, 'the direct path carries nothing: back to the relay');
      track('xfer_direct_stalled', { path: p.path });
      p.noDirect = true;
      rebuild(p, p.tries + 1, true, true);
      return;
    }
    if (now - p.moved.at > 5 * STALL_MS) p.moved = null;
  }
  if (S.role !== 'host' || FORCE_RELAY || p.noDirect || !p.upAt) return;
  if (!lookForDirect({ relayed: p.path === 'relay', since: p.directAt || p.upAt, now, tries: p.directTries })) return;
  p.directTries += 1;
  p.directAt = now;
  debug(p, `looking for a direct path (${p.directTries})`);
  sendSignal(p, { direct: true, g: p.tries });
  p.link.tryDirect();
}

function tryAgain() {
  for (const p of S.peers.values()) if (!p.left && p.fails >= MAX_TRIES) { p.fails = 0; rebuild(p, p.tries + 1, true); }
}

/* ---------- the relay ---------- */

const relayUrl = () => '/free-tools/send-files/relay/' + S.d.room;
async function askRoom(body) {
  const res = await fetch(relayUrl(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proof: S.d.proof, session: S.me, ...body }), signal: AbortSignal.timeout(8000) });
  const answer = await res.json().catch(() => ({}));
  return { status: res.status, answer };
}

/** STUN and (when the room has a relay) TURN, kept until shortly before they expire; STUN alone when there is none. */
async function iceServers() {
  if (S.ice && S.ice.until - Date.now() > 5 * 60_000) return S.ice;
  S.iceAsk ??= (async () => {
    try {
      const { status, answer } = await askRoom({});
      if (status === 429) S.relayBudget = answer.odnowienie ? new Date(answer.odnowienie) : true;
      const parsed = RelayServers.safeParse(answer);
      if (parsed.success) { S.ice = { servers: parsed.data.iceServers, relay: true, until: parsed.data.expires }; return S.ice; }
      debugAll(`relay servers: ${status} ${answer.reason || ''}`);
    } catch (e) { debugAll('relay servers: ' + (e?.message || e)); }
    return { servers: STUN, relay: false, until: 0 };
  })().finally(() => { S.iceAsk = null; });
  return S.iceAsk;
}

/** Before a transfer goes through the relay: its bytes are reserved (the room refuses past the budget). */
async function allowRelay(bytes) {
  try {
    const { status, answer } = await askRoom({ allow: bytes });
    if (answer.ok) return { ok: true };
    if (status === 429) return { ok: false, why: 'relay_budget', when: answer.odnowienie || null };
    return { ok: false, why: status === 409 && answer.reason === 'used_up' ? 'relay_limit' : 'relay_budget' };
  } catch { return { ok: false, why: 'relay_budget' }; }
}

/* ---------- the connection log (?debug) ---------- */

const log = [];
function debug(p, text) {
  if (!DEBUG) return;
  log.push(((performance.now() / 1000).toFixed(1) + 's').padStart(7) + ' ' + (p ? p.session.slice(0, 4) : '----') + ' ' + text);
  if (log.length > 300) log.splice(0, log.length - 300);
  let pre = $('#sf-debug');
  if (!pre) { pre = h('pre', { id: 'sf-debug', class: 'sf-debug' }); els.session.append(h('details', { class: 'sf-debug-box', open: true }, h('summary', { text: 'Connection log' }), pre)); }
  pre.textContent = log.join('\n');
}
const debugAll = (text) => debug(null, text);

/* ---------- a connection's messages ---------- */

function attach(p, channel) {
  const w = wire(channel);
  p.w = w;
  const current = () => p.w === w;
  const opened = () => {
    if (!current()) return;
    p.open = true;
    p.w.json({ t: 'hello', v: VERSION, build: BUILD, device: ME.label, name: myName(), kind: ME.kind, ...(S.role === 'host' ? { mode: S.hostMode } : {}) });
    // After a reconnection: what was on offer or under way is announced again; the receiver resumes from where it was.
    for (const o of p.outs.values()) if (['offered', 'sending', 'paused'].includes(o.box.state)) o.box.announce(p.w);
    offerTo(p);
    render();
  };
  if (channel.readyState === 'open') opened(); else channel.addEventListener('open', opened);
  channel.addEventListener('close', () => { if (current()) { p.open = false; render(); } });
  channel.addEventListener('message', (e) => { if (current()) onMessage(p, e.data); });
}

function onMessage(p, data) {
  if (typeof data !== 'string') {
    const f = decodeFrame(data);
    if (f && p.active) p.active.frame(f, p.w);
    return;
  }
  const m = readControl(data);
  if (!m) return;
  const out = 'id' in m ? p.outs.get(m.id) : null;
  const inc = 'id' in m ? p.ins.get(m.id) : null;
  switch (m.t) {
    case 'hello': p.device = m.device || p.device; p.name = m.name?.trim() || p.name; p.kind = m.kind; p.mode = m.mode; if (m.build && BUILD && m.build !== BUILD) checkStale(); break;
    case 'summary': if (!inc) p.coming = m; break;
    case 'manifest': {
      const whole = p.collector.add(m);
      if (whole) whole.then((man) => { if (man) incoming(p, man); else p.badList = true; render(); });
      break;
    }
    case 'thumb':
      // A thumbnail can arrive while its list is still being unpacked: it waits for the card.
      if (inc) inc.thumbs.set(m.entry, m.data);
      else { p.early ??= new Map(); if (!p.early.has(m.id)) p.early.set(m.id, new Map()); if (p.early.get(m.id).size < 24) p.early.get(m.id).set(m.entry, m.data); }
      break;
    case 'accept': if (out) startSending(p, out, m); break;
    case 'ack': out?.box.ack(m.bytes); return;
    case 'done': inc?.inbox?.done(p.w); return;
    case 'skip': inc?.inbox?.leaveOut(m.entry, m.why); return;
    case 'saved': if (out) { out.box.saved(); track('xfer_done', { side: 'sender', kind: p.path }); } break;
    case 'decline': out?.box.set('declined'); break;
    case 'pause': out?.box.pause(); if (inc) inc.pausedByOther = true; break;
    case 'resume': out?.box.resume(); if (inc) inc.pausedByOther = false; break;
    case 'cancel':
      if (out && !['saved', 'canceled'].includes(out.box.state)) {
        out.byOther = true; out.why = m.why; out.box.cancel();
        // They could not write it (a full disk, a folder gone): the offer stands, they can pick another place.
        if (WRITE_WHYS.includes(m.why)) { out.couldNotSave = m.why; out.box.set('offered'); }
      }
      if (inc) { inc.byOther = true; inc.why = m.why; if (inc.inbox) inc.inbox.cancel(); else inc.withdrawn = true; }
      break;
    case 'withdraw': if (inc && !inc.inbox) inc.withdrawn = true; if (p.coming?.id === m.id) p.coming = null; break;
  }
  render();
}

/* ---------- sending ---------- */

function setOffer(picked) {
  const list = $('#sf-clutter').checked ? withoutClutter(picked) : picked;
  if (!list.length) { toast(U.nothing); return; }
  // Loose files are named by what they are: "6 photos", "2 videos", "3 files".
  const kinds = new Set(list.map((x) => fileKind(x.path, x.file.type)));
  const loose = kinds.size === 1 && kinds.has('image') ? U.photos : kinds.size === 1 && kinds.has('video') ? U.videos : U.files;
  const manifest = buildManifest(list, randomId(16), titleOf(list) || count(loose, list.length));
  const old = S.offer;
  S.offer = { manifest, files: list.map((x) => x.file), thumbs: [], picked: list, parts: null };
  for (const p of S.peers.values()) {
    const o = old && p.outs.get(old.manifest.id);
    if (o && o.box.state === 'offered') { p.w?.json({ t: 'withdraw', id: old.manifest.id }); p.outs.delete(old.manifest.id); }
  }
  // Offered once the list is packed (deflated: a big folder's list is ten times smaller); as it is where that fails.
  packManifest(manifest).catch(() => manifestParts(manifest)).then((parts) => {
    if (S.offer?.manifest.id !== manifest.id) return;
    S.offer.parts = parts;
    for (const p of S.peers.values()) if (p.open) offerTo(p);
  });
  track('xfer_picked', { files: countBucket(list.length), size: sizeBucket(manifest.total) });
  thumbnails(list).then((thumbs) => {
    if (S.offer?.manifest.id !== manifest.id) return;
    S.offer.thumbs = thumbs;
    for (const p of S.peers.values()) {
      const o = p.outs.get(manifest.id);
      if (!o || !p.open) continue;
      o.box.thumbs = thumbs;
      if (o.box.state === 'offered') for (const t of thumbs) p.w.json({ t: 'thumb', id: manifest.id, entry: t.entry, data: t.data });
    }
    render();
  });
  render();
}

function offerTo(p) {
  if (!S.offer?.parts || !p.open || p.outs.has(S.offer.manifest.id)) return;
  const box = new Outbox(S.offer, { onProgress: schedule, onState: (state, o) => {
    if (state === 'saved') announce(say(U.sentTo, { device: who(p) || U.otherDevice }));
    if (state === 'failed') { track('xfer_failed', { side: 'sender', why: 'read', error: o.error?.cause?.name || 'Error' }); const c = o.error?.cause || o.error; if (!EXPECTED_READ.has(c?.name)) reportError(c, { tool: 'send-files', where: 'read', ext: o.error?.path ? extOf(o.error.path) : '' }); }
    render();
  } });
  box.thumbs = S.offer.thumbs;
  p.outs.set(S.offer.manifest.id, { box, peer: p, samples: [] });
  box.announce(p.w);
}

async function startSending(p, out, accept) {
  const stop = (why, extra = {}) => { p.w.json({ t: 'cancel', id: out.box.manifest.id, why }); Object.assign(out, { why }, extra); out.box.set('canceled'); };
  // The path now, not when it connected: a link started over may have moved to the relay.
  if (p.link) p.path = await pathOf(p.link.pc);
  if (p.path === 'relay') {
    const total = out.box.manifest.total;
    if (total > RELAY_MAX) { stop('too_big_for_relay', { tooBig: true }); return; }
    // Nothing but empty files: nothing to reserve (the room takes at least one byte).
    if (!out.allowed && total > 0) {
      const allowed = await allowRelay(total);
      if (!allowed.ok) { stop(allowed.why, { when: allowed.when }); return; }
      out.allowed = true;
    }
  }
  if (['canceled', 'saved'].includes(out.box.state)) return;
  out.samples = [];
  out.startedAt = Date.now();
  out.couldNotSave = null; out.byOther = false; out.why = null;
  out.box.accept(p.w, accept);
  track('xfer_started', { files: countBucket(out.box.manifest.entries.length), size: sizeBucket(out.box.manifest.total), kind: p.path });
}

/* ---------- receiving ---------- */

function incoming(p, man) {
  const inc = p.ins.get(man.id);
  if (inc?.inbox?.state === 'receiving') { p.w.json(inc.inbox.resumeMessage()); return; }
  if (inc) return;
  const files = man.entries.length;
  // One big file is written to disk as it arrives where a browser can (a download is held in memory until the end).
  const mode = files === 1 ? (can.pickFile() && !touch && man.total >= SAVE_TO_AT ? 'save' : 'files') : can.folder() && !touch ? 'folder' : touch && files <= 50 ? 'files' : 'zip';
  announce([say(U.offerFrom, { device: who(p) || U.otherDevice }), man.name, summary(man)].join('. '));
  p.ins.set(man.id, { manifest: man, thumbs: p.early?.get(man.id) || new Map(), inbox: null, skip: new Set(), mode, samples: [] });
  p.early?.delete(man.id);
  p.badList = false;
  if (p.coming?.id === man.id) p.coming = null;
}

/** A folder's zip is named after it; loose files ("6 photos") after the day: "photos-2026-12-03.zip". */
const zipName = (man) => {
  const n = man.entries.length;
  const kind = [[U.photos, U.zipPhotos], [U.videos, U.zipVideos], [U.files, U.zipFiles]].find(([forms]) => count(forms, n) === man.name);
  if (kind) { const d = new Date(), pad = (x) => String(x).padStart(2, '0'); return `${kind[1]}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.zip`; }
  return (man.name || U.zipFiles).replace(/\.[a-z0-9]{1,6}$/i, '') + '.zip';
};

async function accept(p, inc) {
  if (p.active?.state === 'receiving') { toast(U.waitCurrent); return; }
  const man = inc.manifest;
  let sink;
  const have = new Set();
  inc.continued = null;
  inc.earlier = null;
  try {
    if (inc.mode === 'folder') {
      const root = await pickFolder();
      // An earlier copy that stopped (a dropped line, a full disk, a closed tab) is continued: what is there whole stays.
      inc.checking = true;
      render();
      const wanted = man.entries.filter((e) => !inc.skip.has(e.id));
      const found = await earlierCopy(root, wanted).catch(() => null);
      inc.checking = false;
      if (found?.have.size) {
        const folder = found.inside ? root.name : [...found.merge][0] || root.name;
        inc.earlier = { root, found, folder, all: found.have.size === wanted.length };
        // After "Try again" it is this very copy: go on. Else the folder may be an older copy of other contents: ask.
        if (!inc.tried) { render(); return; }
        continueCopy(p, inc, true);
        return;
      }
      sink = folderSink(root);
    }
    else if (inc.mode === 'save') sink = await fileSink(await pickSaveFile(man.entries[0].path.split('/').pop()));
    else if (inc.mode === 'zip') sink = await zipSink(zipName(man), can.pickFile() ? await pickZipFile(zipName(man)) : null);
    else sink = memorySink();
  } catch (e) {
    inc.checking = false;
    render();
    if (e?.name !== 'AbortError') { toast(String(e?.message || e)); if (e?.name !== 'NotAllowedError') reportError(e, { tool: 'send-files', where: 'pick_target', mode: inc.mode }); }
    return;
  }
  start(p, inc, sink, have);
}

/** The folder picked holds an earlier copy: `yes` goes on with it (what is there whole is not sent), else a new copy. */
async function continueCopy(p, inc, yes) {
  const e = inc.earlier;
  inc.earlier = null;
  if (!e) return;
  if (p.active?.state === 'receiving') { toast(U.waitCurrent); return; }
  track('xfer_continue', { files: countBucket(e.found.have.size), all: e.all, chosen: yes });
  if (!yes) { start(p, inc, folderSink(e.root), new Set()); return; }
  inc.continued = { files: e.found.have.size, bytes: e.found.bytes, folder: e.folder };
  // What a tab closed mid-file left next to them goes first: those files are written again, under the same temporary name.
  await e.found.clean?.().catch(() => {});
  start(p, inc, folderSink(e.root, e.found), e.found.have);
}

function start(p, inc, sink, have) {
  const man = inc.manifest;
  inc.samples = [];
  inc.startedAt = Date.now();
  inc.inbox = new Inbox(man, sink, {
    onProgress: schedule,
    onState: (state) => {
      if (state === 'saved') {
        const r = inc.inbox.result || {};
        announce(r.kind === 'folder' ? say(U.savedFolder, { name: r.name }) : r.kind === 'zip' || r.kind === 'file' ? say(U.savedZip, { name: r.name }) : U.savedAll);
        track('xfer_done', { side: 'receiver', kind: p.path, mode: inc.mode });
        const problems = inc.inbox.result?.problems || [];
        if (problems.length) track('xfer_problems', { mode: inc.mode, renamed: problems.filter((x) => x.as).length, skipped: problems.filter((x) => !x.as).length, errors: [...new Set(problems.map((x) => x.error))].join(','), exts: [...new Set(problems.map((x) => extOf(x.path)))].slice(0, 10).join(',') });
        saved(inc);
      }
      if (state === 'failed') {
        const e = inc.inbox.error;
        announce(say(U.failed, { why: U.why[whyOf(e)] || U.why.write_error }));
        track('xfer_failed', { side: 'receiver', why: whyOf(e), error: e?.name || 'Error', mode: inc.mode });
        // The file's kind, never its name: names are the person's.
        // A full disk, a permission taken back, a folder gone: the person's situation, counted above; not a bug to look at.
        if (whyOf(e) === 'write_error') reportError(e, { tool: 'send-files', where: 'write', mode: inc.mode, why: whyOf(e), ext: e?.path ? extOf(e.path) : '', files: countBucket(man.entries.length) });
      }
      render();
    }
  });
  p.active = inc.inbox;
  p.w.json(inc.inbox.accept(toRanges([...new Set([...inc.skip, ...have])].sort((a, b) => a - b))));
  render();
}

function saved(inc) {
  const r = inc.inbox.result;
  // One file on a computer goes to Downloads at once, as people expect; phones get a Save or share button (a tap is needed).
  if (r?.kind === 'files' && r.files.length === 1 && !touch) downloadAll(r.files);
}

function decline(p, inc) {
  p.w?.json({ t: 'decline', id: inc.manifest.id });
  inc.declined = true;
  render();
}

/* ---------- wake lock, leaving ---------- */

let lock = null;
const busy = () => [...S.peers.values()].some((p) => [...p.outs.values()].some((o) => ['sending', 'paused'].includes(o.box.state)) || p.active?.state === 'receiving');
async function keepAwake() {
  const want = busy();
  if (want && !lock && document.visibilityState === 'visible') { try { lock = await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => { lock = null; }); } catch { lock = null; } }
  if (!want && lock) { lock.release().catch(() => {}); lock = null; }
}
document.addEventListener('visibilitychange', keepAwake);
// Closing the page (not putting it in the back/forward cache): the others hear it left at once, not after a timeout.
addEventListener('pagehide', (e) => { if (e.persisted) return; try { S.line?.leave(); } catch { /* gone */ } try { NEAR.line?.close(); } catch { /* gone */ } });
addEventListener('beforeunload', (e) => {
  const sharing = S.role === 'host' && [...S.peers.values()].some((p) => p.open);
  if (busy() || sharing) { e.preventDefault(); e.returnValue = U.leaveWarn; }
});

/* ---------- rendering ---------- */

let frame = 0;
function schedule() { if (!frame) frame = requestAnimationFrame(() => { frame = 0; tick(); }); }
setInterval(() => { if (busy()) tick(); }, 500);

function statusText() {
  if (S.refused) return [S.refused === 'taken' ? U.taken : U.badLink, 'error'];
  const peers = [...S.peers.values()];
  if (S.role === 'guest') {
    const host = peers.find((p) => !p.left);
    const left = peers.find((p) => p.left);
    if (!host) return left ? [say(U.hostGone, { device: who(left) || U.otherDevice }), 'error'] : S.hostAway ? [U.hostAway, 'warn'] : [U.connecting, ''];
    return peerText(host);
  }
  if (S.role === 'manual') { const p = peers[0]; return p ? (p.state === 'lost' ? [U.manualLost, 'error'] : peerText(p)) : ['', '']; }
  const live = peers.filter((p) => !p.left);
  if (!live.length) {
    if (S.lineState === 'reconnecting') return [U.reconnecting, ''];
    // Sent to someone nearby: it is their move, by name.
    const asked = NEAR.peers.filter((x) => NEAR.asked.get(x.k) === 'waiting');
    if (asked.length === 1) return [say(U.waitingFor, { name: asked[0].name }), ''];
    const no = NEAR.peers.filter((x) => NEAR.asked.get(x.k) === 'declined');
    if (no.length === 1 && !asked.length) return [say(U.saidNotNow, { name: no[0].name }), 'warn'];
    return [S.hostMode === 'receive' ? U.waitingReceive : U.waiting, ''];
  }
  if (live.length === 1) return peerText(live[0]);
  return ['', ''];
}

/** What a person calls the other device: its name here ("Teal Otter"), else its kind ("iPhone · Safari"). */
const who = (p) => p.name || p.device || '';

/** Away from the room this long, while the direct line is down too: the page is closed (or the phone asleep). Away
    this long with the direct line still up is the same: the line will fail soon, its checks just take a while. */
const GONE_MS = 8_000, AWAY_MS = 30_000;
const isGone = (p) => {
  if (p.left) return true;
  const away = !p.here && p.awaySince ? Date.now() - p.awaySince : 0;
  return away > AWAY_MS || (away > GONE_MS && !(p.open && p.state === 'connected'));
};

function peerText(p) {
  const device = who(p) || U.connecting;
  if (isGone(p)) return [say(U.peerGone, { device: who(p) || U.otherDevice }), 'error'];
  if (p.open && p.state !== 'reconnecting') return [say(U.connected, { device }), 'ok'];
  if (p.fails >= MAX_TRIES) return [S.relayBudget ? relayText('relay_budget', S.relayBudget) : U.cantConnect, 'error', true];
  if (p.tries > 0 && !p.open) return [U.retrying, 'warn'];
  if (p.state === 'reconnecting' || (!p.here && !p.left)) return [U.reconnecting, 'warn'];
  return [who(p) ? say(U.connectingTo, { device: who(p) }) : U.connecting, ''];
}

/** Why the relay was not used, for people: too big, out of budget (and until when, if known), or used up. */
function relayText(why, when) {
  if (why === 'too_big_for_relay') return say(U.tooBigRelay, { size: size(RELAY_MAX) });
  if (why === 'relay_limit') return U.relayLimit;
  if (why === 'relay_budget') {
    const at = when instanceof Date ? when : typeof when === 'string' ? new Date(when) : null;
    return say(U.relayBudget, { when: at && !isNaN(at) ? at.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) : U.relayLater });
  }
  return '';
}

function pathBadge(p) {
  if (!p.open) return null;
  const icon = { lan: GLYPH.wifi, direct: GLYPH.globe, relay: GLYPH.relay }[p.path] || GLYPH.lock;
  const b = h('span', { class: 'sf-badge sf-badge-' + p.path, title: U.pathTitle[p.path] || '', html: icon });
  b.append(h('span', { text: U.path[p.path] || U.path.unknown }));
  return b;
}

/** The other page has another build: the one that is not the live build says so, once, and offers to reload. */
let staleChecked = false;
async function checkStale() {
  if (staleChecked) return;
  staleChecked = true;
  try {
    const live = (await (await fetch('/free-tools/health', { cache: 'no-store' })).json())?.version;
    if (typeof live !== 'string' || !live || live === BUILD) return;
    S.stale = true;
    track('page_stale');
    render();
  } catch { /* offline, or the check failed: nothing to say */ }
}
$('#sf-stale-go')?.addEventListener('click', () => location.reload());

/** Said to a screen reader once, at the moments that matter (an offer, saved, sent, stopped): the cards themselves are
    not a live region, or every progress tick would be read out. */
function announce(text) {
  const el = $('#sf-say');
  if (!el || !text) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 60);
}

/* Cards are drawn anew on every change; a keyboard (or screen reader) user stays where they were: the same control
   again, or (it is gone: Accept became Pause) the first one of the same card, or its title. */
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), summary, [tabindex="0"]';
function render() {
  const a = document.activeElement;
  const card = a && a !== document.body ? a.closest('[data-key]') : null;
  if (!card || !els.sf.contains(card)) { draw(); return; }
  const same = [...card.querySelectorAll(FOCUSABLE)].filter((x) => x.className === a.className);
  const at = same.indexOf(a), cls = a.className, key = card.dataset.key;
  draw();
  if (document.contains(a) && document.activeElement === a) return;
  const now = els.sf.querySelector(`[data-key="${CSS.escape(key)}"]`);
  if (!now) return;
  const list = [...now.querySelectorAll(FOCUSABLE)];
  const target = list.filter((x) => x.className === cls)[at] || list[0] || now.querySelector('.sf-title');
  if (!target) return;
  if (!target.matches(FOCUSABLE)) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

function draw() {
  if (els.sf.dataset.state === 'home') return;
  const [text, tone, retry] = statusText();
  // One device connected: its name and path in one line, no list below it.
  const live = [...S.peers.values()].filter((p) => !p.left);
  const solo = live.length === 1 && live[0].open && tone === 'ok';
  const badge = solo ? pathBadge(live[0]) : null;
  // Rewritten only when it says something else: a live region given the same words again is read out again.
  const wording = [text, retry ? 'retry' : '', badge?.textContent || ''].join('|');
  if (els.status.dataset.said !== wording) {
    els.status.dataset.said = wording;
    els.status.textContent = text;
    if (retry) els.status.append(' ', btn(U.tryAgain, null, tryAgain, 'btn btn-sm sf-retry'));
    if (badge) els.status.append(badge);
  }
  els.status.dataset.tone = tone;
  els.status.hidden = !text;
  // Out of date: reload now, or (a transfer is going) when it is done.
  const stale = $('#sf-stale');
  if (stale) stale.hidden = !S.stale;
  if (stale && S.stale) { $('#sf-stale-t').textContent = busy() ? U.staleBusy : U.stale; $('#sf-stale-go').textContent = U.reload; $('#sf-stale-go').hidden = busy(); }
  // Once someone is connected, the link and QR code fold away behind "Add another device" (the host can send to more).
  const someone = live.some((p) => p.open);
  if (S.role === 'host') {
    // Someone nearby has been asked: the link is the fallback, smaller.
    const asking = [...NEAR.asked.values()].includes('waiting');
    els.connect.classList.toggle('is-small', asking);
    // On a phone, while someone nearby is asked, they lead; the link is a fallback below.
    els.connect.classList.toggle('is-asking', asking);
    const narrow = matchMedia('(max-width: 640px)').matches;
    $('#sf-connect-sub').textContent = asking && narrow ? U.orShareLink : S.hostMode === 'receive' ? U.openSubReceive : U.openSub;
    els.connect.hidden = someone && !S.moreOpen;
    els.more.hidden = !someone || S.moreOpen;
  }
  renderPeers(solo);
  renderOut();
  renderIn();
  renderPickbar();
  keepAwake();
  tick();
}

function renderPeers(solo = false) {
  const list = solo ? [] : [...S.peers.values()].filter((p) => !p.left && !isGone(p) && (S.role === 'host' || p.open));
  els.peers.replaceChildren(...list.map((p) => {
    const li = h('li', { class: 'sf-peer' });
    li.insertAdjacentHTML('afterbegin', GLYPH[p.kind] || GLYPH.computer);
    li.append(h('span', { class: 'sf-peer-name', text: who(p) || U.connecting }));
    if (p.name && p.device) li.append(h('span', { class: 'sf-peer-dev', text: p.device }));
    const badge = pathBadge(p);
    if (badge) li.append(badge);
    else li.append(h('span', { class: 'sf-peer-state', text: peerText(p)[0] }));
    return li;
  }));
  els.peers.hidden = !list.length;
}

/* A grid of the first few items: thumbnails where there are some, file icons otherwise. */
function grid(entries, thumbs, max = 8) {
  const shown = entries.slice(0, max);
  const g = h('ul', { class: 'sf-grid' }, shown.map((e) => {
    const name = e.path.split('/').pop();
    const t = thumbs.get ? thumbs.get(e.id) : thumbs.find?.((x) => x.entry === e.id)?.data;
    const tile = h('li', { class: 'sf-tile', title: e.path });
    if (t && /^data:image\/(jpeg|webp|png);base64,/.test(t)) tile.append(h('img', { src: t, alt: '', class: 'sf-thumb', loading: 'lazy', decoding: 'async' }));
    else tile.append(h('span', { class: 'sf-ficon', html: fileIcon(fileKind(e.path, e.type), extOf(e.path)) }));
    tile.append(h('span', { class: 'sf-tname', text: name }), h('span', { class: 'sf-tsize', text: size(e.size) }));
    return tile;
  }));
  if (entries.length > max) g.append(h('li', { class: 'sf-tile sf-more', title: say(U.andMore, { n: num.format(entries.length - max) }), text: max < 8 ? '+' + num.format(entries.length - max) : say(U.andMore, { n: num.format(entries.length - max) }) }));
  return g;
}

/** The top level of a transfer: each top folder (with its count and size) and each loose file. */
function groups(man) {
  const out = new Map();
  for (const e of man.entries) {
    const slash = e.path.indexOf('/');
    const key = slash > 0 ? e.path.slice(0, slash) : '\u0000' + e.id;
    let g = out.get(key);
    if (!g) out.set(key, (g = { name: slash > 0 ? e.path.slice(0, slash) : e.path, folder: slash > 0, ids: [], size: 0, sub: new Set(), first: e }));
    g.ids.push(e.id);
    g.size += e.size;
    if (slash > 0) { const rest = e.path.slice(slash + 1); if (rest.includes('/')) g.sub.add(rest.split('/')[0]); }
  }
  return [...out.values()];
}

function summary(man) {
  const folders = new Set(man.entries.filter((e) => e.path.includes('/')).flatMap((e) => { const parts = e.path.split('/').slice(0, -1); return parts.map((_, i) => parts.slice(0, i + 1).join('/')); })).size;
  // A title that is already the count ("6 photos") is not repeated below it.
  const n = man.entries.length;
  const counted = [U.files, U.photos, U.videos].some((forms) => count(forms, n) === man.name);
  return [counted ? null : count(U.files, n), folders ? count(U.folders, folders) : null, size(man.total)].filter(Boolean).join(' · ');
}

function progressBlock(t, hooks, label) {
  const wrap = h('div', { class: 'sf-prog' });
  const bar = h('div', { class: 'sf-bar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, h('span'));
  const line = h('p', { class: 'sf-prog-text' });
  const now = h('p', { class: 'sf-prog-file' });
  const actions = h('div', { class: 'sf-prog-actions' });
  if (hooks.pause) actions.append(btn(t.paused ? U.resume : U.pause, t.paused ? GLYPH.play : GLYPH.pause, hooks.pause));
  if (hooks.cancel) actions.append(btn(U.cancel, GLYPH.x, hooks.cancel, 'btn btn-sm sf-btn-quiet'));
  wrap.append(bar, line, now, actions);
  return { wrap, bar, line, now };
}

/* Bytes per second over the last few seconds. */
function speedOf(t, done) {
  const at = performance.now();
  t.samples.push([at, done]);
  while (t.samples.length > 2 && at - t.samples[0][0] > 4000) t.samples.shift();
  const [a, b] = [t.samples[0], t.samples[t.samples.length - 1]];
  return b[0] - a[0] > 500 ? ((b[1] - a[1]) * 1000) / (b[0] - a[0]) : 0;
}

function fillProgress(view, t, done, total, current, paused) {
  if (!view) return;
  const pct = total ? Math.min(100, (done / total) * 100) : 100;
  view.bar.firstChild.style.width = pct.toFixed(1) + '%';
  view.bar.setAttribute('aria-valuenow', String(Math.round(pct)));
  const speed = speedOf(t, done);
  // Nothing yet: what is coming, and that it is starting (not "0 B of").
  const parts = [done ? say(U.progress, { done: size(done), total: size(total) }) : size(total)];
  if (!done && !paused) parts.push(U.starting);
  if (paused) parts.push(U.paused);
  else if (speed > 0) { parts.push(say(U.speed, { speed: size(speed) })); if (total > done) parts.push(say(U.left, { time: duration((total - done) / speed) })); }
  view.line.textContent = parts.join(' · ');
  view.now.textContent = current || '';
}

function renderOut() {
  const cards = [];
  if (S.offer) {
    const man = S.offer.manifest;
    const card = h('article', { class: 'sf-card sf-offer', 'data-key': 'out-' + man.id });
    const started = [...S.peers.values()].some((p) => { const o = p.outs.get(man.id); return o && o.box.state !== 'offered'; });
    const tiles = grid(man.entries, S.offer.thumbs, started ? 6 : 8);
    tiles.classList.toggle('is-compact', started);
    const outs = [...S.peers.values()].map((p) => p.outs.get(man.id)).filter(Boolean);
    const allSent = outs.length > 0 && outs.every((o) => o.box.state === 'saved');
    card.append(h('p', { class: 'sf-kicker', text: allSent ? U.sentK : U.sending }), h('h2', { class: 'sf-title', text: man.name }), h('p', { class: 'sf-meta', text: summary(man) }));
    if (!started) card.append(tiles);
    if (!started) {
      const add = h('label', { class: 'btn btn-sm', for: 'sf-add' });
      add.insertAdjacentHTML('afterbegin', GLYPH.plus);
      add.append(h('span', { text: U.addMore }));
      const input = h('input', { type: 'file', id: 'sf-add', class: 'sr', multiple: true, onchange: (e) => { setOffer([...S.offer.picked, ...fromInput(e.target.files)]); } });
      card.append(h('div', { class: 'sf-row' }, add, input, btn(U.remove, GLYPH.x, () => withdraw(), 'btn btn-sm sf-btn-quiet')));
    }
    for (const p of S.peers.values()) {
      const o = p.outs.get(man.id);
      if (!o) continue;
      const row = h('div', { class: 'sf-to' });
      if (o.box.state === 'saved') {
        // Done: one line, with a check, and the name once.
        const done = h('p', { class: 'sf-to-h sf-to-done' });
        done.insertAdjacentHTML('afterbegin', GLYPH.check);
        done.append(h('span', { text: outState(o, p) }));
        row.append(done);
        const took = tookText(o.box.planned, o.startedAt, o.endedAt ??= Date.now());
        if (took) row.append(h('p', { class: 'sf-note sf-took', text: took }));
      }
      if (o.box.state !== 'saved') row.append(h('p', { class: 'sf-to-h' }, h('span', { class: 'sf-to-dev', text: '→ ' + (who(p) || '…') }), h('span', { class: 'sf-to-state', text: outState(o, p) })));
      // Gone since they were picked: not sent, by name (a few), so the person can look for them.
      const gone = o.box.skipped || [];
      if (gone.length) row.append(h('p', { class: 'sf-note', text: say(U.notRead, { files: gone.slice(0, 3).map((x) => x.path.split('/').pop()).join(', ') + (gone.length > 3 ? ' ' + say(U.andMore, { n: num.format(gone.length - 3) }) : '') }) }));
      o.view = null;
      if (['sending', 'paused'].includes(o.box.state)) {
        o.view = progressBlock({ paused: o.box.paused }, { pause: () => { o.box.paused ? o.box.resume() : o.box.pause(); p.w?.json({ t: o.box.paused ? 'pause' : 'resume', id: man.id }); render(); }, cancel: () => { o.box.cancel(); p.w?.json({ t: 'cancel', id: man.id }); render(); } }, say(U.barTo, { device: who(p) || U.otherDevice }));
        row.append(o.view.wrap);
        if (p.path === 'relay') row.append(h('p', { class: 'sf-note', text: relayNote(p) }));
      }
      card.append(row);
    }
    if (started) card.append(tiles);
    cards.push(card);
  }
  els.out.replaceChildren(...cards);
}

const WRITE_WHYS = ['disk_full', 'write_error', 'no_permission', 'folder_gone'];

function outState(o, p) {
  const device = who(p) || '…';
  if (o.box.state === 'offered' && o.couldNotSave) return say(U.theyCouldNotSave, { device, why: U.why[o.couldNotSave] || U.why.write_error });
  switch (o.box.state) {
    case 'offered': return p.open ? '' : U.reconnecting;
    case 'sending': return p.open ? '' : U.reconnecting;
    case 'paused': return ''; // the progress line says it
    case 'sent': return '…';
    case 'saved': return say(U.sentTo, { device });
    case 'declined': return say(U.declined, { device });
    case 'failed': return say(U.failed, { why: U.why.read_error });
    case 'canceled': return relayText(o.why, o.when) || (o.byOther ? U.canceledByOther : U.canceled);
    default: return '';
  }
}

function withdraw() {
  if (!S.offer) return;
  for (const p of S.peers.values()) { if (p.outs.has(S.offer.manifest.id)) p.w?.json({ t: 'withdraw', id: S.offer.manifest.id }); p.outs.delete(S.offer.manifest.id); }
  S.offer = null;
  render();
}

function renderIn() {
  const cards = [];
  for (const p of S.peers.values()) {
    for (const inc of p.ins.values()) {
      if (inc.withdrawn && !inc.inbox) continue;
      cards.push(incomingCard(p, inc));
    }
    const coming = listComing(p);
    if (coming) cards.push(coming);
  }
  els.in.replaceChildren(...cards);
}

/** Before the preview: the list of files on its way (a big folder's takes a moment through a relay), or unreadable. */
function listComing(p) {
  if (!p.open || p.left) return null;
  const device = who(p) || '…';
  if (p.badList) return h('div', { class: 'sf-card sf-incoming-wait' }, h('p', { class: 'sf-note sf-note-error', text: say(U.listBad, { device }) }));
  const progress = p.collector.progress();
  const expected = p.mode === 'send' && S.role === 'guest' && !p.ins.size;
  if (!progress && !expected && !p.coming) return null;
  const pct = progress ? Math.floor((progress.got / progress.parts) * 100) : 0;
  const fill = h('span');
  fill.style.width = pct + '%';
  const c = p.coming;
  return h('div', { class: 'sf-card sf-incoming-wait', 'aria-busy': 'true' },
    h('p', { class: 'sf-kicker', text: U.offerFrom.replace('{device}', device) }),
    c ? h('h2', { class: 'sf-title', text: c.name }) : null,
    c ? h('p', { class: 'sf-meta', text: [count(U.files, c.files), size(c.total)].join(' · ') }) : null,
    h('p', { class: 'sf-wait-h', text: U.listComing + (progress ? ' ' + pct + '%' : '') }),
    h('div', { class: 'sf-bar', role: 'progressbar', 'aria-label': U.listComing, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }, fill));
}

function incomingCard(p, inc) {
  const man = inc.manifest;
  const card = h('article', { class: 'sf-card sf-incoming', 'data-key': 'in-' + man.id });
  const kicker = h('p', { class: 'sf-kicker' });
  kicker.insertAdjacentHTML('afterbegin', GLYPH[p.kind] || GLYPH.computer);
  kicker.append(h('span', { text: say(inc.inbox ? U.fromDevice : U.offerFrom, { device: who(p) || '…' }) }));
  // Before accepting: the preview leads. After: what is happening leads, the preview below it, smaller.
  const started = Boolean(inc.inbox || inc.declined);
  const tiles = grid(man.entries, inc.thumbs, started ? 6 : 8);
  tiles.classList.toggle('is-compact', started);
  card.append(kicker, h('h2', { class: 'sf-title', text: man.name }), h('p', { class: 'sf-meta', text: summary(man) }));
  if (!started) card.append(tiles);
  const state = inc.inbox?.state;
  inc.view = null;
  if (inc.declined) { card.append(h('p', { class: 'sf-note', text: U.canceled }), tiles); return card; }
  if (!inc.inbox) {
    // The folder is picked and holds an earlier copy: only that question now (the choices above it are made).
    if (inc.earlier) {
      const e = inc.earlier;
      card.append(h('p', { class: 'sf-note', text: say(e.all ? U.earlierAll : U.earlierSome, { folder: e.folder, files: count(U.files, e.found.have.size), size: size(e.found.bytes) }) }));
      if (!isGone(p)) card.append(h('div', { class: 'sf-row sf-decide' },
        btn(e.all ? U.keepThem : U.continueCopy, GLYPH.check, () => continueCopy(p, inc, true), 'drop-btn drop-btn-sm sf-accept sf-continue'),
        btn(U.newCopy, null, () => continueCopy(p, inc, false), 'btn sf-btn-quiet')));
      return card;
    }
    const gs = groups(man);
    if (gs.length > 1) card.append(selection(man, inc, gs));
    card.append(modes(man, inc));
    const planned = man.entries.filter((e) => !inc.skip.has(e.id)).reduce((n, e) => n + e.size, 0);
    if ((inc.mode === 'files' || (inc.mode === 'zip' && !can.pickFile())) && planned > MEMORY_WARN) card.append(h('p', { class: 'sf-note', text: U.memoryNote }));
    const go = btn(inc.checking ? U.checking : U.accept, GLYPH.check, () => accept(p, inc), 'drop-btn drop-btn-sm sf-accept');
    go.disabled = !p.open || inc.checking || inc.skip.size === man.entries.length;
    if (inc.tried && inc.mode === 'folder') card.append(h('p', { class: 'sf-note', text: U.continueHint }));
    // The other page is gone: nothing can be accepted until it is back (its status line says so).
    if (!isGone(p)) card.append(h('div', { class: 'sf-row sf-decide' }, go, btn(U.decline, null, () => decline(p, inc), 'btn sf-btn-quiet')));
    return card;
  }
  if (state === 'receiving') {
    inc.view = progressBlock({ paused: inc.paused }, {
      pause: () => { inc.paused = !inc.paused; p.w.json({ t: inc.paused ? 'pause' : 'resume', id: man.id }); render(); },
      cancel: () => { p.w.json({ t: 'cancel', id: man.id }); inc.inbox.cancel(); render(); }
    }, say(U.barFrom, { device: who(p) || U.otherDevice }));
    card.append(inc.view.wrap);
    if (inc.continued) card.append(continuedNote(inc));
    if (p.path === 'relay') card.append(h('p', { class: 'sf-note', text: relayNote(p) }));
    if (inc.pausedByOther) card.append(h('p', { class: 'sf-note', text: U.pausedOther }));
    if (!p.open) card.append(h('p', { class: 'sf-note', text: U.reconnecting }));
  } else if (state === 'saved') { card.append(savedBlock(inc)); if (inc.continued) card.append(continuedNote(inc)); }
  else if (state === 'failed') {
    const e = inc.inbox?.error;
    card.append(h('p', { class: 'sf-note sf-error', text: say(U.failed, { why: U.why[e ? whyOf(e) : inc.why] || U.why.write_error }) }));
    if (e?.path) card.append(h('p', { class: 'sf-note', text: say(U.failedFile, { path: e.path, error: e.name || String(e.message || e) }) }));
    // Into a folder, what was written stays: worth knowing before "Try again" (the same folder continues from there).
    // Counted by the folder (files are closed in the background: the receiver's place can be past one that then failed).
    const kept = inc.mode === 'folder' ? inc.inbox?.sink.saved : null;
    if (kept?.files) card.append(h('p', { class: 'sf-note', text: say(U.failedKept, { files: count(U.files, kept.files), size: size(kept.bytes) }) }));
    // The offer still stands on the other side: pick another place (another disk, a .zip) and go again.
    if (p.open) card.append(h('div', { class: 'sf-row' }, btn(U.tryElsewhere, GLYPH.folder, () => { inc.inbox = null; inc.why = null; inc.tried = true; if (p.active?.state !== 'receiving') p.active = null; render(); }, 'btn btn-sm')));
  }
  else if (state === 'canceled') card.append(h('p', { class: 'sf-note', text: inc.byOther ? relayText(inc.why) || (U.why[inc.why] ? say(U.failed, { why: U.why[inc.why] }) : U.canceledByOther) : U.canceled }));
  card.append(tiles);
  return card;
}

/** Why it is relayed, as far as this page can tell: two devices in one Nearby lobby share an internet address, so they
    are on one network and something there (or the Mac's Local Network setting) keeps them apart. */
const sameNetwork = (p) => Boolean(S.viaNearby || (p.name && NEAR.peers.some((x) => x.name === p.name)));
const MAC = /Mac/.test(navigator.platform || navigator.userAgent);
/** Still looking for a direct path (heal's direct()): not when forced through the relay, given up, or out of tries. */
const looking = (p) => !FORCE_RELAY && !p.noDirect && p.directTries < DIRECT_TRIES;
const relayNote = (p) => {
  if (!sameNetwork(p)) return U.relaySlow;
  return [say(U.relaySameNet, { device: who(p) || U.otherDevice }), looking(p) ? U.relayLooking : '', MAC ? U.relayMac : U.relayApart].filter(Boolean).join(' ');
};

const continuedNote = (inc) => h('p', { class: 'sf-note', text: say(U.continued, { folder: inc.continued.folder, files: count(U.files, inc.continued.files), size: size(inc.continued.bytes) }) });

function selection(man, inc, gs) {
  const box = h('details', { class: 'sf-select' });
  box.append(h('summary', { text: say(U.showAll, { n: num.format(gs.length) }) }));
  const ul = h('ul', { class: 'sf-tree' });
  for (const g of gs.slice(0, 500)) {
    const id = 'sf-g-' + man.id + '-' + g.ids[0];
    const cb = h('input', { type: 'checkbox', id, onchange: (e) => { for (const x of g.ids) e.target.checked ? inc.skip.delete(x) : inc.skip.add(x); render(); } });
    cb.checked = !g.ids.every((x) => inc.skip.has(x));
    const label = h('label', { for: id, class: 'sf-tree-row' }, cb, h('span', { class: 'sf-ficon sf-ficon-sm', html: g.folder ? folderIcon() : fileIcon(fileKind(g.first.path, g.first.type), extOf(g.first.path)) }), h('span', { class: 'sf-tree-name', text: g.name }), h('span', { class: 'sf-tree-meta', text: (g.folder ? count(U.files, g.ids.length) + ' · ' : '') + size(g.size) }));
    ul.append(h('li', {}, label));
  }
  box.append(ul);
  return box;
}

function modes(man, inc) {
  const many = man.entries.length > 1;
  const options = [
    can.pickFile() && !many && !touch ? ['save', U.modeSave, GLYPH.folder, U.modeSaveHint] : null,
    can.folder() && many ? ['folder', U.modeFolder, GLYPH.folder, U.modeFolderHint] : null,
    many ? ['zip', U.modeZip, GLYPH.zip, U.modeZipHint] : null,
    ['files', many ? U.modeFiles : U.modeFile, GLYPH.files, U.modeFilesHint]
  ].filter(Boolean);
  if (options.length < 2) return null;
  const wrap = h('div', { class: 'sf-modes' });
  const seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': U.saveAs });
  for (const [mode, label, icon] of options) {
    // A radio group: one tab stop (the chosen one), arrows move the choice.
    const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(inc.mode === mode), tabindex: inc.mode === mode ? '0' : '-1', 'data-mode': mode, onclick: () => { inc.mode = mode; render(); } });
    b.insertAdjacentHTML('afterbegin', icon);
    b.append(h('span', { text: label }));
    seg.append(b);
  }
  seg.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const list = options.map((o) => o[0]);
    inc.mode = list[(list.indexOf(inc.mode) + step + list.length) % list.length];
    render();
    document.querySelector(`.sf-modes [data-mode="${inc.mode}"]`)?.focus();
  });
  wrap.append(h('span', { class: 'sf-modes-l', text: U.saveAs }), seg, h('p', { class: 'sf-modes-hint', text: (options.find((o) => o[0] === inc.mode) || options[0])[3] }));
  return wrap;
}

/** "67.6 MB in 4 s · 17 MB/s": how long it took, once it is done. */
function tookText(bytes, from, to) {
  if (!from || !to || !bytes) return '';
  const s = Math.max(0.5, (to - from) / 1000);
  return say(U.doneIn, { size: size(bytes), time: duration(s) }) + (s >= 2 ? ' · ' + say(U.speed, { speed: size(bytes / s) }) : '');
}

function savedBlock(inc) {
  const r = inc.inbox.result || {};
  inc.endedAt ??= Date.now();
  const wrap = h('div', { class: 'sf-done' });
  const head = h('p', { class: 'sf-done-h' });
  head.insertAdjacentHTML('afterbegin', GLYPH.check);
  head.append(h('span', { text: r.kind === 'folder' ? say(U.savedFolder, { name: r.name }) : r.kind === 'zip' || r.kind === 'file' ? say(U.savedZip, { name: r.name }) : U.savedAll }));
  wrap.append(head);
  const took = tookText(inc.inbox.planned, inc.startedAt, inc.endedAt);
  if (took) wrap.append(h('p', { class: 'sf-note sf-took', text: took }));
  if (r.kind === 'folder') wrap.append(h('p', { class: 'sf-note', text: U.openFolder }));
  if (r.problems?.length) {
    const box = h('details', { class: 'sf-problems', open: r.problems.length <= 5 });
    box.append(h('summary', { text: say(U.problemsH, { files: count(U.files, r.problems.length) }) }));
    const ul = h('ul');
    for (const x of r.problems.slice(0, 200)) ul.append(h('li', {}, h('span', { class: 'sf-problem-path', text: x.path }), h('span', { text: ' — ' + (x.as ? say(U.problemRenamed, { as: x.as }) : x.error === 'unreadable' ? U.problemUnreadable : say(U.problemSkipped, { error: x.error })) })));
    if (r.problems.length > 200) ul.append(h('li', { text: say(U.andMore, { n: num.format(r.problems.length - 200) }) }));
    box.append(ul);
    wrap.append(box);
  }
  if (r.kind === 'files') {
    const row = h('div', { class: 'sf-row' });
    if (can.shareFiles(r.files)) row.append(btn(U.shareFiles, GLYPH.share, () => navigator.share({ files: r.files }).catch(() => {}), 'drop-btn drop-btn-sm'));
    row.append(btn(r.files.length > 1 ? U.downloadAll : U.download, GLYPH.download, () => downloadAll(r.files)));
    wrap.append(row);
  }
  if (r.kind === 'zip' && r.blob) wrap.append(h('div', { class: 'sf-row' }, btn(U.download, GLYPH.download, () => downloadAll([new File([r.blob], r.name, { type: 'application/zip' })]))));
  return wrap;
}

function renderPickbar() {
  const live = [...S.peers.values()].filter((p) => p.open);
  const offerBusy = S.offer && live.some((p) => { const o = p.outs.get(S.offer.manifest.id); return !o || ['offered', 'sending', 'paused', 'sent'].includes(o.box.state); });
  const receivingHost = S.role === 'host' && S.hostMode === 'receive' && ![...S.peers.values()].some((p) => [...p.ins.values()].some((i) => i.inbox?.state === 'saved'));
  // Something on its way here (a list, a preview, a transfer): the choice to send waits until it is done.
  const pending = (i) => !i.declined && !i.withdrawn && !(i.inbox && ['saved', 'failed', 'canceled'].includes(i.inbox.state));
  const incomingBusy = live.some((p) => [...p.ins.values()].some(pending) || ((p.collector.progress() || p.coming) && !p.badList) || (S.role === 'guest' && p.mode === 'send' && !p.ins.size && !p.badList));
  const show = live.length > 0 && !offerBusy && !receivingHost && !incomingBusy;
  els.pickbar.hidden = !show;
  if (show) {
    const finished = S.offer || [...S.peers.values()].some((p) => p.ins.size);
    els.pickbarH.textContent = finished && S.role !== 'host' ? U.sendBack : live.length === 1 ? say(U.sendTo, { device: who(live[0]) || '…' }) : U.chooseToSend;
    // After something arrived or went, sending more is the second thing to do: quieter than "Save".
    els.pickbar.classList.toggle('is-quiet', Boolean(finished));
  }
}

/* Progress numbers only: cheap enough for every frame, and no focus is lost. */
function tick() {
  for (const p of S.peers.values()) {
    for (const o of p.outs.values()) {
      if (!o.view) continue;
      fillProgress(o.view, o, o.box.acked, o.box.planned, o.box.current?.path, o.box.paused);
    }
    for (const inc of p.ins.values()) {
      if (!inc.view || !inc.inbox) continue;
      const step = inc.inbox.steps[inc.inbox.index];
      fillProgress(inc.view, inc, inc.inbox.written, inc.inbox.planned, step?.entry.path, inc.paused);
    }
  }
}
/* ---------- picking ---------- */

async function picked(list) {
  if (!list.length) return;
  if (!S.role) { setOffer(list); if (S.offer) await startHost('send'); return; }
  setOffer(list);
}

for (const id of ['sf-files', 'sf-folder', 'sf-files2', 'sf-folder2']) {
  const input = $('#' + id);
  input.addEventListener('change', () => { picked(fromInput(input.files)); input.value = ''; });
}
if (!('webkitdirectory' in document.createElement('input')) || /iPhone|iPad/.test(navigator.userAgent)) for (const b of document.querySelectorAll('.sf-folder-btn')) b.hidden = true;
if (touch) $('.sf-hint').textContent = U.hintTouch;

const canDrop = () => els.sf.dataset.state === 'home' || (els.sf.dataset.state === 'session' && !els.pickbar.hidden);
let depth = 0;
addEventListener('dragenter', (e) => { if (!e.dataTransfer?.types?.includes('Files') || !canDrop()) return; depth++; document.body.classList.add('dragging'); });
addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging'); });
addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files') && canDrop()) e.preventDefault(); });
addEventListener('drop', async (e) => {
  if (!e.dataTransfer?.types?.includes('Files') || !canDrop()) return;
  e.preventDefault();
  depth = 0;
  document.body.classList.remove('dragging');
  picked(await fromDrop(e.dataTransfer));
});
addEventListener('paste', (e) => {
  if (e.target.closest?.('input, textarea') || !canDrop()) return;
  const list = fromPaste(e.clipboardData);
  if (list.length) { e.preventDefault(); picked(list); }
});

$('#sf-receive').addEventListener('click', () => startHost('receive'));
$('#sf-copy').addEventListener('click', () => copy(els.url.value, U.copied));
$('#sf-share').addEventListener('click', () => navigator.share({ url: els.url.value }).catch(() => {}));
els.url.addEventListener('focus', () => els.url.select());

/* ---------- manual mode ---------- */

const M = { show: $('#sf-m-show'), read: $('#sf-m-read'), start: $('#sf-m-start'), qr: $('#sf-m-qr'), code: $('#sf-m-code'), input: $('#sf-m-input'), video: $('#sf-m-video'), error: $('#sf-m-error') };
let onCode = null, scanning = null;

function showCode(title, text, qrText, code) {
  M.start.hidden = true;
  M.show.hidden = false;
  $('#sf-m-show-h').textContent = title;
  $('#sf-m-show-p').textContent = text;
  M.code.value = code;
  qrInto(M.qr, qrText, 'L');
}
function readCode(label, handler) {
  M.start.hidden = true;
  M.read.hidden = false;
  $('#sf-m-read-l').textContent = label;
  M.input.value = '';
  M.error.hidden = true;
  onCode = handler;
}
async function tryCode(text) {
  if (!onCode || !text) return;
  const got = await unpackCode(text);
  const handler = onCode;
  if (!got || !(await handler(got))) { M.error.textContent = U.badCode; M.error.hidden = false; return; }
  onCode = null;
  M.read.hidden = true;
  stopScan();
}
M.input.addEventListener('input', () => tryCode(M.input.value));
$('#sf-m-copy').addEventListener('click', () => copy(M.code.value, U.codeCopy));
M.code.addEventListener('focus', () => M.code.select());

function manualPeer(pc, channel) {
  S.role = 'manual';
  const p = newPeer('manual', '');
  S.peers.set('manual', p);
  attach(p, channel);
  channel.addEventListener('open', () => {
    show('session');
    pathOf(pc).then((path) => { p.path = path; render(); });
    track('xfer_manual_connected');
  });
  pc.addEventListener('connectionstatechange', () => {
    const s = pc.connectionState;
    p.state = s === 'connected' ? 'connected' : s === 'failed' || s === 'closed' ? 'lost' : 'reconnecting';
    render();
  });
}

$('#sf-manual').addEventListener('click', () => { show('manual'); track('xfer_manual'); });
$('#sf-m-make').addEventListener('click', async () => {
  M.start.hidden = true;
  M.show.hidden = false;
  $('#sf-m-show-h').textContent = U.makingCode;
  const { pc, channel, sdp } = await manualOffer();
  const code = await packCode('o', sdp);
  showCode(U.offerCodeH, U.offerCodeP, base + '#c=' + code, code);
  manualPeer(pc, channel);
  readCode(U.pasteReply, async (got) => { if (got.kind !== 'a') return false; await applyAnswer(pc, got.sdp); return true; });
});
const answerTo = async (got) => {
  if (got.kind !== 'o') return false;
  const { pc, channel, sdp } = await manualAnswer(got.sdp);
  const code = await packCode('a', sdp);
  showCode(U.answerH, U.answerP, code, code);
  manualPeer(pc, channel);
  return true;
};
$('#sf-m-have').addEventListener('click', () => readCode(U.pasteOffer, answerTo));

/* The camera, only after a click: BarcodeDetector where the browser has it, jsQR on frames elsewhere. */
async function startScan() {
  if (scanning) return stopScan();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); } catch { M.error.textContent = U.cameraFail; M.error.hidden = false; return; }
  M.video.srcObject = stream;
  M.video.hidden = false;
  await M.video.play().catch(() => {});
  $('#sf-m-scan span').textContent = U.stopScan;
  let detector = null;
  try { if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) detector = new BarcodeDetector({ formats: ['qr_code'] }); } catch { detector = null; }
  const jsQR = detector ? null : (await import('./vendor/jsqr.js')).jsQR;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  scanning = { stream };
  const look = async () => {
    if (!scanning) return;
    try {
      let text = null;
      if (detector) text = (await detector.detect(M.video))[0]?.rawValue;
      else if (M.video.videoWidth) {
        const scale = Math.min(1, 720 / M.video.videoWidth);
        canvas.width = M.video.videoWidth * scale; canvas.height = M.video.videoHeight * scale;
        ctx.drawImage(M.video, 0, 0, canvas.width, canvas.height);
        text = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' })?.data;
      }
      if (text) { M.input.value = text; await tryCode(text); if (!scanning) return; }
    } catch { /* a frame that could not be read */ }
    setTimeout(look, 200);
  };
  look();
}
function stopScan() {
  if (!scanning) return;
  for (const t of scanning.stream.getTracks()) t.stop();
  scanning = null;
  M.video.hidden = true;
  M.video.srcObject = null;
  $('#sf-m-scan span').textContent = U.scan;
}
$('#sf-m-scan').addEventListener('click', startScan);

/* ---------- nearby: pages open on the same network (nearby.mjs), AirDrop-like ---------- */

const N = {
  box: $('#sf-nearby'), list: $('#sf-near-list'), empty: $('#sf-near-empty'), sub: $('#sf-near-sub'), me: $('.sf-near-me'),
  name: $('#sf-name'), visible: $('#sf-visible'), card: $('#sf-invite'), cardH: $('#sf-invite-h'), cardP: $('#sf-invite-p'), cardIcon: $('#sf-invite-icon')
};
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } }
};
/** A made-up name ("Blue Fox"), the same on this device every time, in the page's language. */
function madeUpName() {
  let pick = store.get('sf-name-pick') || '';
  if (!/^\d+,\d+$/.test(pick)) { pick = Math.floor(Math.random() * 1e6) + ',' + Math.floor(Math.random() * 1e6); store.set('sf-name-pick', pick); }
  const [a, n] = pick.split(',').map(Number);
  return U.nameAdj[a % U.nameAdj.length] + ' ' + U.nameNoun[n % U.nameNoun.length];
}
const myName = () => (store.get('sf-name') || '').trim().slice(0, 40) || madeUpName();
const NEAR = { id: randomId(16), seen: new Set(), line: null, state: 'idle', peers: [], asked: new Map(), sentTo: new Map(), target: null, invite: null, timer: 0 };

function startNearby() {
  if (!('WebSocket' in window)) return;
  N.name.value = myName();
  N.visible.checked = store.get('sf-visible') !== '0';
  $('#sf-near-me-icon').innerHTML = GLYPH[ME.kind] || GLYPH.computer;
  NEAR.line = nearbyLine({
    me: () => ({ id: NEAR.id, name: myName(), device: ME.label, kind: ME.kind, visible: N.visible.checked }),
    on: {
      peers: (list) => {
        // Devices, not pages: two tabs of one browser are one bubble (nearby.mjs#byDevice).
        NEAR.peers = byDevice(list);
        if (NEAR.invite && !list.some((p) => p.id === NEAR.invite.from.id)) hideInvite();
        if (NEAR.target && !S.role) { NEAR.target = NEAR.peers.find((d) => d.k === NEAR.target.k) || null; if (!NEAR.target) hidePick(); }
        renderNearby();
      },
      state: (state) => { NEAR.state = state; renderNearby(); },
      message: onNearby
    }
  });
  renderNearby();
}

/** On the home screen: everyone here. While sending: under the link, once someone is nearby. Elsewhere: not shown. */
function renderNearby() {
  if (!NEAR.line) return;
  const home = els.sf.dataset.state === 'home';
  const sending = els.sf.dataset.state === 'session' && S.role === 'host' && S.hostMode === 'send' && S.offer;
  const shown = home || (sending && NEAR.peers.length > 0);
  N.box.hidden = !shown;
  if (!shown) return;
  const where = home ? els.home.querySelector('.sf-alt') : $('.sf-connect-side');
  if (home ? N.box.nextElementSibling !== where : N.box.parentElement !== where) home ? where.before(N.box) : where.append(N.box);
  N.box.classList.toggle('is-inline', !home);
  const asking = [...NEAR.asked.values()].includes('waiting');
  N.sub.textContent = !NEAR.peers.length ? '' : home ? U.nearbyTap : asking ? U.nearbyAsked : U.nearbyTapSession;
  N.me.hidden = !home;
  N.list.replaceChildren(...NEAR.peers.map((peer) => {
    const asked = NEAR.asked.get(peer.k) || (NEAR.target?.k === peer.k && !S.role ? 'chosen' : undefined);
    const fresh = !NEAR.seen.has(peer.k);
    NEAR.seen.add(peer.k);
    const b = h('button', { type: 'button', class: 'sf-near-dev' + (fresh ? ' is-new' : ''), 'data-state': asked || null, onclick: () => tapNearby(peer) });
    b.insertAdjacentHTML('afterbegin', `<span class="sf-near-icon">${GLYPH[peer.kind] || GLYPH.computer}</span>`);
    b.append(h('span', { class: 'sf-near-n', text: peer.name }), h('span', { class: 'sf-near-d', text: asked === 'waiting' ? U.invited + '…' : peer.device }));
    return h('li', {}, b);
  }));
  const note = NEAR.state === 'crowded' ? U.nearbyCrowded : NEAR.state === 'off' ? U.nearbyOff : NEAR.peers.length ? '' : U.nearbyEmpty;
  N.empty.textContent = note;
  N.empty.hidden = !note;
  N.empty.dataset.kind = !NEAR.peers.length && NEAR.state === 'open' ? 'looking' : 'note';
}

const canPickFolder = () => !$('#sf-folder').previousElementSibling?.hidden;

/* Nothing picked yet: the device is remembered and the invitation goes out as soon as there is a link (startHost).
   On a computer the choice is files or a folder (one native picker cannot do both), or a drop or a paste; on a phone
   (no folders there) the picker opens at once. */
function tapNearby(peer) {
  if (S.role === 'host' && S.hostMode === 'send' && S.offer) { invite(peer); return; }
  if (S.role) return;
  NEAR.target = peer;
  if (touch || !canPickFolder()) { hidePick(); $('#sf-files').click(); return; }
  $('#sf-near-pick-h').textContent = say(U.nearbyPickH, { name: peer.name });
  $('#sf-near-pick').hidden = false;
  renderNearby();
  $('#sf-near-pick-files').focus({ preventScroll: true });
}
function hidePick() { $('#sf-near-pick').hidden = true; }
$('#sf-near-pick-x').addEventListener('click', () => { NEAR.target = null; hidePick(); renderNearby(); });
// A picker closed without files forgets the device, unless the choice is still on screen. Not at once: Firefox sends
// 'cancel' just before 'change' too.
for (const id of ['sf-files', 'sf-folder']) $('#' + id).addEventListener('cancel', () => setTimeout(() => { if (!S.role && $('#sf-near-pick').hidden) { NEAR.target = null; renderNearby(); } }, 1000));

function invite(peer) {
  const m = S.offer.manifest;
  S.viaNearby = true;
  // Every open tab of that device gets it (the person may be looking at any of them); the first answer counts.
  const data = { t: 'invite', key: S.key, title: String(m.name).slice(0, 120), files: m.entries.length, size: m.total };
  const to = peer.ids || [peer.id];
  const sent = to.filter((id) => NEAR.line?.to(id, data));
  if (!sent.length) { toast(U.nearbyOff); return; }
  NEAR.asked.set(peer.k, 'waiting');
  NEAR.sentTo.set(peer.k, sent);
  track('xfer_nearby_invite');
  renderNearby();
  render();
}

function onNearby(from, data) {
  if (data.t === 'invite') {
    NEAR.invite = { from, data };
    N.cardIcon.innerHTML = GLYPH[from.kind] || GLYPH.computer;
    N.cardH.textContent = say(U.inviteH, { name: from.name });
    N.cardP.replaceChildren(h('strong', { text: data.title }), ' · ' + [count(U.files, data.files), size(data.size)].join(' · '));
    $('#sf-invite-d').textContent = say(U.inviteFrom, { device: from.device });
    N.card.hidden = false;
    document.title = '(1) ' + TITLE;
    clearTimeout(NEAR.timer);
    NEAR.timer = setTimeout(hideInvite, 120_000);
    $('#sf-invite-yes').focus({ preventScroll: true });
  } else if (data.t === 'reply') {
    const k = [...NEAR.sentTo].find(([, ids]) => ids.includes(from.id))?.[0];
    if (k === undefined || NEAR.asked.get(k) !== 'waiting') return;
    NEAR.asked.set(k, data.ok ? 'accepted' : 'declined');
    // Answered in one tab: the invitation leaves the others.
    for (const id of NEAR.sentTo.get(k)) if (id !== from.id) NEAR.line?.to(id, { t: 'withdraw' });
    if (!data.ok && S.role !== 'host') toast(say(U.inviteDeclined, { name: from.name }));
    renderNearby();
    render();
  } else if (data.t === 'withdraw' && NEAR.invite?.from.id === from.id) hideInvite();
}

function hideInvite() { N.card.hidden = true; NEAR.invite = null; clearTimeout(NEAR.timer); document.title = TITLE; }
const TITLE = document.title;
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (NEAR.invite) $('#sf-invite-no').click();
  else if (!$('#sf-near-pick').hidden) $('#sf-near-pick-x').click();
});

$('#sf-invite-yes').addEventListener('click', () => {
  const inv = NEAR.invite;
  if (!inv) return;
  hideInvite();
  NEAR.line?.to(inv.from.id, { t: 'reply', ok: true });
  track('xfer_nearby_accept');
  S.viaNearby = true;
  const url = base + '#k=' + inv.data.key;
  // Busy with another transfer here: the invitation opens beside it.
  if (S.role) { window.open(url, '_blank', 'noopener'); return; }
  history.replaceState(null, '', url);
  startGuest(inv.data.key);
});
$('#sf-invite-no').addEventListener('click', () => {
  const inv = NEAR.invite;
  hideInvite();
  if (inv) NEAR.line?.to(inv.from.id, { t: 'reply', ok: false });
});
N.name.addEventListener('change', () => {
  store.set('sf-name', N.name.value.trim().slice(0, 40));
  N.name.value = myName();
  NEAR.line?.update(myName(), N.visible.checked);
});
N.visible.addEventListener('change', () => {
  store.set('sf-visible', N.visible.checked ? '1' : '0');
  NEAR.line?.update(myName(), N.visible.checked);
});

/* ---------- start ---------- */

startNearby();
// A link opened in a tab that already shows this page only changes the #fragment: no reload, so it is taken here.
addEventListener('hashchange', () => {
  const k = new URLSearchParams(location.hash.slice(1)).get('k') || '';
  if (!KEY_RE.test(k) || k === S.key || (S.d && S.d.key === k)) return;
  if (S.role) location.reload(); else startGuest(k);
});
const hash = new URLSearchParams(location.hash.slice(1));
if (KEY_RE.test(hash.get('k') || '')) startGuest(hash.get('k'));
else if (hash.get('c')) {
  show('manual');
  unpackCode(hash.get('c')).then((got) => { if (got) answerTo(got); else { readCode(U.pasteOffer, answerTo); M.error.textContent = U.badCode; M.error.hidden = false; } });
}
