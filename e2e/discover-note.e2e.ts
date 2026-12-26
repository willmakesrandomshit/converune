// Rune settings tell the owner why an encrypted rune has no "List in Discover", and what listing needs.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch(), SHOTS = process.env.SHOTS;
const settings = async (token: string, o: any = { viewport: { width: 1200, height: 900 } }) => {
  const p = await (await b.newContext(o)).newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => { throw e; });
  await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on');
  if (await p.locator('#manage').isHidden()) await p.click('#menu');
  await p.click('#manage'); await p.locator('dialog[open] button', { hasText: 'Leave rune' }).or(p.locator('dialog[open] button', { hasText: 'Delete rune' })).first().waitFor({ state: 'attached' }); return p; };
const button = (p: any) => p.locator('dialog[open] button', { hasText: 'List in Discover' }), note = (p: any, t: string) => p.locator('dialog[open] p', { hasText: t });
const shot = async (p: any, n: string) => { if (SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
try {
  const locked = await reg(base, 'locked_owner'), open = await reg(base, 'open_owner'), admin = await reg(base, 'just_admin');
  await call(base, 'POST', '/communities', locked.token, { name: 'Quiet corner', encrypted: true });
  const c = (await call(base, 'POST', '/communities', open.token, { name: 'Allotment', encrypted: false })).data, code = (await call(base, 'POST', `/communities/${c.id}/invites`, open.token, {})).data.code;
  await call(base, 'POST', `/invites/${code}/join`, admin.token); assert.ok((await call(base, 'POST', `/communities/${c.id}/members/${admin.id}/role`, open.token, { role: 'admin' })).status < 300);
  for (const [n, o] of [['desk', undefined], ['phone', devices['iPhone 14']]] as const) {
    const L = await settings(locked.token, o); const why = note(L, 'Encrypted runes cannot be listed in Discover'); await why.scrollIntoViewIfNeeded(); assert.ok(await why.isVisible()); assert.equal(await button(L).count(), 0); await shot(L, 'locked-' + n);
    assert.equal(await L.evaluate(() => { const d = document.querySelector('dialog[open]')!; return d.scrollWidth > d.clientWidth + 1; }), false, 'nothing sticks out'); }
  const O = await settings(open.token); await note(O, 'at least 3 members').scrollIntoViewIfNeeded(); assert.equal(await note(O, 'cannot be listed').count(), 0); await shot(O, 'open');
  await button(O).click(); await O.waitForSelector('dialog[open]', { state: 'detached' }); await O.click('#manage'); await note(O, 'Listed in Discover.').waitFor();
  const A = await settings(admin.token); await A.locator('dialog[open] button', { hasText: 'Rename / description' }).waitFor(); assert.equal(await button(A).count(), 0); assert.equal(await note(A, 'at least 3 members').count(), 0, 'only the owner can list it, so only the owner is told');
  console.log('discover note: encrypted, open, listed, admin OK');
} finally { await b.close(); await app.close(); }
