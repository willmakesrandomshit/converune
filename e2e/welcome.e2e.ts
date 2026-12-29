// A new person on a small phone starts at the top of the welcome screen, not scrolled past its heading.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, browser = await chromium.launch();
try {
  const u = await reg(base, 'maya');
  for (const size of [{ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }, devices['iPhone 14'], { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }]) {
    const ctx = await browser.newContext(size), p = await ctx.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => { throw e; });
    await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), u.token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on');
    await p.waitForSelector('#msgs li.welcome'); await p.waitForTimeout(1200); // the bars above the messages arrive after the first draw
    assert.equal(await p.$eval('#msgs', (e) => e.scrollTop), 0, `the welcome starts at its top (${size.viewport.width}x${size.viewport.height})`);
    await ctx.close();
  }
  console.log('welcome screen starts at the top OK');
} finally { await browser.close(); await app.close(); }
