// Safety on a phone: the age question, a stranger who has to ask, a report about a child, and what the operator sees.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-safety-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath, safety: true }), base = `http://localhost:${app.port}`, b = await chromium.launch(), year = new Date().getFullYear();
const fresh = async () => { const p = await (await b.newContext({ ...devices['iPhone 14'] })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => { throw e; }); return p; };
const shot = async (p: any, n: string) => { if (process.env.SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }); } };
const age = async (p: any, y: number) => { await p.waitForSelector('dialog[open] select[name=year]'); await p.selectOption('select[name=month]', '01'); await p.selectOption('select[name=year]', String(y)); await p.tap('#dlgOk'); };
const open = async (token: string) => { const p = await fresh(); await p.addInitScript((t: string) => { if (!localStorage.getItem('seen')) { localStorage.setItem('cc_token', t); localStorage.setItem('seen', '1'); } }, token); await p.goto(base + '/app'); return p; };
const adult = async (n: string) => { const u = await reg(base, n); await call(base, 'PUT', '/me/birth', u.token, { birth: '1990-01' }); return u; };
try {
  // the question comes before anything that others see, explains itself, and does not say which answer it wants
  const p = await fresh(); await p.goto(base + '/'); await p.fill('#enterName', 'otis'); await p.tap('#enter .btn'); await p.waitForSelector('#conn.on'); await p.waitForTimeout(800); assert.equal(await p.locator('dialog[open]').count(), 0, 'nothing is asked on the way in'); await p.tap('#phoneChannels'); await p.tap('button[aria-label="Create rune"]'); await p.fill('dialog[open] input[name=name]', 'Den'); await p.tap('#dlgOk'); await p.waitForSelector('dialog[open]:has-text("Year you were born")'); await shot(p, 's-age');
  assert.ok(!/13|18|adult|young/i.test((await p.textContent('#dlgBody'))!.replace(/\d{4}/g, ''))); await p.tap('dialog[open] summary'); await p.waitForSelector('dialog[open] :text("It decides who can contact you")'); await p.tap('#dlgOk'); await p.waitForSelector('dialog[open] [role=alert]');
  await age(p, year - 15); await p.waitForSelector('#cname:has-text("Den")', { state: 'attached' }); await p.reload(); await p.waitForSelector('#conn.on'); assert.equal(await p.locator('dialog[open]').count(), 0, 'only asked once'); await p.tap('#phoneMe'); await p.tap('.pacts button:text-is(\"Settings\")'); await p.waitForSelector('dialog[open]:has-text("Only your friends can message you")'); await p.context().close();
  const k = await fresh(); await k.goto(base + '/'); await k.fill('#enterName', 'tiny'); await k.tap('#enter .btn'); await k.waitForSelector('#conn.on'); await k.tap('#phoneChannels'); await k.tap('button[aria-label="Create rune"]'); await k.fill('dialog[open] input[name=name]', 'Den'); await k.tap('#dlgOk'); await age(k, year - 9); await k.waitForSelector('#auth:has-text("at least 13")'); await k.reload(); await k.waitForSelector('#auth:has-text("at least 13")'); await shot(k, 's-closed'); await k.goto(base + '/safety'); assert.match((await k.textContent('main'))!, /Childline/); await shot(k, 's-page'); await k.context().close();

  // a stranger writes: a request, with no way to send pictures
  const a = await adult('maya'), s = await adult('stranger9'), A = await open(a.token), X = await open(s.token); await A.waitForSelector('#conn.on'); await X.waitForSelector('#conn.on'); await A.waitForTimeout(500);
  await X.tap('#phoneChannels'); await X.tap('[aria-label^="Direct messages"]'); await X.tap('#newChannel'); await X.fill('dialog[open] [name=names]', 'maya'); await X.tap('#dlgOk'); await X.waitForSelector('#text[placeholder^="Say who you are"]:not([disabled])'); assert.equal(await X.isVisible('#attach'), false);
  await X.fill('#text', 'hey, how old are you'); await X.tap('#send'); await X.waitForSelector('#msgs li:has-text("how old are you")');
  await A.tap('#phoneChannels'); await A.tap('[aria-label^="Direct messages"]'); await A.tap('button:has-text("Message requests (1)")'); await A.waitForSelector('dialog[open]:has-text("stranger9")'); await shot(A, 's-request');
  await A.tap('dialog[open] button:has-text("Accept")'); await A.waitForSelector('#msgs li:has-text("how old are you")'); await X.waitForSelector('#text[placeholder="Encrypted message"]'); assert.ok(await X.isVisible('#attach'));

  // asked again while the page is open: the server says so, the box comes back once, and the message still goes out
  { const d = new DatabaseSync(dbPath); d.exec("UPDATE users SET minor_until = NULL WHERE username = 'stranger9'"); d.close(); } await X.fill('#text', 'and where do you live'); await X.tap('#send'); await age(X, 1990); await X.waitForSelector('#msgs li[data-id]:has-text("where do you live")'); assert.equal(await X.locator('dialog[open]').count(), 0);

  // reporting it as a danger to a child blocks at once and shows where to get help
  await A.locator('#msgs li:has-text("how old are you") .more').tap({ force: true }); await A.tap('dialog[open] button:has-text("Report")'); await A.waitForSelector('dialog[open] select[name=why]'); await A.selectOption('select[name=why]', 'child'); await shot(A, 's-report'); await A.tap('#dlgOk'); await A.waitForSelector('dialog[open]:has-text("0800 1111")'); await shot(A, 's-thanks'); await A.tap('#dlgCancel');
  assert.equal((await call(base, 'GET', '/blocks', a.token)).data.blocks[0].username, 'stranger9');
  const boss = await adult('boss'), d = new DatabaseSync(dbPath); d.exec("UPDATE users SET is_admin = 1 WHERE username = 'boss'"); d.close(); const O = await open(boss.token); await O.waitForSelector('#conn.on'); await O.goto(base + '/admin'); await O.waitForSelector('#childhelp:visible'); await O.waitForSelector('li.report.child:has-text("how old are you")'); await shot(O, 's-admin');
  O.on('dialog', (x: any) => x.accept()); await O.tap('li.report.child button:has-text("Suspend stranger9")'); await X.waitForSelector('#auth:visible');
  console.log('age question, requests, child safety report and operator view OK');
} finally { await b.close(); await app.close(); }
