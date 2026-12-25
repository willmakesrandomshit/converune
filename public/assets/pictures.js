// Camera and screen for calls where nobody's address may be shown. Frames are encoded here, locked for one person at a time with the
// call relay's keys and passed on by this server, which cannot open them. They have a socket of their own, so voice never waits for them.
const PIECE = 48_000, BIGGEST = 1_500_000, KINDS = ['camera', 'screen'];
const KEY = 1, FIRST = 2, LAST = 4, END = 8;
const CODECS = { 1: 'vp8', 2: 'avc1.42e01f' };
const SHAPE = { camera: { fps: 20, bitrate: 600_000 }, screen: { fps: 10, bitrate: 1_500_000 } };

export const canSend = () => !!(window.VideoEncoder && window.VideoFrame);

/** The largest size within 1280 by 720 with the same shape, in even numbers, which encoders need. */
export function fit(w, h) {
  const s = Math.min(1, 1280 / w, 720 / h);
  return [Math.max(2, Math.round(w * s / 2) * 2), Math.max(2, Math.round(h * s / 2) * 2)];
}

export class Pictures {
  /** `targets` says who needs pictures this way, `show` and `hide` put somebody's picture on screen and take it off. */
  constructor({ url, token, channelId, relay, targets, show, hide, say }) {
    Object.assign(this, { url, token, channelId, relay, targets, show, hide, say, out: new Map(), in: new Map(), lines: new Map(), last: new Map(), waits: 0, queue: Promise.resolve() });
    this.open();
    this.clock = new Worker(new URL('./tick.js' + new URL(import.meta.url).search, import.meta.url));
    this.clock.onmessage = () => this.tick(); this.clock.postMessage(50);
  }
  open() {
    if (this.over) return;
    const ws = this.ws = new WebSocket(this.url); ws.binaryType = 'arraybuffer'; this.ready = false;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'pictures', token: this.token, channelId: this.channelId }));
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') { this.queue = this.queue.then(() => this.receive(e.data)).catch(() => {}); return; }
      const m = JSON.parse(e.data);
      if (m.type === 'pictures.ready') { this.ready = true; this.waits = 0; for (const s of this.out.values()) s.key = true; }
      else if (m.type === 'pictures.full') this.say('Video is resting until next month. Voice still works.');
    };
    ws.onclose = (e) => { this.ready = false; if (!this.over && e.code !== 4409) this.again = setTimeout(() => this.open(), Math.min(15_000, 500 * 2 ** this.waits++)); };
  }

  // ---- sending
  share(kind, stream) {
    if (this.out.has(kind)) this.stop(kind);
    if (!canSend()) return void this.say('This browser cannot send video while your IP address is hidden.');
    const video = document.createElement('video'); video.muted = true; video.playsInline = true; video.srcObject = stream; video.play().catch(() => {});
    this.out.set(kind, { kind, video, canvas: document.createElement('canvas'), encoder: null, size: '', codec: 0, next: 0, keyAt: 0, key: true, seen: '' });
  }
  async encoderFor(s, width, height) {
    for (const codec of [1, 2]) {
      const config = { codec: CODECS[codec], width, height, bitrate: SHAPE[s.kind].bitrate, framerate: SHAPE[s.kind].fps, latencyMode: 'realtime', ...(codec === 2 ? { avc: { format: 'annexb' } } : {}) };
      if (!(await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) continue;
      const encoder = new VideoEncoder({ output: (chunk) => this.send(s, chunk), error: () => { s.encoder = null; s.size = ''; } });
      encoder.configure(config); return { encoder, codec };
    }
    return null;
  }
  async tick() {
    const now = performance.now();
    for (const [id, s] of this.in) if (now - s.at > 6000) this.drop(...id.split(' '));
    if (!this.ready) return;
    const who = this.targets();
    for (const s of this.out.values()) {
      if (s.busy || now < s.next || !who.length || !s.video.videoWidth) continue;
      if (this.ws.bufferedAmount > 600_000) { s.key = true; continue; } // the line is behind: skip, and start clean
      s.next = Math.max(s.next + 1000 / SHAPE[s.kind].fps, now);
      const [w, h] = fit(s.video.videoWidth, s.video.videoHeight);
      if (s.size !== `${w}x${h}` || !s.encoder) {
        s.busy = true; const made = await this.encoderFor(s, w, h).catch(() => null); s.busy = false;
        if (this.out.get(s.kind) !== s) { made?.encoder.close(); continue; }
        if (!made) { this.stop(s.kind); this.say('This browser cannot send video while your IP address is hidden.'); continue; }
        if (s.encoder?.state !== 'closed') s.encoder?.close();
        Object.assign(s, made, { size: `${w}x${h}`, key: true }); s.canvas.width = w; s.canvas.height = h;
      }
      if (s.encoder.encodeQueueSize > 2) continue;
      if (s.seen !== who.join()) { s.seen = who.join(); s.key = true; } // somebody new needs a whole picture to start from
      s.canvas.getContext('2d').drawImage(s.video, 0, 0, w, h);
      const frame = new VideoFrame(s.canvas, { timestamp: Math.round(now * 1000) }), key = s.key || now - s.keyAt > 2000;
      if (key) { s.keyAt = now; s.key = false; }
      s.encoder.encode(frame, { keyFrame: key }); frame.close();
    }
  }
  send(s, chunk) {
    if (chunk.byteLength > BIGGEST) return;
    const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
    const key = chunk.type === 'key' ? KEY : 0;
    for (let at = 0; at < data.length; at += PIECE) {
      const flags = key | (at === 0 ? FIRST : 0) | (at + PIECE >= data.length ? LAST : 0), body = new Uint8Array(3 + Math.min(PIECE, data.length - at));
      body.set([KINDS.indexOf(s.kind), flags, s.codec]); body.set(data.subarray(at, at + PIECE), 3);
      this.post(body);
    }
  }
  post(body) {
    for (const id of this.targets()) {
      const line = (this.lines.get(id) ?? Promise.resolve()).then(async () => { const f = await this.relay.seal(id, body); if (f && this.ws.readyState === 1) this.ws.send(f); }).catch(() => {});
      this.lines.set(id, line);
    }
  }
  stop(kind) {
    const s = this.out.get(kind); if (!s) return; this.out.delete(kind);
    if (s.encoder && s.encoder.state !== 'closed') s.encoder.close(); s.video.srcObject = null;
    if (this.ready) this.post(Uint8Array.of(KINDS.indexOf(kind), END, 0));
  }

  // ---- receiving
  async receive(data) {
    const got = await this.relay.unseal(data); if (!got) return;
    const { id, n, body } = got, kind = KINDS[body[0]], flags = body[1], codec = body[2]; if (!kind) return;
    if (this.last.has(id) && n !== this.last.get(id) + 1) for (const [k, s] of this.in) if (k.startsWith(id + ' ')) { s.parts = null; s.needKey = true; } // something was skipped
    this.last.set(id, n);
    if (flags & END) return this.drop(id, kind);
    if (!window.VideoDecoder) { if (!this.told) { this.told = true; this.say('This browser cannot show video sent this way. Update it to see it.'); } return; }
    const name = `${id} ${kind}`;
    let s = this.in.get(name);
    if (!s) this.in.set(name, s = { parts: null, needKey: true, codec: 0, decoder: null, canvas: document.createElement('canvas'), shown: false, at: performance.now() });
    s.at = performance.now();
    if (flags & FIRST) s.parts = { list: [], size: 0, key: !!(flags & KEY), codec };
    if (!s.parts) return;
    s.parts.list.push(body.subarray(3)); s.parts.size += body.length - 3;
    if (s.parts.size > BIGGEST) { s.parts = null; s.needKey = true; return; }
    if (!(flags & LAST)) return;
    const { list, size, key } = s.parts; s.parts = null;
    if (s.needKey && !key) return;
    if (!CODECS[codec]) return;
    if (!s.decoder || s.decoder.state === 'closed' || s.codec !== codec) {
      if (s.decoder && s.decoder.state !== 'closed') s.decoder.close();
      s.codec = codec; s.decoder = new VideoDecoder({ output: (frame) => this.draw(id, kind, s, frame), error: () => { s.needKey = true; s.decoder = null; } });
      s.decoder.configure({ codec: CODECS[codec], optimizeForLatency: true });
    }
    const all = new Uint8Array(size); let at = 0; for (const p of list) { all.set(p, at); at += p.length; }
    s.needKey = false;
    try { s.decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: Math.round(performance.now() * 1000), data: all })); } catch { s.needKey = true; }
  }
  draw(id, kind, s, frame) {
    const w = frame.displayWidth, h = frame.displayHeight;
    if (this.in.get(`${id} ${kind}`) !== s || w > 2560 || h > 1600) return frame.close(); // nobody gets to make this browser hold a giant picture
    if (s.canvas.width !== w || s.canvas.height !== h) { s.canvas.width = w; s.canvas.height = h; }
    s.canvas.getContext('2d').drawImage(frame, 0, 0); frame.close();
    if (!s.shown) { s.shown = true; this.show(id, kind, s.canvas); }
  }
  drop(id, kind) {
    const name = `${id} ${kind}`, s = this.in.get(name); if (!s) return; this.in.delete(name);
    if (s.decoder && s.decoder.state !== 'closed') s.decoder.close(); if (s.shown) this.hide(id, kind);
  }
  forget(id) { for (const k of KINDS) this.drop(id, k); this.last.delete(id); this.lines.delete(id); }
  close() {
    this.over = true; clearTimeout(this.again); this.clock.terminate(); this.ws.close(1000);
    for (const k of [...this.out.keys()]) { const s = this.out.get(k); this.out.delete(k); if (s.encoder && s.encoder.state !== 'closed') s.encoder.close(); s.video.srcObject = null; }
    for (const name of [...this.in.keys()]) this.drop(...name.split(' '));
  }
}
