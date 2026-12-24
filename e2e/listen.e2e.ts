// No microphone, or a blocked one: join anyway, hear everyone, and turn it on later without leaving. With hidden addresses and directly.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=user-gesture-required'] });
const peak = (p: any, ms = 2500) => p.evaluate(async (ms: number) => { const s = (document.querySelector('#audio audio') as any)?.srcObject; if (!s) return 0; const ac = new AudioContext(), an = ac.createAnalyser(); an.fftSize = 2048; ac.createMediaStreamSource(s).connect(an); const f = new Float32Array(2048); let m = 0; for (const t = performance.now(); performance.now() - t < ms;) { an.getFloatTimeDomainData(f); for (const v of f) m = Math.max(m, Math.abs(v)); await new Promise((r) => setTimeout(r, 20)); } await ac.close(); return m; }, ms) as Promise<number>;
const hears = async (p: any, who: string) => { for (const t = Date.now(); Date.now() - t < 20000; await p.waitForTimeout(200)) if (await peak(p) > .05) return; throw new Error(who + ' hears nothing'); };
try {
  const a = await reg(base, 'maya'), z = await reg(base, 'otis'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data; await call(base, 'POST', `/communities/${c.id}/channels`, a.token, { name: 'Lounge', kind: 'voice' });
  await call(base, 'POST', `/invites/${(await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code}/join`, z.token);
  for (const route of ['hidden', 'direct']) {
    const page = async (t: string, o: any) => { const p = await (await b.newContext(o)).newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript(([t, route]: string[]) => { localStorage.setItem('cc_token', t!); localStorage.setItem('cc_prefs', JSON.stringify({ route })); const md = navigator.mediaDevices, real = md.getUserMedia.bind(md); md.getUserMedia = async (o) => { if ((await navigator.permissions.query({ name: 'microphone' as any })).state === 'denied') throw new DOMException('Permission denied', 'NotAllowedError'); return real(o); }; /* this build says NotSupportedError, browsers people use say this */ }, [t, route]); await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); return p; };
    const A = await page(a.token, { permissions: ['microphone'] }), B = await page(z.token, { ...devices['iPhone 14'], permissions: [] });
    await A.locator('button:has-text("lounge")').first().click(); await A.waitForFunction(() => !(document.querySelector('#voicebar') as HTMLElement).hidden && document.querySelector('#voicebar .vtxt b')!.textContent === 'Voice connected');
    const ring = async () => { if (!await B.locator('#clist').isVisible()) await B.tap('#phoneChannels'); await B.locator('#clist button:has-text("lounge")').first().tap(); await B.waitForSelector('#dlg[open]:has-text("microphone is blocked")'); };
    await ring(); await B.tap('#dlgCancel'); await B.waitForTimeout(300); assert.equal(await B.locator('#callbar').isVisible(), false); assert.equal(await B.locator('#toast.show').count(), 0);
    await ring(); await B.tap('#dlgOk'); await B.waitForFunction(() => document.querySelector('#callbar b')!.textContent === 'In a call'); await hears(B, 'the listener'); assert.ok(await peak(A) < .01, 'a listener sends nothing'); assert.equal(await B.getAttribute('#cmute', 'aria-pressed'), 'true');
    await B.tap('#cmute'); await B.waitForSelector('#toast.show:has-text("microphone is blocked")'); assert.equal(await B.getAttribute('#cmute', 'aria-pressed'), 'true');
    await B.context().grantPermissions(['microphone']); await B.tap('#cmute'); await B.waitForFunction(() => document.querySelector('#cmute')!.getAttribute('aria-pressed') === 'false'); await hears(A, 'maya, once otis has a microphone'); await hears(B, 'otis, still');
    await B.tap('#cmute'); await A.waitForTimeout(1200); assert.ok(await peak(A, 1500) < .01, 'muting works as usual'); await B.tap('#cleave'); await A.waitForFunction(() => !document.querySelector('#voicepeople')!.textContent!.includes('otis')); await A.context().close(); await B.context().close(); }
  console.log('listening: join without a microphone, hear everyone, turn it on later OK');
} finally { await b.close(); await app.close(); }
