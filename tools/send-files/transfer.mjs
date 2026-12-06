/* send-files: one offer of files from one browser to another, over a "wire" (an RTCDataChannel or, in tests, a fake).
   Pure apart from the File/Blob it reads: Node runs the same code in tests.

   Outbox (sending side): announces the manifest and thumbnails, then sends what the other side accepted, in order,
   with two brakes: the channel's own buffer (HIGH/LOW) and what the receiver has acknowledged (WINDOW).
   Inbox (receiving side): checks every frame against where it is, writes to a sink (a folder, a zip, memory),
   acknowledges written bytes, and can say where to resume after a dropped connection. */
import { CHUNK, HIGH, LOW, WINDOW, encodeFrame, manifestParts, plan, planBytes } from './protocol.mjs';

/** What is read from disk at once; split into frames. */
const READ = 1024 * 1024;
/** How often the receiver acknowledges, in bytes written. */
const ACK_EVERY = 512 * 1024;

export class Stopped extends Error { constructor() { super('stopped'); this.name = 'Stopped'; } }

/** A data channel as the engines use it: JSON or bytes out, and a wait while its buffer is full. */
export function wire(channel) {
  channel.binaryType = 'arraybuffer';
  channel.bufferedAmountLowThreshold = LOW;
  const waiters = new Set();
  const wake = () => { for (const w of [...waiters]) w(); waiters.clear(); };
  channel.addEventListener('bufferedamountlow', wake);
  channel.addEventListener('close', wake);
  return {
    channel,
    get open() { return channel.readyState === 'open'; },
    json(message) { if (channel.readyState === 'open') channel.send(JSON.stringify(message)); },
    bytes(buffer) { if (channel.readyState !== 'open') throw new Stopped(); channel.send(buffer); },
    async drain() {
      while (channel.readyState === 'open' && channel.bufferedAmount > HIGH) await new Promise((ok) => { waiters.add(ok); setTimeout(ok, 1000); });
      if (channel.readyState !== 'open') throw new Stopped();
    }
  };
}

export class Outbox {
  /**
   * @param {{ manifest: object, files: Blob[], thumbs?: Array<{ entry: number, data: string }> }} offer
   * @param {{ onProgress?: (o: Outbox) => void, onState?: (state: string, o: Outbox) => void }} hooks
   */
  constructor(offer, hooks = {}) {
    this.manifest = offer.manifest;
    this.files = offer.files;
    /** The manifest as messages (protocol.packManifest), when the offer brings them packed. */
    this.parts = offer.parts || null;
    this.thumbs = offer.thumbs || [];
    this.hooks = hooks;
    this.state = 'offered';
    this.run = 0;
    this.sent = 0;
    this.acked = 0;
    this.planned = 0;
    this.paused = false;
    this.wakeups = new Set();
    /** Files that could not be read when their turn came (moved or deleted since they were picked): not sent. */
    this.skipped = [];
  }

  /** Tells the other side about the files. Again after a reconnection, so it can resume. */
  announce(w) {
    w.json({ t: 'summary', id: this.manifest.id, name: String(this.manifest.name || '').slice(0, 200), files: this.manifest.entries.length, total: this.manifest.total });
    for (const m of this.parts || manifestParts(this.manifest)) w.json(m);
    for (const t of this.thumbs) w.json({ t: 'thumb', id: this.manifest.id, entry: t.entry, data: t.data });
  }

  set(state) { this.state = state; this.hooks.onState?.(state, this); }
  wake() { for (const w of [...this.wakeups]) w(); this.wakeups.clear(); }
  nap(ms = 1000) { return new Promise((ok) => { this.wakeups.add(ok); setTimeout(ok, ms); }); }

