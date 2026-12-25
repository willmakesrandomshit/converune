// Camera and screen between people whose addresses stay hidden, with no relay service: locked in the browser, passed on by the server.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dir = mkdtempSync(join(tmpdir(), 'cv-video-')), opts = { rateLimit: false, dbPath: join(dir, 'c.db'), dataDir: dir, iceServers: [] };
const app = await createApp(opts), base = `http://localhost:${app.port}`;
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-select-desktop-capture-source=Entire screen'] });
const open = async (token: string, o: any = {}) => { const p = await (await b.newContext({ ...o, permissions: ['microphone', 'camera'] })).newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => { throw e; });
  await p.addInitScript((t: string) => { localStorage.setItem('cc_token', t); const w = window as any, Real = w.RTCPeerConnection; w.pcs = 0; w.RTCPeerConnection = class extends Real { constructor(...a: any[]) { super(...a); w.pcs++; } }; }, token);
  await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); return p; };
const join_ = async (p: any, phone = false) => { if (phone) await p.tap('#phoneChannels'); await p.locator('button:has-text("lounge")').first().click(); await p.waitForFunction(() => document.querySelector('#callbar b')!.textContent === 'In a call', undefined, { timeout: 30000 }); };
/** The tile holds a real picture: some of it is not black. */
const painted = (p: any, sel: string) => p.waitForFunction((sel: string) => { const c = document.querySelector(sel) as HTMLCanvasElement | null; if (!c?.width) return false; const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let lit = 0; for (let i = 0; i < d.length; i += 400) if (d[i] + d[i + 1] + d[i + 2] > 60) lit++; return lit > 50; }, sel);
try {
  const a = await reg(base, 'maya'), o = await reg(base, 'otis'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data; await call(base, 'POST', `/communities/${c.id}/channels`, a.token, { name: 'Lounge', kind: 'voice' });
  await call(base, 'POST', `/invites/${(await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code}/join`, o.token);
  const A = await open(a.token), B = await open(o.token, devices['iPhone 14']); await join_(A); await join_(B, true);
  await A.locator('#vcam:visible, #ccam:visible').first().click(); await painted(B, '#stage .tile.camera canvas');
  await A.locator('#vscreen:visible').click(); await painted(B, '#stage .tile.screen canvas');
  await B.tap('#ccam'); await painted(A, '#stage .tile.camera[data-uid="' + o.id + '"] canvas');
  assert.deepEqual([await A.evaluate(() => (window as any).pcs), await B.evaluate(() => (window as any).pcs)], [0, 0], 'no direct connection is ever opened');
  await A.locator('#vscreen:visible').click(); await B.waitForSelector('#stage .tile.screen', { state: 'detached' });
  await B.tap('#cleave'); await A.waitForSelector('#stage .tile.camera[data-uid="' + o.id + '"]', { state: 'detached' });
  console.log('video: camera and screen through the server, addresses hidden, OK');
} finally { await b.close(); await app.close(); rmSync(dir, { recursive: true, force: true }); }
