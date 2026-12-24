// A guest's only way back in is this browser, so nothing but a real sign-out may take it away: not a connection so slow that the server gives up waiting, not a server in trouble. A real sign-out says why.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, PW, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch();
try {
  const page = async () => { const p = await (await b.newContext({ ...devices['iPhone 14'] })).newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => { throw e; }); return p; };
  const g = await page(); await g.goto(base + '/'); await g.fill('#enterName', 'Robin'); await g.tap('#enter .btn'); await g.waitForSelector('#conn.on', { state: 'attached' }); const token = await g.evaluate(() => localStorage.getItem('cc_token')), keeps = async (why: string) => { assert.equal(await g.evaluate(() => localStorage.getItem('cc_token')), token, why); assert.ok(await g.evaluate(() => (document.querySelector('#auth') as HTMLElement).hidden), why); };
  // the words "here is my sign-in" take longer to arrive than the server waits for them
  let late = 0; await g.routeWebSocket(/\/ws$/, (ws) => { const s = ws.connectToServer(), first = late++ < 1; ws.onMessage((m) => { if (first) setTimeout(() => { try { s.send(m); } catch { /* the server has given up */ } }, 6500); else s.send(m); }); });
  await g.reload(); await g.waitForTimeout(8500); await keeps('a slow connection'); await g.waitForSelector('#conn.on', { state: 'attached' }); await g.evaluate(() => (window as any).__converune.closed(4408)); await g.waitForTimeout(300); await keeps('the server gave up waiting'); await g.waitForSelector('#conn.on', { state: 'attached' });
  // the server says "revoked" but cannot be asked whether that is so
  await g.route('**/api/me', (r) => r.fulfill({ status: 503, body: '{"error":"busy"}' })); await g.evaluate(() => (window as any).__converune.closed(4401)); await g.waitForTimeout(1500); await keeps('a server in trouble'); await g.unroute('**/api/me'); await g.waitForSelector('#conn.on', { state: 'attached' });
  // a real one: another device changed the password
  const a = await reg(base, 'mia_m'), p = await page(); await p.addInitScript((t: string) => { if (!sessionStorage.getItem('was')) { sessionStorage.setItem('was', '1'); localStorage.setItem('cc_token', t); } }, a.token); await p.goto(base + '/app'); await p.waitForSelector('#conn.on', { state: 'attached' });
  const other = (await call(base, 'POST', '/login', null, { username: 'mia_m', password: PW })).data.token, r = await call(base, 'PUT', '/me/password', other, { password: PW, newPassword: 'another-long-passphrase' }), r2 = r.status < 300 ? r : await call(base, 'POST', '/me/password', other, { password: PW, newPassword: 'another-long-passphrase' }); assert.ok(r2.status < 300, JSON.stringify([r, r2]));
  await p.waitForFunction(() => !(document.querySelector('#auth') as HTMLElement).hidden); assert.match((await p.textContent('#authErr'))!, /signed out here/); await p.fill('#authForm input[name=username]', 'mia_m'); await p.fill('#authForm input[name=password]', 'wrong-but-long-enough'); await p.tap('button[value=login]'); await p.waitForSelector('#authErr:has-text("do not match")');
  console.log('staying in: slow connections and a troubled server keep the sign-in, a real sign-out says so OK');
} finally { await b.close(); await app.close(); }
