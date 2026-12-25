// How a call is doing, in plain words, and the devices it uses. Everything is measured in this browser and stays here; the report people can copy has no names and no addresses.
const pct = (x) => Math.round(x * 100);
/** Turns two readings of a connection into what matters for a voice: how much got lost, how late it is, how much had to be guessed. */
export function reading(now, before) {
  let lost = 0, got = 0, hidden = 0, total = 0, jitter = null, rtt = null, theirs = null, bytes = 0, frames = 0;
  for (const r of now.values()) {
    const b = before?.get(r.id);
    if (r.type === 'inbound-rtp' && r.kind === 'audio') { lost += Math.max(0, (r.packetsLost ?? 0) - (b?.packetsLost ?? 0)); got += (r.packetsReceived ?? 0) - (b?.packetsReceived ?? 0); hidden += (r.concealedSamples ?? 0) - (r.silentConcealedSamples ?? 0) - ((b?.concealedSamples ?? 0) - (b?.silentConcealedSamples ?? 0)); total += (r.totalSamplesReceived ?? 0) - (b?.totalSamplesReceived ?? 0); jitter = Math.max(jitter ?? 0, r.jitter ?? 0); }
    if (r.type === 'inbound-rtp') { bytes += (r.bytesReceived ?? 0) - (b?.bytesReceived ?? 0); if (r.kind === 'video') frames += r.framesPerSecond ?? 0; }
    if (r.type === 'remote-inbound-rtp' && r.kind === 'audio') theirs = Math.max(theirs ?? 0, r.fractionLost ?? 0);
    if (r.type === 'candidate-pair' && (r.nominated || r.selected) && r.state === 'succeeded' && r.currentRoundTripTime !== undefined) rtt = r.currentRoundTripTime;
  }
  return { loss: lost + got > 0 ? lost / (lost + got) : 0, guessed: total > 0 ? Math.max(0, hidden / total) : 0, jitter, rtt, theirLoss: theirs, bytes, frames };
}
/** good, fair or poor, with the reason that matters most and what helps. */
export function grade(r) {
  if (r.state === 'connecting') return { level: 'fair', why: 'Still finding a way to them.' };
  const worst = Math.max(r.loss ?? 0, r.guessed ?? 0);
  if (worst > 0.08) return { level: 'poor', why: `About ${pct(worst)}% of their voice is lost on the way.`, help: 'Move closer to your Wi-Fi or use a cable. If you hear everybody else well, the trouble is on their side.' };
  if ((r.theirLoss ?? 0) > 0.08) return { level: 'poor', why: `They lose about ${pct(r.theirLoss)}% of your voice.`, help: 'Your upload may be full. Stop uploads and your camera, or move closer to your Wi-Fi.' };
  if ((r.rtt ?? 0) > 0.6) return { level: 'poor', why: `Everything takes ${(r.rtt).toFixed(1)} seconds there and back.`, help: 'A VPN or a busy connection often causes this.' };
  if (worst > 0.02 || (r.theirLoss ?? 0) > 0.03) return { level: 'fair', why: 'Small pieces go missing now and then.' };
  if ((r.rtt ?? 0) > 0.3 || (r.jitter ?? 0) > 0.06) return { level: 'fair', why: 'There is a noticeable delay.' };
  return { level: 'good', why: r.relay ? 'Clear. Voice goes through the server, locked between the two of you.' : 'Clear.' };
}
/** Whether plugging something in or out should change what a call uses. `was` and `is` are device lists, `chosen` the one picked in settings. */
export function deviceChange(was, is, chosen, current) {
  const there = (l, id) => l.some((x) => x.deviceId === id); if (chosen) return there(is, chosen) ? (current !== chosen ? 'use' : null) : there(was, chosen) ? 'lost' : null;
  const std = (l) => l.find((x) => x.deviceId === 'default')?.groupId ?? l[0]?.groupId; return std(was) !== std(is) ? 'use' : null;
}

