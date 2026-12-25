// A guest on a phone who comes back under the same name is asked about it, and is asked once, properly, to keep the account after talking.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, b = await chromium.launch();
const phone = async () => { const p = await (await b.newContext({ ...devices['iPhone 14'] })).newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => { throw e; }); return p; };
const shot = async (p: any, n: string) => { if (process.env.SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }); } };
try {
  const host = await reg(base, 'maya'), c = (await call(base, 'POST', '/communities', host.token, { name: 'Film Club', encrypted: false })).data, code = (await call(base, 'POST', `/communities/${c.id}/invites`, host.token, {})).data.code;
  await call(base, 'POST', '/register', null, { quick: true, name: 'Otis' });
  const p = await phone(); await p.goto(`${base}/i/${code}`); await p.fill('#joinForm input', 'Otis'); await p.tap('#joinGo'); await p.waitForSelector('#joinErr:has-text("already called Otis")'); await shot(p, 'keep-taken-app');
  await p.tap('#joinGo'); await p.waitForSelector('#conn.on'); await p.waitForSelector('#text:not([disabled])');
  const say = async (t: string) => { await p.fill('#text', t); await p.tap('#send'); await p.waitForSelector(`#msgs li:has-text("${t}")`); };
  await say('hi everyone'); await say('what are we watching'); await p.fill('#text', 'still wri'); await p.waitForTimeout(5000); assert.equal(await p.isVisible('dialog[open]'), false, 'never on top of somebody who is writing');
  await say('still writing no more'); await p.waitForSelector('dialog[open]:has-text("Keep your account")'); await shot(p, 'keep-ask'); await p.tap('#dlgCancel'); await say('one more'); await p.waitForTimeout(5000); assert.equal(await p.isVisible('dialog[open]'), false, 'asked once');
  assert.equal(await p.isVisible('#keepbar'), true, 'the bar stays');
  // the same question on the front page
  const q = await phone(); await q.goto(base + '/'); await q.fill('#enterName', 'Otis'); await q.tap('#enter .btn'); await q.waitForSelector('#enterNote:has-text("already called Otis")'); await shot(q, 'keep-taken-home'); assert.equal(await q.textContent('#enter .btn'), 'I am new');
  await q.fill('#enterName', 'Otis the second'); assert.equal(await q.textContent('#enter .btn'), 'Go in'); await q.fill('#enterName', 'Otis'); await q.tap('#enter .btn'); await q.waitForSelector('#enter .btn:has-text("I am new")'); await q.tap('#enter .btn'); await q.waitForURL('**/app**');
  console.log('a name in use, and one proper question about keeping the account OK');
} finally { await b.close(); await app.close(); }
