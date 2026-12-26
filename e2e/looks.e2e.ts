// Borders and decorations: put on in the picker, seen on your messages by somebody else, taken off again. On a phone and a desktop, light and dark.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch(), SHOTS = process.env.SHOTS;
const shot = async (p: any, n: string) => { if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: `${SHOTS}/looks-${n}.png` }); } };
const open = async (token: string, o: any) => { const p = await (await b.newContext(o)).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), token); await p.addInitScript({ path: 'node_modules/axe-core/axe.min.js' }); await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); await p.waitForSelector('#msgs li:has-text("hello")'); return p; };
const title = 'dialog[open] h2:has-text("Borders and decorations")', tile = (p: any, n: string) => p.locator('.looks button', { hasText: n });
try {
  const a = await reg(base, 'maya'), z = await reg(base, 'otis'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data, code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
  await call(base, 'POST', `/invites/${code}/join`, z.token); await call(base, 'POST', `/channels/${c.channels[0].id}/messages`, a.token, { content: 'hello' }); await call(base, 'POST', `/channels/${c.channels[0].id}/messages`, z.token, { content: 'hi maya' });
  const p = await open(a.token, { ...devices['iPhone 14'], colorScheme: 'dark' });
  await p.locator('#msgs li:has-text("hello") .who').tap(); await p.locator('.pacts button:text-is("Borders and decorations")').tap(); await p.waitForSelector(title);
  assert.equal(await p.locator('.looks button').count(), 16); await p.waitForSelector('.lookbox :text("Nothing on")');
  await tile(p, 'Sunset').tap(); await p.waitForSelector('.looks button[aria-pressed=true]:has-text("Sunset")'); await tile(p, 'Cat ears').tap(); await p.waitForSelector('.lookbox :text("Wearing Sunset and Cat ears.")');
  await tile(p, 'Neon').tap(); await p.waitForSelector('.lookbox :text("Wearing Neon and Cat ears.")'); await p.waitForSelector('.lookme .relic[data-relic="neon+cat-ears"]'); assert.equal(await p.locator('.looks button[aria-pressed=true]').count(), 2);
  assert.equal(await p.evaluate(() => { const d = document.querySelector('dialog[open]')!; return d.scrollWidth > d.clientWidth + 1; }), false, 'nothing sticks out');
  assert.deepEqual(await p.evaluate(async () => (await (window as any).axe.run('dialog[open]', { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v: any) => v.id + ' ' + v.nodes[0].html.slice(0, 120))), []); await shot(p, 'phone');
  await tile(p, 'Stars').scrollIntoViewIfNeeded(); assert.ok(await p.evaluate(() => { const r = document.querySelector('.lookme .av')!.getBoundingClientRect(), d = document.querySelector('dialog[open]')!.getBoundingClientRect(); const t = document.querySelector('.looktop')!.getBoundingClientRect(); return r.top >= d.top && r.bottom < innerHeight / 2 && t.top <= d.top + 1; }), 'your picture stays in sight while you choose, and nothing shows above it'); await shot(p, 'phone-end');
  const o = await open(z.token, { viewport: { width: 1200, height: 860 }, colorScheme: 'light' }); await o.waitForSelector('#msgs li:has-text("hello") > .av > .relic[data-relic="neon+cat-ears"]');
  await o.click('#msgs li:has-text("hi maya") .who'); await o.click('.pacts button:text-is("Borders and decorations")'); await o.waitForSelector(title); await tile(o, 'Gold').focus(); await o.keyboard.press('Enter'); await o.waitForSelector('.lookbox :text("Wearing Gold.")'); await tile(o, 'Crown').first().click(); await o.waitForSelector('.lookbox :text("Wearing Gold and Crown.")'); await shot(o, 'desk'); await o.keyboard.press('Escape'); await o.waitForSelector('dialog[open]', { state: 'detached' }); await o.waitForSelector('#msgs li:has-text("hi maya") > .av > .relic[data-relic="gold+crown"]'); await shot(o, 'chat');
  await tile(p, 'Neon').tap(); await p.waitForSelector('.lookbox :text("Wearing Cat ears.")'); await tile(p, 'Cat ears').tap(); await p.waitForSelector('.lookbox :text("Nothing on")'); assert.equal((await call(base, 'GET', '/me', a.token)).data.user.relic, null);
  await p.locator('dialog[open] button:text-is("Done")').tap(); await p.waitForSelector('dialog[open]', { state: 'detached' }); assert.equal(await p.locator('#msgs li:has-text("hello") .relic').count(), 0);
  console.log('looks: picked, changed, worn together, seen by others, taken off OK');
} finally { await b.close(); await app.close(); }
