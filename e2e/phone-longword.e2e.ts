// A small phone: one very long word must not make the pinned list, Home or a guide slide sideways.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
const browser = await chromium.launch();
try {
  const a = await reg(base, 'maya');
  const c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data;
  const sent = (await call(base, 'POST', `/channels/${c.channels[0].id}/messages`, a.token, { content: 'supercalifragilisticexpialidocious_'.repeat(4) })).data;
  const id = sent.id ?? sent.message.id;
  assert.ok((await call(base, 'PUT', `/messages/${id}/pin`, a.token)).status < 300);
  assert.ok((await call(base, 'POST', '/me/saved', a.token, { messageIds: [id] })).status < 300);
  const word = 'supercalifragilisticexpialidocious_'.repeat(3);
  assert.equal((await call(base, 'POST', `/channels/${c.channels[0].id}/guides`, a.token, { title: 'About ' + word, body: '# ' + word + '\n\n' + word, tags: ['kale'] })).status, 201);
  const p = await (await browser.newContext({ ...devices['iPhone SE'], viewport: { width: 320, height: 568 } })).newPage();
  p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; });
  await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), a.token);
  await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); await p.waitForSelector('#msgs li:has-text("supercali")');
  const sideways = () => p.evaluate(() => { const b = document.getElementById('dlgBody')!, d = document.getElementById('dlg')!; return Math.max(b.scrollWidth - b.clientWidth, d.scrollWidth - d.clientWidth); });
  await p.locator('#chtitle').tap(); await p.locator('button:visible', { hasText: /^Pinned messages/ }).first().tap();
  await p.waitForSelector('#dlg .pinned'); await p.waitForTimeout(500);
  assert.ok(await sideways() <= 1, `pinned messages slide sideways by ${await sideways()}px`);
  await p.locator('#dlgCancel').tap(); await p.waitForSelector('#dlg', { state: 'hidden' });
  await p.locator('#phoneNav button', { hasText: 'Home' }).tap(); await p.waitForSelector('#dlg :text("supercali")'); await p.waitForTimeout(500);
  assert.ok(await sideways() <= 1, `Home slides sideways by ${await sideways()}px`);
  await p.locator('#dlgCancel').tap(); await p.waitForSelector('#dlg', { state: 'hidden' });
  await p.locator('#chtitle').tap(); await p.locator('button:visible', { hasText: /^Guides/ }).first().tap();
  await p.waitForSelector('#dlg .gcard'); await p.waitForTimeout(500);
  assert.ok(await sideways() <= 1, `the guide list slides sideways by ${await sideways()}px`);
  await p.locator('#dlg .gcard').first().tap(); await p.waitForSelector('#dlg .guide'); await p.waitForTimeout(500);
  assert.ok(await sideways() <= 1, `an open guide slides sideways by ${await sideways()}px`);
  console.log('a very long word on a small phone OK');
} finally { await browser.close(); await app.close(); }