  /** The receiver's acceptance: { skip, from, done }. A new one (a resume) replaces a run in progress. */
  async accept(w, { skip = [], from = [0, 0], done = 0 } = {}) {
    const run = ++this.run;
    this.wake();
    const steps = plan(this.manifest, skip, from);
    this.planned = done + planBytes(steps);
    this.sent = done;
    this.acked = done;
    this.set(this.paused ? 'paused' : 'sending');
    try {
      files: for (const { entry, offset } of steps) {
        const file = this.files[entry.id];
        /** The file being sent now, for the page to show (looking it up from the bytes would walk the whole list). */
        this.current = entry;
        if (entry.size === 0) { await this.gate(w, run); w.bytes(encodeFrame(entry.id, 0)); continue; }
        let at = offset;
        while (at < entry.size) {
          await this.gate(w, run);
          const end = Math.min(entry.size, at + READ);
          let buf;
          try { buf = new Uint8Array(await file.slice(at, end).arrayBuffer()); } catch (cause) {
            // Not there any more (moved, deleted) before a byte of it went: left out, and the rest goes on. Gone midway,
            // half a file would be wrong: the transfer stops.
            if (at === 0) {
              if (run !== this.run) throw new Stopped();
              if (!this.skipped.some((x) => x.path === entry.path)) this.skipped.push({ path: entry.path, error: cause?.name || 'Error' });
              this.planned -= entry.size;
              w.json({ t: 'skip', id: this.manifest.id, entry: entry.id, why: String(cause?.name || 'Error').slice(0, 40) });
              this.hooks.onProgress?.(this);
              continue files;
            }
            throw Object.assign(new Error('read_error', { cause }), { path: entry.path });
          }
          if (buf.byteLength !== end - at) throw Object.assign(new Error('read_error'), { path: entry.path });
          for (let p = 0; p < buf.byteLength; p += CHUNK) {
            await this.gate(w, run);
            const part = buf.subarray(p, p + CHUNK);
            w.bytes(encodeFrame(entry.id, at + p, part));
            this.sent += part.byteLength;
          }
          at = end;
          this.hooks.onProgress?.(this);
        }
      }
      if (run !== this.run) return;
      w.json({ t: 'done', id: this.manifest.id });
      this.set('sent');
    } catch (e) {
      if (e instanceof Stopped || run !== this.run) return;
      w.json({ t: 'cancel', id: this.manifest.id, why: 'read_error' });
      this.error = e;
      this.set('failed');
    }
  }

  /** Waits while paused, while the receiver is WINDOW behind, or while the channel is full; stops a replaced run. */
  async gate(w, run) {
    for (;;) {
      if (run !== this.run || this.state === 'canceled') throw new Stopped();
      if (this.paused) { await this.nap(); continue; }
      if (this.sent - this.acked > WINDOW) { await this.nap(250); continue; }
      break;
    }
    await w.drain();
    if (run !== this.run) throw new Stopped();
  }

  ack(bytes) { if (bytes > this.acked) { this.acked = Math.min(bytes, this.planned); this.wake(); this.hooks.onProgress?.(this); } }
  pause() { this.paused = true; if (this.state === 'sending') this.set('paused'); }
  resume() { this.paused = false; if (this.state === 'paused') this.set('sending'); this.wake(); }
  cancel() { this.run++; this.set('canceled'); this.wake(); }
  saved() { this.acked = this.planned; this.set('saved'); }
}

/** Why writing stopped, as the other side and the page say it. */
export const whyOf = (e) => ({ NotAllowedError: 'no_permission', QuotaExceededError: 'disk_full', NotFoundError: 'folder_gone' })[e?.name] || 'write_error';

export class Inbox {
  /**
   * @param {object} manifest checked (protocol.checkManifest)
   * @param {{ open(entry): Promise<{ write(b: Uint8Array): Promise<void>|void, close(): Promise<void>|void }>, finish(): Promise<any>, abort?(): Promise<void>|void }} sink
   */
  constructor(manifest, sink, hooks = {}) {
    this.manifest = manifest;
    this.sink = sink;
    this.hooks = hooks;
    this.steps = [];
    this.index = 0;
    this.offset = 0;
    this.written = 0;
    this.planned = 0;
    this.writer = null;
    this.ackedAt = 0;
    this.chain = Promise.resolve();
    this.state = 'offered';
    /** Files the sender could not read (its 'skip'): listed with the sink's problems at the end. */
    this.missing = [];
  }

