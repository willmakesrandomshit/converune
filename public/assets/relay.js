// Voice for people whose networks will not let them reach each other. Speech goes through this server's own connection,
// locked for each listener with keys the two browsers agree on, so the server passes on sound it cannot play.
const BIAS = 132, CLIP = 32635, enc = new TextEncoder();
export function squeeze(pcm, end) { // 8 bits a sample (G.711 mu-law), after one byte that says whether this ends a stretch of speech
  const out = new Uint8Array(pcm.length + 1); out[0] = end ? 1 : 0;
  for (let i = 0; i < pcm.length; i++) {
    let s = Math.max(-CLIP, Math.min(CLIP, Math.round(pcm[i] * 32767))); const sign = s < 0 ? 0x80 : 0; if (sign) s = -s; s += BIAS;
    const e = 31 - Math.clz32(s) - 7; out[i + 1] = ~(sign | (e << 4) | ((s >> (e + 3)) & 15));
  }
  return out;
}
export function unsqueeze(bytes) {
  const pcm = new Float32Array(bytes.length - 1);
  for (let i = 0; i < pcm.length; i++) { const u = ~bytes[i + 1] & 255, e = (u >> 4) & 7, s = (((u & 15) << 3) + BIAS << e) - BIAS; pcm[i] = (u & 0x80 ? -s : s) / 32768; }
  return pcm;
}
const idBytes = (id) => Uint8Array.from(id.replaceAll('-', '').match(/../g), (h) => parseInt(h, 16));
const idText = (b) => { const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-'); };
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))), raw = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const iv = (n) => { const b = new Uint8Array(12); new DataView(b.buffer).setBigUint64(4, BigInt(n)); return b; };

export class Relay {
  /** `post` sends bytes, `signal` sends a small message to one person. */
  constructor({ me, ac, stream, post, signal }) {
    Object.assign(this, { me, ac, post, signal, people: new Map(), quiet: 99, before: [] });
    this.ready = ac.audioWorklet.addModule(new URL('./relay-worklet.js' + new URL(import.meta.url).search, import.meta.url)).then(() => {
      if (this.over) return;
      this.mic = new AudioWorkletNode(ac, 'cv-mic', { numberOfInputs: 1, numberOfOutputs: 1 }); this.mic.port.onmessage = (e) => this.#heard(e.data);
      this.mic.connect(ac.destination); // it only ever outputs silence, but audio nodes need somewhere to go to be run
      this.setMic(this.stream ?? stream);
    });
  }
  setMic(stream) { this.stream = stream; if (!this.mic) return; this.from?.disconnect(); this.from = this.ac.createMediaStreamSource(stream); this.from.connect(this.mic); }
  has(id) { return this.people.has(id); }
  /** Starts sending to someone and returns the stream their voice will arrive on. */
  start(id) {
    const had = this.people.get(id); if (had) return had.out.stream;
    const p = { out: this.ac.createMediaStreamDestination(), sent: 0, seen: 0, line: Promise.resolve(), pieces: 0 }; this.people.set(id, p);
    p.mine = crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    p.mine.then((k) => crypto.subtle.exportKey('raw', k.publicKey)).then((k) => { if (this.people.get(id) === p) { p.pub = b64(k); this.signal(id, { relay: { key: p.pub } }); } });
    this.ready.then(() => { if (this.people.get(id) !== p) return; p.play = new AudioWorkletNode(this.ac, 'cv-voice', { numberOfInputs: 0, outputChannelCount: [1] }); p.play.connect(p.out); });
    return p.out.stream;
  }
  /** The other side's key. Each direction gets a key of its own. */
  async agree(id, theirs) {
    const p = this.people.get(id); if (!p || p.theirs === theirs) return false; p.theirs = theirs;
    const pub = await crypto.subtle.importKey('raw', raw(theirs), { name: 'ECDH', namedCurve: 'P-256' }, false, []), mine = await p.mine;
    const secret = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, mine.privateKey, 256), 'HKDF', false, ['deriveKey']);
    const make = (who, use) => crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('converune-voice-v1'), info: enc.encode(who) }, secret, { name: 'AES-GCM', length: 128 }, false, [use]);
    const [out, back, show, watch] = await Promise.all([make(this.me, 'encrypt'), make(id, 'decrypt'), make(this.me + ':pictures', 'encrypt'), make(id + ':pictures', 'decrypt')]); if (p.theirs !== theirs) return false;
    p.lock = out; p.open = back; p.showLock = show; p.showOpen = watch; p.seen = 0; p.showSeen = 0; return true;
  }
  again(id) { const p = this.people.get(id); if (p?.pub) this.signal(id, { relay: { key: p.pub } }); }
  #heard(pcm) {
    let sum = 0; for (const v of pcm) sum += v * v;
    const loud = Math.sqrt(sum / pcm.length) > .003; // nothing is sent while nobody speaks
    if (loud) { if (this.quiet > 12) for (const b of this.before) this.#send(b, false); this.quiet = 0; } else this.quiet++;
    if (this.quiet <= 12) this.#send(pcm, this.quiet === 12);
    this.before = [...this.before, pcm].slice(-2); // so the start of the first word is not cut off
  }
  #send(pcm, end) {
    const body = squeeze(pcm, end);
    for (const [id, p] of this.people) if (p.lock) {
      const n = ++p.sent, sealed = crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv(n) }, p.lock, body);
      p.line = p.line.then(async () => { const c = new Uint8Array(await sealed), f = new Uint8Array(24 + c.length); f.set(idBytes(id)); new DataView(f.buffer).setBigUint64(16, BigInt(n)); f.set(c, 24); if (this.people.get(id) === p) this.post(f); }).catch(() => {});
    }
  }
  async receive(data) {
    const f = new Uint8Array(data); if (f.length < 41) return; const id = idText(f.subarray(0, 16)), p = this.people.get(id); if (!p?.open) return;
    const n = Number(new DataView(f.buffer).getBigUint64(16)); if (n <= p.seen) return; p.seen = n; // each piece once, and in order
    try { const b = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv(n) }, p.open, f.subarray(24))); p.pieces++; p.play?.port.postMessage({ pcm: unsqueeze(b), end: b[0] === 1 }); } catch { /* not from them */ }
  }
  /** Camera and screen use the same agreement with keys and counters of their own (pictures.js sends them). */
  async seal(id, body) {
    const p = this.people.get(id); if (!p?.showLock) return null;
    const n = p.showSent = (p.showSent ?? 0) + 1, c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv(n) }, p.showLock, body)), f = new Uint8Array(24 + c.length);
    f.set(idBytes(id)); new DataView(f.buffer).setBigUint64(16, BigInt(n)); f.set(c, 24); return f;
  }
  async unseal(data) {
    const f = new Uint8Array(data); if (f.length < 43) return null; const id = idText(f.subarray(0, 16)), p = this.people.get(id); if (!p?.showOpen) return null;
    const n = Number(new DataView(f.buffer).getBigUint64(16)); if (n <= p.showSeen) return null;
    try { const body = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv(n) }, p.showOpen, f.subarray(24))); p.showSeen = n; return { id, n, body }; } catch { return null; }
  }
  stop(id) { const p = this.people.get(id); if (!p) return; this.people.delete(id); p.play?.port.postMessage('stop'); p.play?.disconnect(); }
  close() { this.over = true; for (const id of [...this.people.keys()]) this.stop(id); this.from?.disconnect(); this.mic?.disconnect(); }
}
