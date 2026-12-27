// New Year: the last ten seconds, fireworks at midnight and for a greeting, none where less movement is asked for, and nothing on other days.
import assert from 'node:assert/strict';
import { chromium } from 'playwright'; import { createApp } from '../src/server.ts'; import { call, reg } from '../test/helpers.ts';
const S = process.env.SHOTS, app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, a = await reg(base, 'mia_m'), b = await chromium.launch(), errors: string[] = [];
await call(base, 'POST', '/communities', a.token, { name: 'The Gang', encrypted: false });
const open = async (date: string, extra = {}, size = { width: 1280, height: 800 }) => { const x = await b.newContext({ viewport: size, ...extra }), p = await x.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(e.message)); await p.clock.install({ time: new Date(date) }); await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token); await p.goto(base + '/app'); await p.waitForSelector('#text:enabled'); return p; };
for (const [name, size] of [['wide', undefined], ['phone', { width: 390, height: 780 }]] as const) {
  const p = await open('2026-12-31T23:59:30', {}, size); assert.equal(await p.locator('#countdown').count(), 0, 'not yet');
  await p.clock.runFor(23_000); await p.waitForSelector('#countdown'); assert.match((await p.textContent('#countdown'))!, /^[1-9]$|^10$/); if (S) await p.screenshot({ path: `${S}/count-${name}.png` });
  await p.clock.runFor(10_000); await p.waitForSelector('#countdown.said:has-text("Happy 2027")'); await p.waitForSelector('body > #fireworks', { state: 'attached' }); await p.clock.runFor(1500); await p.waitForTimeout(900); if (S) await p.screenshot({ path: `${S}/midnight-${name}.png` });
  await p.fill('#text', 'ok'); assert.equal(await p.inputValue('#text'), 'ok', 'nothing is in the way');
  await p.clock.runFor(20_000); assert.equal(await p.locator('#countdown, #fireworks').count(), 0, 'it ends by itself'); await p.context().close();
}
{ const p = await open('2027-01-01T12:00:00'); await p.fill('#text', 'Happy New Year!'); await p.press('#text', 'Enter'); await p.waitForSelector('#chat > #fireworks', { state: 'attached' }); await p.clock.runFor(1200); if (S) await p.screenshot({ path: `${S}/greeting.png` }); await p.context().close(); }
{ const p = await open('2026-12-31T23:59:55', { reducedMotion: 'reduce' }); await p.clock.runFor(7000); await p.waitForSelector('#countdown.said'); assert.equal(await p.locator('#fireworks').count(), 0, 'words only'); await p.context().close(); }
{ const p = await open('2027-01-05T12:00:00'); await p.fill('#text', 'happy new year again'); await p.press('#text', 'Enter'); await p.waitForSelector('#msgs li:has-text("happy new year again")'); assert.equal(await p.locator('#countdown, #fireworks').count(), 0); await p.context().close(); }
assert.deepEqual(errors, []); await b.close(); await app.close(); console.log('new year: countdown, midnight, greeting, less movement and other days OK');