  set(state) { this.state = state; this.hooks.onState?.(state, this); }

  /** Starts receiving: everything but `skip` (ranges). Returns the accept message for the sender. */
  accept(skip = []) {
    this.skip = skip;
    this.steps = plan(this.manifest, skip);
    this.planned = planBytes(this.steps);
    this.set('receiving');
    return { t: 'accept', id: this.manifest.id, skip, from: [this.steps[0]?.entry.id ?? 0, 0] };
  }

  /** The accept message that resumes after a dropped connection: from the entry and byte it got to. */
  resumeMessage() {
    const step = this.steps[this.index];
    return { t: 'accept', id: this.manifest.id, skip: this.skip || [], from: step ? [step.entry.id, this.offset] : [this.manifest.entries.length, 0], done: this.written };
  }

  /** A data frame; handled strictly one after another. */
  frame(f, w) {
    this.chain = this.chain.then(() => this.take(f, w)).catch((e) => this.fail(e, w));
    return this.chain;
  }

  async take(f, w) {
    if (this.state !== 'receiving') return;
    const step = this.steps[this.index];
    if (!step) return;
    // A frame from before a resume, or for an earlier file: already written.
    if (f.id !== step.entry.id) return;
    const end = f.offset + f.data.byteLength;
    if (f.offset > this.offset) return; // a gap: the sender went ahead of us; the resume message sorts it out
    if (end < this.offset || (end === this.offset && step.entry.size !== 0)) return;
    if (!this.writer) this.writer = await this.sink.open(step.entry);
    const data = f.data.subarray(this.offset - f.offset);
    if (this.offset + data.byteLength > step.entry.size) throw new Error('too_long');
    if (data.byteLength) await this.writer.write(data);
    this.offset += data.byteLength;
    this.written += data.byteLength;
    if (this.offset === step.entry.size) {
      await this.writer.close();
      this.writer = null;
      this.index += 1;
      this.offset = 0;
    }
    if (this.written - this.ackedAt >= ACK_EVERY || this.index === this.steps.length) {
      this.ackedAt = this.written;
      w.json({ t: 'ack', id: this.manifest.id, bytes: this.written });
    }
    this.hooks.onProgress?.(this);
  }

  /** The sender could not read this file (gone since it was picked): it is left out, in order with the frames. */
  leaveOut(entryId, why = '') {
    this.chain = this.chain.then(() => {
      const step = this.steps[this.index];
      if (this.state !== 'receiving' || !step || step.entry.id !== entryId || this.offset !== 0 || this.writer) return;
      this.missing.push({ path: step.entry.path, error: 'unreadable', message: String(why).slice(0, 40), as: null });
      this.planned -= step.entry.size;
      this.index += 1;
      this.hooks.onProgress?.(this);
    }).catch((e) => this.fail(e));
    return this.chain;
  }

  /** The sender says it sent everything; when all of it is written, the sink finishes (a zip closes, a folder is done). */
  done(w) {
    this.chain = this.chain.then(async () => {
      if (this.state !== 'receiving') return;
      if (this.index < this.steps.length) { w.json(this.resumeMessage()); return; }
      this.result = await this.sink.finish();
      if (this.missing.length) {
        const problems = [...(this.result?.problems || []), ...this.missing].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
        this.result = { ...this.result, problems };
      }
      this.set('saved');
      w.json({ t: 'saved', id: this.manifest.id });
    }).catch((e) => this.fail(e, w));
    return this.chain;
  }

  async fail(e, w) {
    if (this.state === 'failed' || this.state === 'canceled') return;
    // Which file it was, for the person and for the report.
    if (e && typeof e === 'object' && !e.path) try { e.path = this.steps[this.index]?.entry.path; } catch { /* frozen */ }
    this.error = e;
    this.set('failed');
    w?.json({ t: 'cancel', id: this.manifest.id, why: whyOf(e) });
    try { await this.sink.abort?.(); } catch { /* nothing more to do */ }
  }

  async cancel() {
    this.set('canceled');
    await this.chain.catch(() => {});
    try { await this.sink.abort?.(); } catch { /* nothing more to do */ }
  }
}
