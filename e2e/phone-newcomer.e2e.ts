// A small phone: a newcomer's "set a password" banner stays short, and the emoji picker is usable with the phone sideways.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
const browser = await chromium.launch();
try {
  const a = await reg(base, 'maya');
  const c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data;
  const code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
  const p = await (await browser.newContext({ ...devices['iPhone SE'], viewport: { width: 320, height: 568 } })).newPage();
  p.setDefaultTimeout(20000); p.on('pageerror', (e) => { throw e; });
  await p.goto(`${base}/i/${code}`);
  await p.fill('input[autocomplete="nickname"]:visible', 'newcomer_nina'); await p.locator('button:visible', { hasText: /^Join$/ }).tap();
  await p.waitForSelector('#conn.on');
  for (const word of ['one', 'two']) { await p.fill('#text', word); await p.tap('#send'); await p.waitForSelector(`#msgs li:has-text("${word}")`); }
  await p.waitForSelector('#keepbar:not([hidden])');
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  const bar = await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#keepbar span')!); return { height: document.getElementById('keepbar')!.getBoundingClientRect().height, lines: new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size }; });
  assert.ok(bar.lines <= 3 && bar.height <= 125, `the password banner is ${bar.height}px tall, its words on ${bar.lines} lines`);
  const cut = await p.evaluate(() => { const n = document.querySelector('#msgs .head .who') as HTMLElement; return n.scrollWidth - n.clientWidth; });
  assert.ok(cut <= 0, `a 13 letter name is cut off by ${cut}px`);
  await p.setViewportSize({ width: 568, height: 320 }); await p.waitForTimeout(400);
  await p.tap('#emobtn'); await p.waitForSelector('#dlg .egrid button'); await p.waitForTimeout(600);
  const grid = await p.evaluate(() => { const g = document.querySelector('#dlg .egrid')!.getBoundingClientRect(); return Math.min(g.bottom, innerHeight) - g.top; });
  assert.ok(grid >= 110, `only ${grid}px of emoji can be seen sideways`);
  console.log('newcomer banner and sideways emoji on a small phone OK');
} finally { await browser.close(); await app.close(); }