export function createCalls(k) {
  const { S, el, btn, ask, toast, copyText } = k; const WORD = { good: 'Good', fair: 'So-so', poor: 'Poor' };
  let last = new Map(), timer = 0, server = null, weak = new Map(), box = null;
  async function measure() {
    const v = S.voice; if (!v) return stop(); const seen = new Map(), rows = [];
    server = await k.pingTime();
    if (v.forwarder) { const s = await v.forwarder.connections().catch(() => []), all = new Map(s.flatMap((r) => [...r])); seen.set('server', all); rows.push({ id: null, name: 'The call server', state: s.length ? 'connected' : 'connecting', ...reading(all, last.get('server')) }); }
    for (const [id, p] of v.peers) {
      const relay = v.relay?.people?.get(id), direct = p.pc.connectionState === 'connected';
      if (direct) { const now = new Map(await p.pc.getStats()); seen.set(id, now); rows.push({ id, name: k.nameOf(id), state: 'connected', ...reading(now, last.get(id)) }); }
      else if (relay?.open) { const b = last.get('r' + id) ?? { seen: 0, pieces: 0 }, now = { seen: relay.seen, pieces: relay.pieces }, n = now.seen - b.seen, got = now.pieces - b.pieces; seen.set('r' + id, now); rows.push({ id, name: k.nameOf(id), state: 'connected', relay: true, loss: n > 0 ? Math.max(0, 1 - got / n) : 0, rtt: server === null ? null : server * 2 }); }
      else rows.push({ id, name: k.nameOf(id), state: 'connecting' });
    }
    if (S.voice !== v) return; last = seen; for (const r of rows) { r.grade = grade(r); const bad = r.grade.level === 'poor' ? (weak.get(r.id) ?? 0) + 1 : 0; weak.set(r.id, bad); v.weak ??= new Set(); const was = v.weak.has(r.id); if (bad >= 2) v.weak.add(r.id); else if (!bad) v.weak.delete(r.id); if (was !== v.weak.has(r.id)) k.drawPeople(); }
    if (box?.isConnected) draw(rows); return rows;
  }
  function start() { stop(); last = new Map(); weak = new Map(); timer = setInterval(() => measure().catch((e) => console.warn('call quality', e?.name)), 4000); }
  function stop() { clearInterval(timer); timer = 0; }
  const path = (v) => (v.forwarder ? 'Through this server, which forwards sound and pictures. Its operator could access them.' : v.hide ? 'Your IP address is hidden from everybody in this call.' : 'Directly between you. The others can see your IP address.');
  function draw(rows) {
    const v = S.voice; if (!v) return;
    box.replaceChildren(el('p', { textContent: path(v) }), rows.length ? el('ul', { className: 'callrows' }, ...rows.map((r) => el('li', {}, el('span', { className: 'grade ' + r.grade.level, textContent: WORD[r.grade.level] }), el('div', {}, el('b', { textContent: r.name }), el('p', { textContent: r.grade.why }), r.grade.help ? el('p', { className: 'fine', textContent: r.grade.help }) : null, el('small', { className: 'fine', textContent: [r.rtt != null ? `${Math.round(r.rtt * 1000)} ms there and back` : '', `${pct(r.loss ?? 0)}% lost`, r.frames ? `${Math.round(r.frames)} pictures a second` : ''].filter(Boolean).join(', ') }))))) : el('p', { textContent: 'You are the only one here. As soon as somebody joins, you see how well you hear each other.' }));
    box.report = { when: new Date().toISOString(), app: S.config?.build ?? '', way: v.forwarder ? 'forwarded' : v.solo ? 'voice relay' : v.hide ? 'hidden' : 'direct', server_ms: server === null ? null : Math.round(server * 1000), online: navigator.onLine, network: navigator.connection?.effectiveType ?? null, microphone: v.listening ? 'none' : v.stream.getAudioTracks()[0]?.readyState ?? 'none', muted: S.mic.muted, sound: v.ac?.state ?? null,
      people: rows.map((r, i) => ({ person: i + 1, state: r.state, relay: !!r.relay, lost: pct(r.loss ?? 0), guessed: pct(r.guessed ?? 0), they_lose: r.theirLoss == null ? null : pct(r.theirLoss), rtt_ms: r.rtt != null ? Math.round(r.rtt * 1000) : null, jitter_ms: r.jitter != null ? Math.round(r.jitter * 1000) : null })) };
  }
  async function show() {
    const v = S.voice; if (!v) return toast('Join a call first'); box = el('div', { 'aria-live': 'off' }, el('p', { textContent: 'Measuring…' }));
    const meter = el('div', { className: 'meter', role: 'img', 'aria-label': 'Your microphone level' }, el('i')), live = setInterval(() => { if (!meter.isConnected || S.voice !== v) return clearInterval(live); const m = v.meters.get(S.me.id); let sum = 0; if (m) for (const x of m.buf) { const d = (x - 128) / 128; sum += d * d; } meter.style.setProperty('--lv', m ? Math.min(1, Math.sqrt(sum / m.buf.length) * 4) : 0); }, 100);
    const said = v.listening ? 'You joined without a microphone. Press the microphone button to turn one on.' : S.mic.muted ? 'You are muted, so nobody hears you.' : 'Speak: the bar should move. If it does not, choose another microphone.';
    setTimeout(() => measure().then(() => setTimeout(() => measure().catch(() => {}), 1500)).catch(() => {}), 50);
    await ask('Call', [], { content: el('div', { className: 'callpanel' }, box, el('h3', { textContent: 'Your devices' }), ...k.deviceFields(), el('p', { textContent: said }), meter, el('div', { className: 'row' }, btn('Connect again', () => { k.reconnectCall(); toast('Connecting again…'); }), btn('Copy report', () => copyText(JSON.stringify(box.report ?? {}, null, 1), 'Report copied. It has no names or addresses')))) }); clearInterval(live); box = null;
  }
  // ---------- devices that come and go ----------
  let lists = null; const kinds = (l) => ({ mic: l.filter((x) => x.kind === 'audioinput'), spk: l.filter((x) => x.kind === 'audiooutput') });
  async function devices(first) {
    const now = kinds(await navigator.mediaDevices.enumerateDevices()), was = lists; lists = now; const v = S.voice; if (!v || !was || first) return;
    const mic = v.listening ? null : deviceChange(was.mic, now.mic, k.prefs.micId, v.stream.getAudioTracks()[0]?.getSettings().deviceId), spk = deviceChange(was.spk, now.spk, k.prefs.speakerId, '');
    if (mic) { await k.switchMic(); if (S.voice === v) toast(mic === 'lost' ? 'Your microphone was unplugged. The call uses the standard one now.' : 'Using ' + (v.stream.getAudioTracks()[0]?.label || 'the new microphone')); }
    if (spk) k.applySpeaker(spk === 'lost');
  }
  const heard = () => devices().catch(() => {}); let listening = false;
  return { show, start() { start(); devices(true).catch(() => {}); if (!listening) { listening = true; navigator.mediaDevices.addEventListener?.('devicechange', heard); } }, stop, measure };
}
