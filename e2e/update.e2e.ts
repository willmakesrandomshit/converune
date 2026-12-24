// The server is updated while people are using it: a slow upload does not hold everyone up, an open page says there is a newer one and keeps what was typed, and one in the background renews itself.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dir = mkdtempSync(join(tmpdir(), 'cv-update-')), o = { rateLimit: false, dbPath: join(dir, 'c.db'), dataDir: dir }; let app = await createApp({ ...o, build: 'one' }); const port = app.port, base = `http://localhost:${port}`, b = await chromium.launch();
try {
  const a = await reg(base, 'mia_m'); await call(base, 'POST', '/communities', a.token, { name: 'Gang', encrypted: false });
  const p = await (await b.newContext({ ...devices['iPhone 14'] })).newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => { throw e; });
  await p.addInitScript((t: string) => { localStorage.setItem('cc_token', t); localStorage.setItem('cc_install_shown', '1'); (window as any).hide = (on: boolean) => { Object.defineProperty(document, 'hidden', { value: on, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }; }, a.token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on');
  const mark = () => p.evaluate(() => { (window as any).same = true; }), same = () => p.evaluate(() => !!(window as any).same), on = () => p.waitForSelector('#conn.on');
  const restart = async (build: string) => { const lost = p.waitForFunction(() => !document.querySelector('#conn')!.classList.contains('on')); await app.close(); await lost; app = await createApp({ ...o, port, build }); await on(); };
  await mark(); const slow = connect(port, '127.0.0.1'); slow.on('error', () => {}); slow.write('POST /api/login HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\n{'); await p.waitForTimeout(200); const t = Date.now(); await restart('one'); assert.ok(Date.now() - t < 12000, `back after ${Date.now() - t} ms`); console.log('  restarted during a slow upload, back after', Date.now() - t, 'ms');
  assert.equal(await p.locator('#updatebar').isVisible(), false, 'the same version says nothing'); assert.ok(await same());
  await p.fill('#text', 'half a thought'); await restart('two'); await p.waitForSelector('#updatebar:not([hidden])'); await p.evaluate(() => (window as any).hide(true)); await p.waitForTimeout(500); assert.ok(await same(), 'never while something is written'); await p.evaluate(() => (window as any).hide(false));
  const renewed = () => p.waitForFunction(() => !(window as any).same && !!document.querySelector('#conn')?.classList.contains('on')); await p.tap('#updatenow'); await renewed(); assert.equal(await p.inputValue('#text'), 'half a thought'); assert.equal(await p.locator('#updatebar').isVisible(), false);
  await p.fill('#text', ''); await mark(); await restart('three'); await p.waitForSelector('#updatebar:not([hidden])'); await p.evaluate(() => (window as any).hide(true)).catch(() => {}); await renewed(); await p.waitForTimeout(800); assert.equal(await p.locator('#updatebar').isVisible(), false); await mark(); await p.evaluate(() => (window as any).hide(true)); await p.waitForTimeout(500); assert.ok(await same(), 'once is enough');
  console.log('update: quick restart, notice, draft kept, renewed in the background OK');
} finally { await b.close(); await app.close(); rmSync(dir, { recursive: true, force: true }); }
