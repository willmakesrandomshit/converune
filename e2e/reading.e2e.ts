// Reading a busy chat on a phone: scrolling up loads more without moving what is read, a break ends where you stopped, and writing works from an old message. Open and encrypted.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch();
try { for (const enc of [false, true]) {
  const a = await reg(base, 'mia_' + enc), z = await reg(base, 'leo_' + enc), c = (await call(base, 'POST', '/communities', a.token, { name: 'Gang', encrypted: enc })).data, code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
  const page = async (t: string) => { const p = await (await b.newContext({ ...devices['iPhone 14'] })).newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript((t: string) => { localStorage.setItem('cc_token', t); }, t); await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); return p; };
  const A = await page(a.token); await A.waitForTimeout(1000); await call(base, 'POST', `/invites/${code}/join`, z.token); let B = await page(z.token); await A.waitForTimeout(1500);
  const write = async (word: string, n: number) => { for (let i = 1; i <= n; i++) { await A.fill('#text', `${word} ${i}.`); await A.tap('#send'); if (i % 10 === 0) await A.waitForFunction(() => !document.querySelector('#msgs .pending')); } await A.waitForFunction((t) => [...document.querySelectorAll('#msgs li[data-id]')].some((x) => x.textContent!.includes(t)), `${word} ${n}.`); };
  await write('early', 130); await B.waitForSelector('#msgs li:has-text("early 130.")'); await B.waitForTimeout(1000);
  await B.reload(); await B.waitForSelector('#msgs li:has-text("early 130.")'); await B.waitForTimeout(600); assert.equal(await B.locator('#newbar').isVisible(), false);
  // scrolling up: more arrives, and the line being read does not move
  for (let i = 0; i < 12 && !await B.locator('#msgs li:has-text("early 1.")').count(); i++) {
    const still = await B.evaluate(async () => { const m = document.querySelector('#msgs')!; m.scrollTop = 300; const row = [...m.querySelectorAll('li[data-id]')].find((x) => x.getBoundingClientRect().top > m.getBoundingClientRect().top)! as HTMLElement, id = row.dataset.id, was = row.getBoundingClientRect().top; await new Promise((r) => setTimeout(r, 900)); return Math.abs(m.querySelector(`li[data-id="${id}"]`)!.getBoundingClientRect().top - was); });
    assert.ok(still < 3, `moved ${still}px`);
  }
  assert.equal(await B.locator('#msgs li:has-text("early 1.")').count(), 1); assert.equal(await B.locator('#older').isVisible(), false);
  // a break, then back to where the reading stopped
  await B.tap('#present'); await B.waitForTimeout(800); const phone = B.context(); await B.close(); await write('later', 70); B = await phone.newPage(); B.setDefaultTimeout(20000); B.on('pageerror', (e) => { throw e; }); await B.goto(base + '/app'); await B.waitForSelector('#newbar:visible'); assert.match((await B.textContent('#newbar'))!, /70 new messages/);
  await B.tap('#newbar'); await B.waitForFunction(() => { const m = document.querySelector('#msgs')!.getBoundingClientRect(), r = [...document.querySelectorAll('#msgs li[data-id]')].find((x) => x.textContent!.includes('later 1.'))?.getBoundingClientRect(); return r && r.top >= m.top && r.bottom <= m.bottom; }); assert.equal(await B.locator('#newbar').isVisible(), false);
  // writing from up here is sent and shown at the newest end
  await B.fill('#text', 'answer from above'); await B.tap('#send'); await A.waitForSelector('#msgs li:has-text("answer from above")'); await B.waitForFunction(() => { const m = document.querySelector('#msgs')!; return m.scrollHeight - m.clientHeight - m.scrollTop < 5; });
  if (!enc) { await B.tap('#phoneSearch, #chat header button[aria-label*="earch"]'); await B.fill('#search', 'early 5.'); await B.keyboard.press('Enter'); await B.locator('dialog[open] button:has-text("Jump")').first().tap(); await B.waitForSelector('#msgs li.target'); await B.fill('#text', 'and from a search'); await B.tap('#send'); await A.waitForSelector('#msgs li:has-text("and from a search")'); assert.equal(await A.locator('#msgs li:has-text("and from a search")').count(), 1); await B.waitForSelector('#msgs li:has-text("and from a search")'); }
  await A.context().close(); await B.context().close(); }
  console.log('reading: older messages load in place, back to where you stopped, writing from the past OK');
} finally { await b.close(); await app.close(); }
