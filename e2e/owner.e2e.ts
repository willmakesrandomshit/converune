// A new rune owner: a channel opens once made and has a tidy name, saving its settings changes nothing else, and it can be deleted; owners find their tools with a right click or a long press.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch();
try { for (const [phone, enc] of [[false, false], [true, true]] as const) {
  const a = await reg(base, 'mia_' + phone), z = await reg(base, 'leo_' + phone), c = (await call(base, 'POST', '/communities', a.token, { name: 'The Gang', encrypted: enc })).data;
  const code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code; await call(base, 'POST', `/invites/${code}/join`, z.token); await call(base, 'POST', `/communities/${c.id}/categories`, a.token, { name: 'Fun' });
  const page = async (t: string) => { const p = await (await b.newContext(phone ? { ...devices['iPhone 14'] } : { viewport: { width: 1280, height: 800 } })).newPage(); p.setDefaultTimeout(10000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript((t: string) => { localStorage.setItem('cc_token', t); }, t); await p.goto(base + '/app'); await p.waitForSelector('#conn.on', { state: 'attached' }); await p.waitForTimeout(800); return p; };
  const p = await page(a.token), chans = async () => (await call(base, 'GET', '/communities', a.token)).data.communities.find((x: any) => x.id === c.id).channels, list = async () => { if (phone && !await p.locator('#clist').isVisible()) await p.tap('#phoneChannels'); }, menu = async (sel: string) => { await list(); await p.locator(sel).dispatchEvent('contextmenu', { bubbles: true, cancelable: true }); };
  await list(); await p.click('#newChannel'); await p.fill('dialog[open] input[name=name]', '  Best Memes!! '); await p.selectOption('dialog[open] select[name=categoryId]', { label: 'Fun' }); await p.click('#dlgOk'); await p.waitForFunction(() => document.querySelector('#chtitle')!.textContent!.includes('best-memes'));
  let ch = (await chans()).find((x: any) => x.name === 'best-memes'); assert.ok(ch?.categoryId); await call(base, 'PATCH', `/channels/${ch.id}`, a.token, { nsfw: true, topic: 'only good ones' }); await p.waitForTimeout(500);
  // a small change leaves the rest alone
  await menu('#clist button:has-text("best-memes")'); await p.locator('dialog[open] button:has-text("Channel settings")').click(); await p.fill('dialog[open] input[name=name]', 'Café 🎉 日本'); await p.click('#dlgOk'); await p.waitForSelector('#toast:has-text("Channel updated")', { state: 'attached' });
  const now = (await chans()).find((x: any) => x.id === ch.id); assert.deepEqual([now.name, now.categoryId, !!now.nsfw, now.topic], ['café-🎉-日本', ch.categoryId, true, 'only good ones']);
  assert.equal((await call(base, 'POST', `/communities/${c.id}/channels`, a.token, { name: '!!!' })).status, 400);
  // deleting asks first
  const drop = async () => { await menu('#clist button:has-text("café")'); await p.locator('dialog[open] button:has-text("Delete channel")').click(); await p.waitForSelector('#dlg[open] h2:has-text("Delete #café")'); };
  await drop(); await p.click('#dlgCancel'); assert.ok((await chans()).some((x: any) => x.id === ch.id)); await drop(); await p.click('#dlgOk'); await p.waitForFunction(() => ![...document.querySelectorAll('#clist button')].some((x) => x.textContent!.includes('café'))); assert.ok(!(await chans()).some((x: any) => x.id === ch.id)); await p.waitForFunction(() => document.querySelector('#chtitle')!.textContent!.includes('general'));
  // the rune's own menu and settings page
  await menu('#communities button[aria-label*="Gang"]'); await p.locator('dialog[open] button:has-text("Rune settings")').click(); await p.waitForSelector('.manage h3:has-text("Leave")'); const text = await p.locator('.manage').innerText(); assert.ok(!/\bnull\b|\bundefined\b|\bfalse\b/.test(text), text); assert.deepEqual((await p.locator('.manage h3').allTextContents()).slice(0, 4).map((x) => x.replace(/ \(.*/, '')), ['Rune', 'Rune artwork', 'Invite people', 'Roles']); await p.click('#dlgCancel');
  await menu('#communities button[aria-label*="Gang"]'); await p.locator('dialog[open] button:has-text("Invite people")').click(); await p.waitForSelector('dialog[open] h2:has-text("Invite people to The Gang")'); await p.click('#dlgCancel');
  // a member sees none of it
  const q = await page(z.token); if (phone) await q.tap('#phoneChannels'); await q.locator('#clist button:has-text("general")').dispatchEvent('contextmenu', { bubbles: true, cancelable: true }); await q.waitForSelector('dialog[open] button:has-text("Copy channel link")'); assert.equal(await q.locator('dialog[open] button:has-text("Channel settings"), dialog[open] button:has-text("Delete channel")').count(), 0);
  await p.context().close(); await q.context().close(); }
  console.log('owner: make, rename, keep, delete channels, menus and settings page OK');
} finally { await b.close(); await app.close(); }
