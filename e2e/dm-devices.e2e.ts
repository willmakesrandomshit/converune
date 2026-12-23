// The same account on a laptop and then a phone: direct messages open on both, with the older messages, and nobody copies any codes.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, PW, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, browser = await chromium.launch();
const open = async (token: string, phone = false) => {
  const ctx = await browser.newContext(phone ? { ...devices['iPhone 14'] } : {}), p = await ctx.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => { throw e; });
  await p.addInitScript((t: string) => localStorage.setItem('cc_token', t), token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); return p;
};
const say = async (p: any, text: string) => { await p.waitForSelector('#text:not([disabled])'); await p.fill('#text', text); await p.click('#send'); await p.waitForSelector(`#msgs li:has-text("${text}")`); };
const openDm = async (p: any, phone = false) => { if (phone) await p.click('#phoneChannels'); await p.click('[aria-label^="Direct messages"]'); await p.waitForSelector('#chtitle:has-text("@")'); };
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

  // A browser that was signed in before messages were saved asks for the password once.
  const unlock = async (p: any, password: string) => { await p.click('#unlocknow'); await p.fill('dialog input[name=password]', password); await p.click('#dlgOk'); };
  await unlock(B, 'not-my-password'); await B.waitForSelector('#toast:has-text("not your password")');
  await unlock(B, PW); await B.waitForSelector('#toast:has-text("follow you now")'); assert.equal(await B.isVisible('#unlockbar'), false);
  await say(A, 'last one before bed'); await B.waitForSelector('#msgs li:has-text("last one before bed")'); await B.waitForTimeout(1500);

  // Every device is off. Signing in on a new phone is enough: the whole conversation, and it can answer.
  await B.context().close(); await A.context().close(); await phone.context().close();
  const signIn = async (name: string) => {
    const p = await (await browser.newContext({ ...devices['iPhone 14'] })).newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => { throw e; });
    await p.goto(base + '/app'); await p.fill('#authForm [name=username]', name); await p.fill('#authForm [name=password]', PW);
    await p.click('#authForm button[value=login]'); await p.waitForSelector('#conn.on'); return p;
  };
  const late = await signIn('sam'); await openDm(late, true);
  for (const text of ['see you at nine', 'bringing snacks', 'now on my phone', 'nice', 'last one before bed']) await late.waitForSelector(`#msgs li:has-text("${text}")`);
  assert.equal(await late.locator('#msgs li:has-text("🔒")').count(), 0, 'nothing is left unreadable'); assert.equal(await late.isVisible('#unlockbar'), false);
  await say(late, 'no other device needed'); await late.waitForTimeout(1500); await late.context().close();
  const next = await signIn('sam'); await openDm(next, true); await next.waitForSelector('#msgs li:has-text("no other device needed")');
  console.log('direct messages on every device, with older messages OK');
} finally { await browser.close(); await app.close(); }
