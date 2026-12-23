// Optional ways in, on a phone: Google and Discord, a sign-in link, and a forgotten password that does not lose the saved messages.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices, type Page } from 'playwright';
import { createApp } from '../src/server.ts';
import { reg } from '../test/helpers.ts';
import { DISCORD, GOOGLE, mailbox, providers } from '../test/signin-helpers.ts';

const dir = mkdtempSync(join(tmpdir(), 'cv-signin-')), dbPath = join(dir, 'c.db'), p = await providers(), box = mailbox();
const app = await createApp({ rateLimit: false, dbPath, dataDir: dir, basePath: '/converune', sendMail: box.send, signinBase: p.base }), base = `http://localhost:${app.port}/converune`, browser = await chromium.launch();
const phone = async (name: string) => { const x = await (await browser.newContext({ ...devices['iPhone 14'] })).newPage(); x.setDefaultTimeout(15000); x.on('pageerror', (e) => { console.error(name, e); process.exitCode = 1; }); return x; };
const shot = async (x: Page, name: string) => { if (process.env.SHOTS) { await x.waitForTimeout(500); await x.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: name.startsWith('admin') }); } };
const settings = (x: Page) => x.evaluate(() => (document.querySelector('#settings') as HTMLElement).click());
const mailLink = async (to: string) => { for (let i = 0; i < 50 && !box.token(to); i++) await new Promise((r) => setTimeout(r, 100)); return `${base}/app#/mail/${box.token(to)}`; };
const open = async (x: Page, link: string) => { await x.goto('about:blank'); await x.goto(link); };
const PASS = 'first long password', NEXT = 'second long password', THIRD = 'third long password';
try {
  const boss = await reg(base, 'boss'), d = new DatabaseSync(dbPath); d.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(boss.id); d.close();
  // an admin turns it on
  const admin = await phone('admin'); await admin.goto(base + '/app'); await admin.waitForSelector('#auth:visible'); assert.equal(await admin.isVisible('#ways'), false, 'nothing extra until it is set up');
  await admin.evaluate((t) => localStorage.setItem('cc_token', t), boss.token); await admin.goto(base + '/admin'); await admin.waitForSelector('#mailstate:has-text("Off")');
  assert.equal(await admin.textContent('#googlecb'), base + '/api/auth/google/callback');
  // on a phone, the answer has to be on the screen next to the button that was pressed
  const answer = async (k: string, text: string) => { await admin.waitForSelector(`#${k}msg:has-text("${text}")`); assert.ok(await admin.evaluate((id) => { const r = document.getElementById(id)!.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, k + 'msg'), `${k}: the answer is on the screen`); };
  await admin.click('#mailform button'); await answer('mail', 'Username (for iCloud'); if (process.env.SHOTS) await admin.screenshot({ path: process.env.SHOTS + '/answer.png' });
  await admin.fill('#discordform [name=id]', '123'); await admin.fill('#discordform [name=secret]', 'nope'); await admin.click('#discordform button'); await answer('discord', 'long number');
  for (const [k, a] of [['google', GOOGLE], ['discord', DISCORD]] as const) { await admin.fill(`#${k}form [name=id]`, a.id); await admin.fill(`#${k}form [name=secret]`, a.secret); await admin.click(`#${k}form button`); await admin.waitForSelector(`#${k}state:text-is("On.")`); }
  for (const [n, v] of [['user', 'me'], ['pass', 'fake-mail-pass'], ['from', 'hello@example.com'], ['test', 'boss@example.com']]) await admin.fill(`#mailform [name=${n}]`, v);
  await admin.click('#mailform button'); await admin.waitForSelector('#mailstate:has-text("Sends from hello@example.com")'); await answer('mail', 'Saved.'); await shot(admin, 'admin-ways');

  // Google: a new account
  const G = await phone('google'); await G.goto(base + '/app'); await G.waitForSelector('[data-way=google]:visible'); await shot(G, 'signin');
  await G.click('[data-way=google]'); await G.waitForSelector('dialog h2:has-text("Pick a username")'); await shot(G, 'pick-name');
  await G.fill('dialog [name=username]', 'boss'); await G.click('#dlgOk'); await G.waitForSelector('dialog [role=alert]:has-text("taken")'); await G.fill('dialog [name=username]', 'gail'); await G.click('#dlgOk'); await G.waitForSelector('#conn.on');
  assert.equal(await G.evaluate(() => localStorage.getItem('cc_way')), null);
  // ... and the same account on another phone
  const G2 = await phone('google2'); await G2.goto(base + '/app'); await G2.click('[data-way=google]'); await G2.waitForSelector('#conn.on'); assert.equal(await G2.textContent('#mename'), 'gail');

  // username and password, with an email added on the way in
  const A = await phone('A'); await A.goto(base + '/app'); await A.fill('#authForm [name=username]', 'maya'); await A.fill('#authForm [name=password]', PASS); await A.click('button[value=register]');
  await A.waitForSelector('#rc'); const recovery = (await A.textContent('#rc'))!; await A.click('#dlgCancel'); await A.waitForSelector('dialog h2:has-text("Add an email?")'); await A.fill('dialog [name=email]', 'maya@home.example.com'); await A.click('#dlgOk'); await A.waitForSelector('#conn.on');
  await open(A, await mailLink('maya@home.example.com')); await A.waitForSelector('dialog h2:has-text("Confirm your email")'); await A.click('#dlgOk'); await A.waitForSelector('#toast:has-text("Email confirmed")');
  // connect Discord from settings
  await settings(A); await A.waitForSelector('dialog .item:has-text("maya@home.example.com")'); await A.evaluate(() => [...document.querySelectorAll('dialog .item')].find((x) => x.textContent!.startsWith('Discord'))!.scrollIntoView()); await shot(A, 'settings-ways');
  await A.click('dialog .item:has-text("Discord: not connected") button'); await A.fill('dialog [name=password]', PASS); await A.click('#dlgOk'); await A.waitForSelector('#toast:has-text("Discord is connected")');
  const D = await phone('discord'); await D.goto(base + '/app'); await D.click('[data-way=discord]'); await D.waitForSelector('#conn.on'); assert.equal(await D.textContent('#mename'), 'maya'); await D.context().close();
  // something to read back later: the saved messages of this account
  await A.waitForFunction(() => new Promise((r) => { const q = indexedDB.databases(); q.then((l) => r(l.length > 0)); }));
  const vault = () => { const x = new DatabaseSync(dbPath, { readOnly: true }); try { return (x.prepare("SELECT v.id, v.wraps FROM vaults v JOIN users u ON u.id = v.user_id WHERE u.username = 'maya'").get() as any); } finally { x.close(); } };
  const first = vault(); assert.ok(first, 'saved messages are on');

  // forgotten password, on a phone that never saw this account
  const forgot = async (x: Page, next: string) => {
    await x.goto(base + '/app'); await x.click('#forgot'); await x.waitForSelector('dialog h2:has-text("Choose a new password")'); await x.fill('dialog [name=email]', 'maya@home.example.com'); const n = box.mails.length; await x.click('#dlgOk'); await x.waitForSelector('dialog h2:has-text("Check your email")');
    for (let i = 0; i < 50 && box.mails.length === n; i++) await x.waitForTimeout(100);
    await open(x, await mailLink('maya@home.example.com')); await x.waitForSelector('dialog p:has-text("For maya")'); await x.fill('dialog [name=newPassword]', next); await x.click('#dlgOk'); await x.waitForSelector('#conn.on');
  };
  const B = await phone('B'); await forgot(B, NEXT); await B.waitForSelector('#unlockbar:has-text("old password"):visible'); await shot(B, 'old-password'); assert.equal(vault().id, first.id, 'a reset never throws the saved messages away');
  await B.click('#unlocknow'); await B.fill('dialog [name=old]', 'not this one either'); await B.click('#dlgOk'); await B.waitForSelector('#toast:has-text("does not open")');
  await B.click('#unlocknow'); await B.waitForSelector('dialog [name=old]'); await shot(B, 'unlock'); await B.fill('dialog [name=old]', PASS); await B.click('#dlgOk'); await B.waitForSelector('#unlockbar', { state: 'hidden' });
  // again, this time with the recovery code
  const C = await phone('C'); await forgot(C, THIRD); await C.waitForSelector('#unlockbar:has-text("old password"):visible'); await C.click('#unlocknow'); await C.fill('dialog [name=old]', recovery); await C.click('#dlgOk'); await C.waitForSelector('#unlockbar', { state: 'hidden' }); assert.equal(vault().id, first.id);
  // the newest password alone now opens everything on yet another phone; the first phone was signed out
  const E = await phone('E'); await E.goto(base + '/app'); await E.fill('#authForm [name=username]', 'maya'); await E.fill('#authForm [name=password]', THIRD); await E.click('button[value=login]'); await E.waitForSelector('#conn.on'); assert.equal(await E.isVisible('#unlockbar'), false);
  // an address where the username goes, plus the link it sends
  const F = await phone('F'); await F.goto(base + '/app'); await F.waitForSelector('#mailLogin:visible'); await F.click('#mailLogin'); await F.fill('dialog [name=email]', 'maya@home.example.com'); const n = box.mails.length; await F.click('#dlgOk'); await F.waitForSelector('dialog h2:has-text("Check your email")'); while (box.mails.length === n) await F.waitForTimeout(100);
  await open(F, await mailLink('maya@home.example.com')); await F.waitForSelector('dialog h2:has-text("Sign in as maya?")'); await F.click('#dlgOk'); await F.waitForSelector('#conn.on');
  // the recovery code is still offered
  const H = await phone('H'); await H.goto(base + '/app'); await H.waitForSelector('#ways:visible'); await H.click('#forgot'); await H.click('dialog button:has-text("Use a recovery code instead")'); await H.waitForSelector('dialog [name=recoveryCode]');
  console.log('ways in: admin set-up, Google, Discord, email link, forgotten password with saved messages kept OK');
} finally { await browser.close(); p.close(); await app.close(); }
