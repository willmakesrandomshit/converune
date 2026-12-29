// The website on small phones: the button at the top stays on one line, and the "no page here" screen breaks none of its own rules.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
const browser = await chromium.launch();
try {
  const p = await (await browser.newContext({ ...devices['iPhone SE'], viewport: { width: 320, height: 568 } })).newPage();
  const blocked: string[] = []; p.on('pageerror', (e) => { throw e; }); p.on('console', (m) => /Content Security Policy/.test(m.text()) && blocked.push(m.text()));
  for (const width of [320, 375, 390]) for (const page of ['/', '/docs']) {
    await p.setViewportSize({ width, height: 700 }); await p.goto(base + page);
    const top = await p.evaluate(() => { const b = document.querySelector('nav.top .btn')!, r = document.createRange(); r.selectNodeContents(b); return { lines: new Set([...r.getClientRects()].map((x) => Math.round(x.top + x.height / 2))).size, over: document.scrollingElement!.scrollWidth - innerWidth, right: b.getBoundingClientRect().right - innerWidth }; });
    assert.equal(top.lines, 1, `the button at the top of ${page} breaks into ${top.lines} lines at ${width}px`);
    assert.ok(top.over <= 0 && top.right <= 0, `${page} is too wide at ${width}px`);
  }
  await p.setViewportSize({ width: 320, height: 568 }); await p.goto(base + '/nothing-here'); await p.waitForTimeout(500);
  assert.deepEqual(blocked, []);
  const off = await p.evaluate(() => { const r = document.querySelector('img.doze')!.getBoundingClientRect(), m = document.querySelector('main')!.getBoundingClientRect(); return Math.abs((r.left + r.right) - (m.left + m.right)) / 2; });
  assert.ok(off <= 1, `the sleeping creature is ${off}px off centre`);
  console.log('website on small phones OK');
} finally { await browser.close(); await app.close(); }
