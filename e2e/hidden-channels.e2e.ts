// A hidden channel in an encrypted rune, in real browsers: who has the role reads it, who has not gets no keys, and losing the role ends it without a reload.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch();
try {
  const who: any = {}, ok = async (n: string, method: string, path: string, body?: unknown) => { const r = await call(base, method, path, who[n].token, body); assert.ok(r.status < 300, `${path} ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  for (const n of ['mia_h', 'leo_h', 'zoe_h']) who[n] = await reg(base, n);
  const page = async (n: string) => { const p = await (await b.newContext({ viewport: { width: 1200, height: 800 } })).newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => { throw e; }); await p.addInitScript((t: string) => { localStorage.setItem('cc_token', t); localStorage.setItem('cc_welcomed', '1'); }, who[n].token); await p.goto(base + '/app'); await p.waitForSelector('#composer', { state: 'attached' }); return p; };
  const c = await ok('mia_h', 'POST', '/communities', { name: 'The Den' }), A = await page('mia_h'); await A.waitForFunction(() => !(document.querySelector('#text') as any).disabled);
  const code = (await ok('mia_h', 'POST', `/communities/${c.id}/invites`, {})).code; for (const n of ['leo_h', 'zoe_h']) await ok(n, 'POST', `/invites/${code}/join`);
  const L = await page('leo_h'), Z = await page('zoe_h'), role = (await ok('mia_h', 'POST', `/communities/${c.id}/roles`, { name: 'Crew', perms: [] })).id, give = (n: string, on: boolean) => ok('mia_h', 'PUT', `/communities/${c.id}/members/${who[n].id}/roles`, { roles: on ? [role] : [] });
  const crew = (await ok('mia_h', 'POST', `/communities/${c.id}/channels`, { name: 'crew-only' })).id; await give('leo_h', true); await ok('mia_h', 'PUT', `/channels/${crew}/overrides`, { overrides: [{ roleId: 'everyone', view: -1, send: 0 }, { roleId: role, view: 1, send: 1 }] });
  const open = async (p: any, name: string) => { await p.locator('#clist button', { hasText: name }).first().click(); await p.waitForFunction(() => !(document.querySelector('#text') as any).disabled); }, say = async (p: any, t: string) => { await p.fill('#text', t); await p.press('#text', 'Enter'); await p.waitForSelector(`#msgs li[data-id]:has-text("${t}")`); }, sees = (p: any, t: string) => p.waitForSelector(`#msgs li[data-id]:has-text("${t}")`);
  const keys = async () => (await ok('mia_h', 'GET', `/rooms/${crew}`)), until = async (f: (k: any) => boolean, what: string) => { for (let i = 0; i < 60; i++) { if (f(await keys())) return; await new Promise((r) => setTimeout(r, 250)); } assert.fail(what + ': ' + JSON.stringify(await keys())); };
  await open(A, 'crew-only'); await say(A, 'plan for friday'); await until((k) => k.ready && k.roster.includes(who.leo_h.id) && !k.pending.length, 'leo gets the keys by itself');
  await open(L, 'crew-only'); await say(A, 'bring snacks'); await sees(L, 'bring snacks'); await say(L, 'on it'); await sees(A, 'on it');
  if (process.env.SHOTS) await L.screenshot({ path: process.env.SHOTS + '/hidden-channel.png' });
  assert.equal(await Z.locator('#clist button', { hasText: 'crew-only' }).count(), 0); assert.ok(!(await keys()).roster.includes(who.zoe_h.id), 'zoe has no keys');
  await give('leo_h', false); await L.waitForFunction(() => ![...document.querySelectorAll('#clist button')].some((x) => x.textContent!.includes('crew-only'))); await until((k) => !k.removed.length, 'the keys are renewed without anybody doing anything'); await say(A, 'surprise party for leo');
  assert.equal(await L.locator('text=surprise party').count(), 0);
  await give('zoe_h', true); await until((k) => k.roster.includes(who.zoe_h.id) && !k.pending.length, 'zoe is let in'); await open(Z, 'crew-only'); await say(A, 'welcome zoe'); await sees(Z, 'welcome zoe'); assert.equal(await Z.locator('text=surprise party').count(), 0, 'nothing from before she came');
  await open(Z, 'general'); await say(Z, 'hello everybody'); await open(L, 'general'); await sees(L, 'hello everybody');
  console.log('hidden channels: own keys, let in, taken out, the rest carries on OK');
} finally { await b.close(); await app.close(); }
