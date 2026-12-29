// A call on a small phone: with the camera on the chat can still be read, "In a call" is not crushed, and a long name stays in its list.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
try {
  const a = await reg(base, 'maya'), b = await reg(base, 'bartholomew_the_longest_name_1');
  const c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data;
  const code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code; await call(base, 'POST', `/invites/${code}/join`, b.token);
  await call(base, 'POST', `/communities/${c.id}/channels`, a.token, { name: 'hangout', kind: 'voice' });
  const open = async (t: string) => {
    const p = await (await browser.newContext({ ...devices['iPhone SE'], viewport: { width: 320, height: 568 }, permissions: ['microphone', 'camera'] })).newPage();
    p.setDefaultTimeout(30000); p.on('pageerror', (e) => { throw e; });
    await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), t);
    await p.goto(base + '/app'); await p.waitForSelector('#conn.on');
    await p.tap('#phoneChannels'); await p.locator('#clist button:has-text("hangout")').tap(); await p.waitForSelector('#callbar', { state: 'visible' });
    return p;
  };
  const p = await open(a.token); await open(b.token);
  await p.waitForSelector('#voicepeople :text("bartholomew")');
  await p.tap('#ccam'); await p.waitForSelector('#stage .tile video'); await p.waitForTimeout(800);
  const lines = await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#callbar .vtxt b')!); return r.getClientRects().length; });
  assert.equal(lines, 1, '"In a call" is broken over several lines');
  const chat = await p.evaluate(() => document.getElementById('msgs')!.clientHeight);
  assert.ok(chat >= 100, `the chat is only ${chat}px tall with the camera on`);
  assert.ok(await p.locator('#cleave').isVisible());
  const cut = await p.evaluate(() => document.querySelector('#stage .tile')!.getBoundingClientRect().bottom - document.getElementById('stage')!.getBoundingClientRect().bottom);
  assert.ok(cut <= 0.5, `${cut}px of your own video is out of sight`);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.tap('#phoneChannels'); await p.waitForTimeout(600);
  const over = await p.evaluate(() => { const list = document.getElementById('clist')!.getBoundingClientRect(); return Math.max(...[...document.querySelectorAll('#clist .vuser')].map((e) => e.getBoundingClientRect().right - list.right)); });
  assert.ok(over <= 0.5, `a name runs ${over}px past the channel list`);
  console.log('a call on a small phone OK');
} finally { await browser.close(); await app.close(); }
