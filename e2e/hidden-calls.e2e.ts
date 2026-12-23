// Calls hide everybody's IP address unless they say otherwise: without a relay nothing direct is even tried, with one only the relay's address is ever used.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
import { lanAddress, turnRelay } from '../test/turn-relay.ts';
const dir = mkdtempSync(join(tmpdir(), 'cv-hidden-')), ip = lanAddress(); if (!ip) { console.log('hidden calls: this machine has no network address, skipped'); process.exit(0); }
const turn = await turnRelay(ip), cf = createServer((q, r) => { q.resume(); r.writeHead(201, { 'content-type': 'application/json' }); r.end(JSON.stringify({ iceServers: [{ urls: [turn.url], username: turn.username, credential: turn.credential }] })); }); await new Promise<void>((d) => cf.listen(0, '127.0.0.1', d));
const opts = { rateLimit: false, dbPath: join(dir, 'c.db'), dataDir: dir, turnBase: `http://127.0.0.1:${(cf.address() as AddressInfo).port}` }; let app = await createApp(opts); const port = app.port, base = `http://localhost:${port}`;
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-select-desktop-capture-source=Entire screen'] });
const open = async (token: string, prefs: any = {}) => { const p = await (await browser.newContext({ permissions: ['microphone', 'camera'] })).newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => { throw e; });
  await p.addInitScript(([t, pr]: any) => { localStorage.setItem('cc_token', t); localStorage.setItem('cc_prefs', JSON.stringify(pr)); const w = window as any, Real = w.RTCPeerConnection, send = WebSocket.prototype.send; w.pcs = []; w.said = []; w.RTCPeerConnection = class extends Real { constructor(...x: any[]) { super(...x); w.pcs.push(this); } }; WebSocket.prototype.send = function (d: any) { if (typeof d === 'string' && d.includes('voice.signal')) w.said.push(d); return send.call(this, d); }; }, [token, prefs]);
  await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); await p.locator('button:has-text("lounge")').first().click(); await p.waitForFunction(() => document.querySelector('#voicebar .vtxt b')!.textContent === 'Voice connected' && (window as any).__converune.voiceStats); return p; };
const said = (p: any) => p.evaluate(() => (window as any).said.join('\n')) as Promise<string>, made = (p: any) => p.evaluate(() => (window as any).pcs.length), speech = (p: any) => p.waitForFunction(() => (window as any).__converune.relayed()[0]?.pieces > 5, undefined, { timeout: 20000 });
const frames = (p: any, n = 10) => p.waitForFunction(async (n: number) => (await (window as any).__converune.voiceStats())[0]?.frames > n, n, { timeout: 25000 });
try {
  const a = await reg(base, 'maya'), b = await reg(base, 'otis'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data; await call(base, 'POST', `/communities/${c.id}/channels`, a.token, { name: 'Lounge', kind: 'voice' });
  await call(base, 'POST', `/invites/${(await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code}/join`, b.token);
  // 1. no relay: voice works, no direct connection exists, and pictures say why they are off. Old settings do not weaken it.
  { const A = await open(a.token, { route: 'all' }), B = await open(b.token); await Promise.all([speech(A), speech(B)]);
    assert.deepEqual([await made(A), await made(B)], [0, 0], 'no direct connection is ever opened'); for (const p of [A, B]) assert.ok(!/candidate|"sdp"/.test(await said(p)), 'nothing about how to reach anyone is sent');
    assert.ok(!(await A.textContent('#voicepeople'))!.includes('voice only')); assert.match((await A.textContent('#voicelabel'))!, /IP address hidden/); await A.click('#vcam'); await A.waitForSelector('dialog[open]:has-text("Your IP address is hidden")'); await A.keyboard.press('Escape'); assert.equal(await A.locator('#stage .tile').count(), 0);
    await A.context().close(); await B.context().close(); }
  // 2. somebody who chose to be visible meets somebody hidden: the hidden one still opens nothing, and they still talk
  { const A = await open(a.token, { route: 'direct' }), B = await open(b.token); await Promise.all([speech(A), speech(B)]); assert.equal(await made(B), 0); assert.ok(!/candidate|"sdp"/.test(await said(B))); assert.ok(await made(A) > 0); await A.context().close(); await B.context().close(); }
  // 3. with a relay: voice, camera and screen, all through it
  await app.close(); writeFileSync(join(dir, 'turn.json'), JSON.stringify({ id: 'a'.repeat(32), token: 'fake-turn-token-for-tests' }), { mode: 0o600 }); app = await createApp({ ...opts, port });
  { const A = await open(a.token), B = await open(b.token); await A.waitForFunction(async () => (await (window as any).__converune.voiceStats())[0]?.state === 'connected'); const t = Date.now(); await A.click('#vcam'); await B.waitForSelector('#stage .tile.camera video'); await frames(B); console.log('  camera through the relay after', Date.now() - t, 'ms');
    await A.evaluate(() => { const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720; const g = cv.getContext('2d')!; setInterval(() => { g.fillStyle = `hsl(${Date.now() / 20 % 360} 80% 50%)`; g.fillRect(0, 0, 1280, 720); }, 60); navigator.mediaDevices.getDisplayMedia = async () => (cv as any).captureStream(15); }); await A.click('#vscreen'); await B.waitForSelector('#stage .tile.screen video'); await B.waitForFunction(() => { const v = document.querySelector('#stage .tile.screen video') as HTMLVideoElement; return v.videoWidth > 0 && v.currentTime > .5; });
    for (const [n, p] of [['maya', A], ['otis', B]] as const) {
      const lines = (await said(p)).match(/candidate:[^"\\]+/g) ?? []; assert.ok(lines.length, n); for (const l of lines) { assert.match(l, / typ relay\b/, l); assert.match(l, / raddr 0\.0\.0\.0 rport 0\b/, l); }
      const used = await p.evaluate(async () => { const out: any[] = []; for (const pc of (window as any).pcs) { const s = await pc.getStats(), all = [...s.values()], pair = all.find((x: any) => x.type === 'candidate-pair' && x.nominated); if (pair) out.push([s.get(pair.localCandidateId).candidateType, pc.getConfiguration().iceTransportPolicy]); } return out; }); assert.ok(used.length); for (const u of used) assert.deepEqual(u, ['relay', 'relay'], n); }
    for (let i = 0; i < 100 && turn.seen.bytes < 40_000; i++) await new Promise((d) => setTimeout(d, 250)); assert.ok(turn.seen.bytes >= 40_000, 'it really went through the relay: ' + turn.seen.bytes); await A.context().close(); await B.context().close(); }
  console.log('hidden calls: no direct connections, no addresses sent, voice always, camera and screen through the relay OK');
} finally { await browser.close(); await app.close(); cf.close(); turn.close(); rmSync(dir, { recursive: true, force: true }); }
