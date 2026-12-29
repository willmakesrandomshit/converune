// A small phone: in Account settings the buttons beside "Presence" are button-sized, not stretched to the height of the whole field.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
const browser = await chromium.launch();
try {
  const a = await reg(base, 'maya');
  const p = await (await browser.newContext({ ...devices['iPhone SE'], viewport: { width: 320, height: 568 } })).newPage();
  p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; });
  await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token);
  await p.goto(base + '/app'); await p.waitForSelector('#conn.on');
  await p.tap('#phoneChannels'); await p.locator('#settings:visible, button[aria-label="Settings"]:visible').first().tap();
  await p.locator('dialog[open] button:visible', { hasText: /^Account$/ }).first().tap(); await p.waitForTimeout(700);
  const r = await p.evaluate(() => { const b = [...document.querySelectorAll('dialog[open] button')].find((x) => x.textContent === 'Badges')!.getBoundingClientRect(), s = [...document.querySelectorAll('dialog[open] label')].find((x) => x.firstChild!.textContent === 'Presence')!.querySelector('select')!.getBoundingClientRect(); return { button: b.height, select: s.height, gap: Math.abs(b.bottom - s.bottom) }; });
  assert.ok(r.button <= r.select + 4 && r.gap <= 3, `Badges is ${r.button}px tall beside a ${r.select}px field, bottoms ${r.gap}px apart`);
  console.log('account buttons on a small phone OK');
} finally { await browser.close(); await app.close(); }
