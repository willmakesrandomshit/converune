// The first five minutes on a phone: open an invite, pick a name, talk, send a photo, join a call and leave it.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const open = async (o: any) => { const p = await (await b.newContext({ ...o, permissions: ['microphone', 'camera'] })).newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript(() => { if (!localStorage.getItem('cc_prefs')) localStorage.setItem('cc_prefs', JSON.stringify({ route: 'direct' })); }); return p; }; // these two let each other connect directly, so the camera works without a relay
const over = (p: any, a: string, c: string) => p.evaluate(([a, c]: string[]) => { const x = document.querySelector(a)!.getBoundingClientRect(), y = document.querySelector(c)!.getBoundingClientRect(); return x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom; }, [a, c]);
try {
  const host = await reg(base, 'maya'), H = await open(devices['Desktop Chrome']); await H.addInitScript((t: string) => localStorage.setItem('cc_token', t), host.token); await H.goto(base + '/app'); await H.waitForSelector('#conn.on');
  await H.click('button[title="Create community"]'); await H.fill('dialog[open] input[name=name]', 'Film Club'); await H.click('dialog[open] button:has-text("Create")'); await H.waitForSelector('#cname:has-text("Film Club")');
  const hSay = async (t: string) => { await H.waitForSelector('#text:not([disabled])'); await H.fill('#text', t); await H.press('#text', 'Enter'); await H.waitForSelector(`#msgs li:has-text("${t}")`); }; await hSay('only for early people');
  const c = (await call(base, 'GET', '/communities', host.token)).data.communities.find((x: any) => x.name === 'Film Club'), code = (await call(base, 'POST', `/communities/${c.id}/invites`, host.token, {})).data.code; await call(base, 'POST', `/communities/${c.id}/channels`, host.token, { name: 'Lounge', kind: 'voice' });

  const p = await open(devices['iPhone 14']); await p.goto(`${base}/i/${code}`); await p.fill('#joinForm input', 'otis'); await p.tap('#joinGo'); await p.waitForSelector('#conn.on'); await p.waitForSelector('#toast.show'); assert.equal(await over(p, '#toast', '#composer'), false);
  await p.waitForSelector('#msgs .lostnote:has-text("before you joined are private")'); await hSay('hey otis!'); await p.waitForSelector('#msgs li:has-text("hey otis!") .who:has-text("maya")'); // the first readable message still says who wrote it
  await p.waitForSelector('#text:not([disabled])'); await p.fill('#text', 'hi everyone'); await p.tap('#send'); await H.waitForSelector('#msgs li:has-text("hi everyone")');

  await p.tap('#attach'); const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.tap('dialog[open] button:has-text("Photo or file")')]); await fc.setFiles('public/assets/img/menu.png'); await p.waitForSelector('#staged .thumb img'); await p.tap('#send');
  await H.waitForFunction(() => (document.querySelector('#msgs .atts img') as HTMLImageElement | null)?.naturalWidth); await p.locator('#msgs .atts img').tap(); await p.waitForSelector('.viewer');
  await p.waitForFunction(() => { const d = document.querySelector('#dlg')!.getBoundingClientRect(); return d.top < 1 && d.height >= innerHeight - 1 && d.width >= innerWidth - 1; }); assert.equal(await p.getAttribute('.savePhoto', 'download'), 'menu.png'); await p.tap('#dlgCancel');
  for (let i = 0; i < 12; i++) await hSay('line ' + i); await p.waitForSelector('#msgs li:has-text("line 11")'); await p.evaluate(() => { document.querySelector('#msgs')!.scrollTop = 0; }); await p.waitForSelector('#present:visible'); assert.equal(await over(p, '#present', '#composer'), false, 'Send stays reachable'); await p.tap('#present');

  await p.tap('#phoneChannels'); await p.tap('button:has-text("Lounge")'); await p.waitForSelector('#cleave:visible'); await H.click('button:has-text("Lounge")'); await p.waitForSelector('#voicepeople .chip:has-text("maya")'); assert.equal(await H.isVisible('#callbar'), false, 'computers have these in the sidebar');
  await p.tap('#cmute'); await H.waitForSelector('#voicepeople .chip:has-text("otis") .ib.off'); assert.equal(await p.getAttribute('#cmute', 'aria-label'), 'Unmute'); await p.tap('#ccam'); await p.waitForSelector('#stage .tile.camera'); await H.waitForSelector('#stage .tile.camera'); assert.ok(await p.isVisible('#cleave'));
  await p.tap('#cleave'); await p.waitForSelector('#stage', { state: 'hidden' }); await H.waitForFunction(() => !document.querySelector('#voicepeople')!.textContent!.includes('otis'));
  console.log('first visit on a phone: invite, name, chat, photo and call OK');
} finally { await b.close(); await app.close(); }
