// Drives the second parity batch through the real UI: emoji and skin tones, @here, @silent, questions, verification, notes, per-channel alerts, thread auto-archive.
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';

const app = await createApp({ rateLimit: false, basePath: '/converune' }), base = `http://localhost:${app.port}/converune`;
const browser = await chromium.launch();
try {
  const owner = await reg(base, 'par_owner'), bob = await reg(base, 'par_bob');
  const cid = (await call(base, 'POST', '/communities', owner.token, { name: 'Parity', encrypted: false })).data.id;
  const role = (await call(base, 'POST', `/communities/${cid}/roles`, owner.token, { name: 'Gamer', perms: [], selfAssign: true })).data.id;
  const code = (await call(base, 'POST', `/communities/${cid}/invites`, owner.token, {})).data.code;
  const errors: string[] = [];
  const open = async (token: string) => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 850 } }); await c.grantPermissions(['notifications']); const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript((t) => { localStorage.setItem('cc_token', t); (window as any).alerts = []; (window as any).Notification = class { static permission = 'granted'; constructor(_t: string, o: any) { (window as any).alerts.push(o.body); } }; }, token);
    await p.goto(base + '/app'); await p.waitForSelector('#conn.on'); return p;
  };
  const say = async (p: Page, t: string) => { await p.fill('#text', t); await p.press('#text', 'Escape'); await p.click('#send'); };
  const A = await open(owner.token); await A.waitForSelector('#cname:has-text("Parity")');

  // questions and verification from Manage
  await A.click('#manage'); await A.click('dialog[open] button:has-text("Questions for new members")');
  await A.waitForSelector('dialog[open] h2:has-text("Questions for new members")');
  await A.fill('dialog[open] textarea[name=body]', 'What do you play? | Video games = Gamer'); await A.click('#dlgOk'); await A.waitForSelector('#toast.show:has-text("Saved")');
  await A.click('#manage'); await A.click('dialog[open] button:has-text("Verification level")'); await A.waitForSelector('dialog[open] select[name=level]');
  await A.selectOption('dialog[open] select[name=level]', '1'); await A.click('#dlgOk'); await A.waitForTimeout(300);
  const ob = (await call(base, 'GET', `/communities/${cid}/onboarding`, owner.token)).data; assert.equal(ob.verification, 1); assert.equal(ob.questions[0].options[0].roleId, role);

  // bob joins, answers the question, gets the role, and is told to wait
  await call(base, 'POST', `/invites/${code}/join`, bob.token);
  const B = await open(bob.token); await B.waitForSelector('dialog[open] h2:has-text("A few questions")');
  await B.click('dialog[open] .pickrole:has-text("Video games")'); await B.click('#dlgOk'); await B.waitForSelector('#toast.show:has-text("Welcome aboard")');
  assert.deepEqual((await call(base, 'GET', `/communities/${cid}/roles`, bob.token)).data.mine, [role]);
  await say(B, 'too soon'); await B.waitForSelector('#msgs li:has-text("wait before posting")');
  await call(base, 'PUT', `/communities/${cid}/onboarding`, owner.token, { verification: 0 });

  // emoji: search by Unicode name, skin tone applied and remembered
  await A.click('#emobtn'); await A.fill('dialog[open] input[type=search]', 'red panda'); assert.equal(await A.locator('.egrid button').count(), 0);
  await A.fill('dialog[open] input[type=search]', 'otter'); await A.click('.egrid button'); assert.match(await A.inputValue('#text'), /🦦/); await A.fill('#text', '');
  await A.click('#emobtn'); await A.click('.tonebtn'); await A.click('.tones button[aria-label="Medium skin tone"]'); await A.fill('dialog[open] input[type=search]', 'thumbsup'); await A.click('.egrid button >> nth=0');
  assert.match(await A.inputValue('#text'), /👍🏽/); await A.fill('#text', '');

  // alerts: bob is looking elsewhere; @here alerts, @silent never does, and a per-channel level overrides the default
  await B.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true }); });
  const alerts = () => B.evaluate(() => (window as any).alerts as string[]);
  await say(A, '@silent quiet one'); await A.waitForSelector('#msgs .silentmark'); assert.doesNotMatch(await A.locator('#msgs li').last().innerText(), /@silent/);
  await say(A, 'plain one'); await B.waitForFunction(() => (window as any).alerts.length === 1); assert.deepEqual(await alerts(), ['plain one']);
  await B.evaluate(() => (document.querySelector('#clist button') as HTMLElement).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
  await B.selectOption('select[aria-label="Notifications for this channel"]', 'mentions'); await B.keyboard.press('Escape');
  await say(A, 'unheard'); await say(A, 'hello @here'); await B.waitForFunction(() => (window as any).alerts.length === 2); assert.deepEqual(await alerts(), ['plain one', 'hello @here']);
  await A.waitForSelector('#msgs .mention.me:has-text("@here")');

  // the live event can beat the send response: the message must never show twice
  await A.route('**/channels/*/messages', async (r) => { if (r.request().method() !== 'POST') return r.continue(); const res = await r.fetch(); await new Promise((d) => setTimeout(d, 1200)); await r.fulfill({ response: res }); });
  await say(A, 'only once'); await A.waitForSelector('#msgs li[data-id]:has-text("only once")');
  assert.equal(await A.locator('#msgs li', { hasText: 'only once' }).count(), 1); await A.waitForTimeout(1500);
  assert.equal(await A.locator('#msgs li', { hasText: 'only once' }).count(), 1); await A.unroute('**/channels/*/messages');

  // private note survives closing the profile
  const profile = async () => { await A.locator('#members button:has-text("par_bob"), #members li:has-text("par_bob")').first().click(); await A.waitForSelector('.pnote textarea:enabled'); };
  await profile(); await A.fill('.pnote textarea', 'plays bass'); await A.locator('.pnote textarea').blur(); await A.waitForSelector('#toast.show:has-text("Note saved")'); await A.keyboard.press('Escape');
  await A.waitForSelector('dialog', { state: 'hidden' }); await profile(); assert.equal(await A.inputValue('.pnote textarea'), 'plays bass'); await A.keyboard.press('Escape');

  // thread auto-archive control
  const chan = (await call(base, 'GET', '/communities', owner.token)).data.communities[0].channels[0].id;
  const m = (await call(base, 'POST', `/channels/${chan}/messages`, owner.token, { content: 'topic' })).data;
  const th = (await call(base, 'POST', `/messages/${m.id}/thread`, owner.token, { name: 'Topic' })).data.id;
  await A.click('.threadbtn'); await A.selectOption('select[aria-label="Archive automatically"]', '3'); await A.waitForSelector('#toast.show:has-text("Saved")');
  assert.equal((await call(base, 'GET', '/communities', owner.token)).data.communities[0].channels.find((c: any) => c.id === th).autoArchiveDays, 3);
  assert.deepEqual(errors, []);
  console.log('PARITY E2E OK');
} finally { await browser.close(); await app.close(); }
