// Audio thread of relay.js: cuts the microphone into short pieces, and plays pieces that arrive unevenly as one steady voice.
const RATE = 16000, PIECE = 640; // 40 ms
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.out = new Float32Array(PIECE); this.n = 0; this.sum = 0; this.count = 0; this.phase = 0; }
  process([input]) {
    const x = input[0]; if (!x) return true;
    for (let i = 0; i < x.length; i++) { // average what falls into each output sample: simple, and it keeps high sounds from folding back
      this.sum += x[i]; this.count++; this.phase += RATE / sampleRate;
      if (this.phase >= 1) { this.phase -= 1; this.out[this.n++] = this.sum / this.count; this.sum = this.count = 0; if (this.n === PIECE) { this.port.postMessage(this.out); this.out = new Float32Array(PIECE); this.n = 0; } }
    }
    return true;
  }
}
class Voice extends AudioWorkletProcessor {
  constructor() {
    super(); this.q = []; this.have = 0; this.at = 0; this.last = 0; this.want = 1600; this.playing = false; this.ended = true; this.gone = false; this.calm = 0;
    this.port.onmessage = ({ data }) => { if (data === 'stop') { this.gone = true; return; } if (data.pcm) { this.q.push(data.pcm); this.have += data.pcm.length; } this.ended = !!data.end; };
  }
  next() {
    const a = this.q[0], v = a[this.at++]; this.have--; if (this.at === a.length) { this.q.shift(); this.at = 0; } return v;
  }
  process(_i, [out]) {
    const y = out[0], step = RATE / sampleRate;
    if (!this.playing && (this.have >= this.want || (this.ended && this.have))) { this.playing = true; this.phase = 0; this.next0 = this.next(); }
    while (this.have > this.want + 4800) this.next(); // more than 0.3 s behind: catch up
    for (let i = 0; i < y.length; i++) {
      if (!this.playing) { y[i] = this.last *= .98; continue; }
      y[i] = this.last + (this.next0 - this.last) * this.phase; this.phase += step;
      if (this.phase >= 1) { this.phase -= 1; this.last = this.next0;
        if (this.have) this.next0 = this.next();
        else { this.playing = false; if (!this.ended) { this.want = Math.min(6400, this.want * 1.5); this.calm = 0; } } } // it ran dry in the middle of a word: wait a little longer from now on
    }
    if (++this.calm > 10 * sampleRate / 128) { this.calm = 0; this.want = Math.max(1280, this.want * .85); }
    for (let c = 1; c < out.length; c++) out[c].set(y);
    return !this.gone;
  }
}
registerProcessor('cv-mic', Mic); registerProcessor('cv-voice', Voice);
