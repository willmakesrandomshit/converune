// A private group of friends on phones: pick them, name it, add one, somebody leaves or deletes their account, a new phone still gets in, and the app opens where you were.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, PW, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch();
try {
  const who: any = {}; for (const n of ['mia_m', 'leo_l', 'zoe_z', 'max_x', 'ada_a']) who[n] = await reg(base, n);
  for (const n of ['leo_l', 'zoe_z', 'max_x', 'ada_a']) { await call(base, 'POST', '/friends', who.mia_m.token, { username: n }); await call(base, 'POST', '/friends', who[n].token, { username: 'mia_m' }); }
  const page = async (n: string) => { const p = await (await b.newContext({ ...devices['iPhone 14'], colorScheme: 'dark' })).newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript((t: string) => { localStorage.setItem('cc_token', t); localStorage.setItem('cc_install_shown', '1'); }, who[n].token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on', { state: 'attached' }); await p.waitForTimeout(700); return p; };
  const A = await page('mia_m'), L = await page('leo_l'), Z = await page('zoe_z'), M = await page('max_x'), D = await page('ada_a');
  const say = async (p: any, t: string) => { await p.fill('#text', t); await p.tap('#send'); await p.waitForSelector(`#msgs li[data-id]:has-text("${t}")`); }, sees = (p: any, t: string) => p.waitForSelector(`#msgs li[data-id]:has-text("${t}")`), title = (p: any, re: RegExp) => p.waitForFunction((r: string) => new RegExp(r).test(document.querySelector('#chtitle')!.textContent!), re.source);
  const menu = async (p: any, what: string) => { await p.tap('#chtitle'); await p.locator(`dialog[open] button:has-text("${what}")`).tap(); }, enter = async (p: any, re: string) => { await p.tap('#phoneDms'); await p.locator('#clist button', { hasText: new RegExp(re) }).first().tap(); };
  await A.tap('#phoneDms'); await A.tap('#newChannel'); await A.locator('.pickPeople label:has-text("leo_l")').tap(); await A.locator('.pickPeople label:has-text("zoe_z")').tap(); await A.locator('.pickPeople label:has-text("ada_a")').tap(); if (process.env.SHOTS) await A.screenshot({ path: process.env.SHOTS + '/pick.png' }); await A.tap('#dlgOk'); await title(A, /ada_a, leo_l, zoe_z/); await A.waitForTimeout(1200); await say(A, 'hi all');
  for (const p of [L, Z, D]) { await enter(p, 'mia_m'); await sees(p, 'hi all'); } await say(L, 'hey from leo');
  await menu(L, 'Name this group'); await L.fill('dialog[open] input[name=name]', 'Pizza friday'); await L.tap('#dlgOk'); for (const p of [A, L, Z]) await title(p, /Pizza friday/); assert.equal((await call(base, 'PUT', `/dms/${(await call(base, 'GET', '/dms', who.mia_m.token)).data.dms[0].id}/name`, who.max_x.token, { name: 'x' })).status, 404, 'only people in it can name it');
  await menu(A, 'Add a friend'); await A.waitForSelector('.pickPeople label:has-text("max_x")'); assert.equal(await A.locator('.pickPeople label').count(), 1); await A.locator('.pickPeople label').tap(); await A.tap('#dlgOk'); await A.waitForSelector('#toast:has-text("max_x was added")', { state: 'attached' }); await enter(M, 'Pizza friday'); await say(A, 'welcome max'); await sees(M, 'welcome max'); await sees(Z, 'welcome max');
  // reopening goes back to this chat
  await Z.reload(); await title(Z, /Pizza friday/); await sees(Z, 'welcome max');
  // Leo leaves: he is out, the others are told and carry on, also from a phone that was not there before
  const id = (await call(base, 'GET', '/dms', who.leo_l.token)).data.dms[0]; await menu(L, 'Leave group'); if (process.env.SHOTS) await L.screenshot({ path: process.env.SHOTS + '/leave.png' }); await L.tap('#dlgOk'); await L.waitForFunction(() => !/Pizza/.test(document.querySelector('#chtitle')!.textContent!)); await A.waitForSelector('#toast:has-text("leo_l left the group")', { state: 'attached' });
  assert.equal((await call(base, 'GET', `/channels/${id.channelId}/messages`, who.leo_l.token)).status, 404); assert.equal((await call(base, 'GET', '/dms', who.leo_l.token)).data.dms.length, 0); await say(Z, 'leo is gone'); await sees(A, 'leo is gone'); await sees(M, 'leo is gone');
  const gone = await call(base, 'DELETE', '/me', who.ada_a.token, { password: PW }); assert.ok(gone.status < 300, JSON.stringify(gone));
  who.zoe2 = (await call(base, 'POST', '/login', undefined, { username: 'zoe_z', password: PW })).data; assert.ok(who.zoe2.token, JSON.stringify(who.zoe2)); const Z2 = await page('zoe2'); await enter(Z2, 'Pizza friday'); await Z2.waitForTimeout(1500); await say(A, 'after the new phone'); await sees(Z2, 'after the new phone'); await say(Z2, 'zoe on a new phone'); await sees(A, 'zoe on a new phone'); await sees(M, 'zoe on a new phone');
  // the one who started it leaves too, and the rest still talk
  await menu(A, 'Leave group'); await A.waitForSelector('dialog[open]:has-text("nobody can be added")'); await A.tap('#dlgOk'); await Z2.waitForSelector('#toast:has-text("mia_m left the group")', { state: 'attached' }); await say(M, 'still here'); await sees(Z2, 'still here');
  for (const n of ['max_x', 'zoe2']) assert.equal((await call(base, 'POST', `/communities/${id.id}/leave`, who[n].token)).status, 200);
  console.log('groups: pick, name, add, leave, deleted account, new phone, coming back OK');
} finally { await b.close(); await app.close(); }
