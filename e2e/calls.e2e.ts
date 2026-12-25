// Calls between people who chose to connect directly, on bad networks: no direct way through, a server that goes away for a moment, and a phone that changes network.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dir = mkdtempSync(join(tmpdir(), 'cv-calls-')), opts = { rateLimit: false, dbPath: join(dir, 'c.db'), dataDir: dir };
let app = await createApp(opts); const port = app.port, base = `http://localhost:${port}`;
const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
const free = await chromium.launch({ args }), walled = await chromium.launch({ args: [...args, '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'] }); // a network where WebRTC cannot send anything
const open = async (b: any, token: string, o: any = {}) => { const p = await (await b.newContext({ ...o, permissions: ['microphone', 'camera'] })).newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e: Error) => { throw e; }); await p.addInitScript((t: string) => { localStorage.setItem('cc_token', t); localStorage.setItem('cc_prefs', JSON.stringify({ route: 'direct' })); const w = window as any, Real = w.RTCPeerConnection; w.pcs = []; w.RTCPeerConnection = class extends Real { constructor(...x: any[]) { super(...x); w.pcs.push(this); } }; }, token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); return p; };
const join_ = async (p: any, phone = false) => { if (phone) await p.tap('#phoneChannels'); await p.locator('button:has-text("lounge")').first().click(); await p.waitForFunction(() => document.querySelector('#callbar b')!.textContent === 'In a call', undefined, { timeout: 30000 }); };
/** What really comes out of the other person's audio element, as the share of moments with sound in it, and its loudest point. */
const listen = (p: any, ms = 3000) => p.evaluate(async (ms: number) => {
  const s = (document.querySelector('#audio audio') as any)?.srcObject; if (!s) return { on: 0, peak: 0 }; const ac = new AudioContext(), an = ac.createAnalyser(); an.fftSize = 2048; ac.createMediaStreamSource(s).connect(an); const b = new Float32Array(2048); let on = 0, n = 0, peak = 0;
  for (const t = performance.now(); performance.now() - t < ms;) { an.getFloatTimeDomainData(b); let m = 0; for (const v of b) m = Math.max(m, Math.abs(v)); peak = Math.max(peak, m); n++; if (m > .02) on++; await new Promise((r) => setTimeout(r, 20)); } await ac.close(); return { on: on / n, peak };
}, ms);
const hears = async (p: any, who: string, ms = 15000) => { const t = Date.now(); let last; while (Date.now() - t < ms) { last = await listen(p, 2500); if (last.peak > .05 && last.on > .03) return Date.now() - t; } throw new Error(`${who} hears nothing: ${JSON.stringify(last)} ${JSON.stringify(await p.evaluate(async () => ({ r: (window as any).__converune.relayed(), s: await (window as any).__converune.voiceStats() })))}`); };
const relayed = (p: any) => p.evaluate(() => (window as any).__converune.relayed()), stats = (p: any) => p.evaluate(() => (window as any).__converune.voiceStats());
try {
  const a = await reg(base, 'maya'), b = await reg(base, 'otis'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data; await call(base, 'POST', `/communities/${c.id}/channels`, a.token, { name: 'Lounge', kind: 'voice' });
  const inv = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code; await call(base, 'POST', `/invites/${inv}/join`, b.token);

  // 1. nothing gets through directly: both still hear each other, and the screen says so
  { const A = await open(walled, a.token), B = await open(walled, b.token, devices['iPhone 14']); await join_(A); await join_(B, true); const t = Date.now(); A.waitForFunction(() => (window as any).__converune.relayed()[0]?.pieces > 0).then(() => console.log('  first relayed speech after', Date.now() - t, 'ms'), () => {});
    await Promise.all([hears(A, 'maya', 25000), hears(B, 'otis', 25000)]); console.log('  blocked network: heard after about', Date.now() - t, 'ms');
    assert.notEqual((await stats(A))[0].state, 'connected'); await A.waitForSelector('#voicepeople .chip:has-text("otis"):has-text("through this server")');
    await B.tap('#cmute'); await A.waitForTimeout(1500); const n = (await relayed(A))[0].pieces; await A.waitForTimeout(1500); assert.ok((await relayed(A))[0].pieces - n <= 1, 'muted means nothing is sent'); await B.tap('#cmute'); await hears(A, 'maya after unmute');
    await B.evaluate(() => (window as any).__converune.cut()); await B.waitForFunction(() => document.querySelector('#callbar b')!.textContent === 'Reconnecting…'); await B.waitForFunction(() => document.querySelector('#callbar b')!.textContent === 'In a call'); await Promise.all([hears(A, 'maya after a drop'), hears(B, 'otis after a drop')]);
    await B.tap('#cleave'); await A.waitForFunction(() => !document.querySelector('#voicepeople')!.textContent!.includes('otis')); await A.context().close(); await B.context().close(); }

  // 2. a normal network is direct, and stays up while the server restarts
  { const A = await open(free, a.token), B = await open(free, b.token); await join_(A); await join_(B); await hears(A, 'maya direct'); await A.waitForTimeout(7000); assert.deepEqual(await relayed(A), [], 'no relay when it is not needed');
    const was = (await stats(A))[0]; assert.equal(was.state, 'connected'); await app.close(); await A.waitForFunction(() => document.querySelector('#voicebar .vtxt b')!.textContent === 'Reconnecting…');
    const during = await listen(A, 2500); assert.ok(during.peak > .05, 'still talking while the server is away'); app = await createApp({ ...opts, port });
    for (const p of [A, B]) await p.waitForFunction(() => document.querySelector('#voicebar .vtxt b')!.textContent === 'Voice connected'); await A.waitForTimeout(9500); const now = (await stats(A))[0]; assert.equal(now?.state, 'connected'); assert.ok(now.bytes > was.bytes, 'it is the same connection, not a new one'); await Promise.all([hears(A, 'maya after restart'), hears(B, 'otis after restart')]);
    assert.equal((await B.locator('#voicepeople .chip').count()), 2);

    // 3. one person's connection drops for a moment: the other sees nobody leave
    await A.evaluate(() => { (window as any).left = 0; new MutationObserver(() => { if (!document.querySelector('#voicepeople')!.textContent!.includes('otis')) (window as any).left++; }).observe(document.querySelector('#voicepeople')!, { childList: true }); });
    await B.evaluate(() => (window as any).__converune.cut()); await B.waitForFunction(() => document.querySelector('#voicebar .vtxt b')!.textContent === 'Reconnecting…'); await B.waitForFunction(() => document.querySelector('#voicebar .vtxt b')!.textContent === 'Voice connected'); await hears(B, 'otis after a blip'); assert.equal(await A.evaluate(() => (window as any).left), 0);

    // 4. the direct way breaks for good: the relay takes over
    await A.evaluate(() => { for (const pc of (window as any).pcs) pc.close(); }); // the other side only notices that nothing arrives any more
    const lost = Date.now(); await A.waitForFunction(() => (window as any).__converune.relayed()[0]?.pieces > 0, undefined, { timeout: 40000 }); console.log('  direct way lost: relay carried speech after', Date.now() - lost, 'ms'); await Promise.all([hears(A, 'maya after losing the direct way', 40000), hears(B, 'otis after losing the direct way', 40000)]); assert.ok((await relayed(A))[0].open);

    // 5. closing the app without leaving frees the place
    await B.context().close(); await A.waitForFunction(() => !document.querySelector('#voicepeople')!.textContent!.includes('otis'), undefined, { timeout: 25000 }); }
  // 6. joining while a camera is on: whichever way round, and on a slow device, it is seen every time
  for (const [x, y] of [[a, b], [b, a]]) { const A = await open(free, x.token), B = await open(free, y.token); await B.evaluate(() => { const f = RTCPeerConnection.prototype.setRemoteDescription; RTCPeerConnection.prototype.setRemoteDescription = async function (d: any) { if (d?.type === 'answer') await new Promise((r) => setTimeout(r, 60)); return (f as any).call(this, d); }; });
    await join_(A); await A.click('#vcam'); await A.waitForSelector('#stage .tile.camera'); for (let i = 0; i < 4; i++) { await join_(B); await B.waitForSelector('#stage .tile.camera video', { timeout: 8000 }); await B.click('#vleave'); await B.waitForTimeout(300); } await A.context().close(); await B.context().close(); }
  console.log('calls: blocked networks, restarts, drops and lost paths OK');
} finally { await free.close(); await walled.close(); await app.close(); rmSync(dir, { recursive: true, force: true }); }
