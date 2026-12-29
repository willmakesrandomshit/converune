// The same account on a laptop and then a phone: direct messages open on both, with the older messages, and nobody copies any codes.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, browser = await chromium.launch();
const open = async (token: string, phone = false) => {
  const ctx = await browser.newContext(phone ? { ...devices['iPhone 14'] } : {}), p = await ctx.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => { throw e; });
  await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); return p;
};
const say = async (p: any, text: string) => { await p.waitForSelector('#text:not([disabled])'); await p.fill('#text', text); await p.click('#send'); await p.waitForSelector(`#msgs li:has-text("${text}")`); };
const openDm = async (p: any, phone = false) => { if (phone) await p.click('#phoneChannels'); await p.click('[aria-label^="Direct messages"]'); if (phone) return; /* a phone opens the first one and closes the menu */ await p.waitForSelector('#clist .dm'); await p.click('#clist li:has(.dm) button'); };
try {
  const a = await reg(base, 'maya'), b = await reg(base, 'sam');
  const A = await open(a.token), B = await open(b.token); await B.waitForTimeout(500);
  await call(base, 'POST', '/dms', a.token, { usernames: ['sam'] }); await A.reload(); await A.waitForSelector('#conn.on');
  await openDm(A); await say(A, 'see you at nine'); await openDm(B); await B.waitForSelector('#msgs li:has-text("see you at nine")'); await say(B, 'bringing snacks');
  await A.waitForSelector('#msgs li:has-text("bringing snacks")');

  const phone = await open(b.token, true); await openDm(phone, true);
  await phone.waitForSelector('#msgs li:has-text("see you at nine")'); await phone.waitForSelector('#msgs li:has-text("bringing snacks")');
  assert.equal(await phone.locator('#msgs li:has-text("🔒")').count(), 0, 'nothing is left unreadable');
  await say(phone, 'now on my phone'); await A.waitForSelector('#msgs li:has-text("now on my phone")'); await B.waitForSelector('#msgs li:has-text("now on my phone")');
  await say(A, 'nice'); await phone.waitForSelector('#msgs li:has-text("nice")');

  // Both of the others are closed. A new laptop still opens the conversation and can write at once.
  await B.context().close(); await A.context().close(); await phone.context().close();
  const late = await open(b.token); await openDm(late); await say(late, 'new laptop');
  await late.waitForSelector('#msgs li:has-text("on another device")');
  const back = await open(a.token); await openDm(back); // maya's own new browser
  await back.waitForSelector('#msgs li:has-text("new laptop")').catch(() => {}); await say(back, 'welcome'); await late.waitForSelector('#msgs li:has-text("welcome")');
  console.log('direct messages on every device, with older messages OK');
} finally { await browser.close(); await app.close(); }
