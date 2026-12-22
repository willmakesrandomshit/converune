// Clicks through the platform admin console in a real browser: denied state, stats, report handling, search, suspend.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg, PW } from '../test/helpers.ts';

const dir = mkdtempSync(join(tmpdir(), 'cv-admin-')), dbPath = join(dir, 't.db');
const GOOD = 'goodkey0123456789abcd';
const giphy = createServer((q, r) => { const ok = q.url!.includes('api_key=' + GOOD + '&'); r.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' }); r.end(JSON.stringify(ok ? { data: [] } : {})); });
await new Promise<void>((r) => giphy.listen(0, '127.0.0.1', r));
const opts = { dbPath, dataDir: dir, rateLimit: false, basePath: '/converune', gifBase: `http://127.0.0.1:${(giphy.address() as any).port}` };
let app = await createApp(opts);
let base = `http://localhost:${app.port}/converune`;
const browser = await chromium.launch();
try {
  const boss = await reg(base, 'console_boss'), troll = await reg(base, 'console_troll');
  const d = new DatabaseSync(dbPath); d.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(boss.id); d.close();
  const c = (await call(base, 'POST', '/communities', troll.token, { name: 'T', encrypted: false })).data;
  const code = (await call(base, 'POST', `/communities/${c.id}/invites`, troll.token, {})).data.code;
  await call(base, 'POST', `/invites/${code}/join`, boss.token);
  const chan = (await call(base, 'GET', '/communities', troll.token)).data.communities[0].channels[0].id;
  const msg = (await call(base, 'POST', `/channels/${chan}/messages`, troll.token, { content: '<img src=x onerror=window.pwned=1> bad' })).data;
  assert.equal((await call(base, 'POST', `/messages/${msg.id}/report`, boss.token, { reason: 'abuse' })).status, 201);

  const p = await (await browser.newContext()).newPage(); const errors: string[] = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/admin'); await p.waitForSelector('#denied:not([hidden])'); assert.equal(await p.locator('#panel').isVisible(), false);
  await p.evaluate((t) => localStorage.setItem('cc_token', t), troll.token); await p.reload(); await p.waitForSelector('#denied:not([hidden])');
  await p.evaluate((t) => localStorage.setItem('cc_token', t), boss.token); await p.reload(); await p.waitForSelector('#reports .report');
  assert.match(await p.locator('#stats').innerText(), /Users\s+2/);
  assert.match(await p.locator('.snap').innerText(), /<img src=x/); assert.equal(await p.evaluate(() => (window as any).pwned), undefined);
  await p.click('text=Delete message'); await p.waitForSelector('#noreports:not([hidden])');
  await p.fill('input[name=q]', 'troll'); await p.click('#search button'); await p.waitForFunction(() => document.querySelectorAll('#users tbody tr').length === 1);
  p.on('dialog', (x) => x.accept());
  await p.click('#users button:has-text("Suspend")'); await p.waitForSelector('#users button:has-text("Unsuspend")');
  assert.equal((await call(base, 'GET', '/me', troll.token)).status, 401);
  await p.click('#users button:has-text("Unsuspend")'); await p.waitForSelector('#users td:has-text("active")');
  // GIPHY key: a bad key is refused, a good one is stored privately, never echoed, survives a restart and can be removed
  const file = join(dir, 'giphy.key'), gifs = async () => (await call(base, 'GET', '/config')).data.gifs;
  const save = async (k: string, say: string) => { await p.fill('#gifform input', k); await p.click('#gifform button'); await p.waitForSelector(`#gifmsg:has-text("${say}")`); assert.equal(await p.inputValue('#gifform input'), ''); };
  await save('badkey0123456789abcd', 'did not accept'); assert.equal(existsSync(file), false); assert.equal(await gifs(), false);
  await save(GOOD, 'GIFs are on'); assert.equal(await gifs(), true); assert.equal(readFileSync(file, 'utf8'), GOOD); assert.equal(statSync(file).mode & 0o777, 0o600);
  await call(base, 'POST', '/login', null, { username: 'console_troll', password: PW }).then(async (r) => { for (const m of ['GET', 'PUT', 'DELETE']) assert.equal((await call(base, m, '/admin/gif-key', r.data.token, m === 'PUT' ? { key: GOOD } : undefined)).status, 404); });
  for (const path of ['/admin/gif-key', '/config', '/admin/stats', '/me/export']) assert.doesNotMatch(JSON.stringify((await call(base, 'GET', path, boss.token)).data), /goodkey/);
  const q = new DatabaseSync(dbPath, { readOnly: true }); assert.doesNotMatch(JSON.stringify(q.prepare("SELECT * FROM audit_log WHERE action LIKE 'gif%'").all()), /goodkey/); q.close();
  // backup password: must match, must be confirmed as saved, stored privately and never echoed
  const bk = async (x: string, y: string) => { await p.fill('#bkform input[name=a]', x); await p.fill('#bkform input[name=b]', y); await p.check('#bkform input[name=saved]'); await p.click('#bkform button'); };
  await bk('a long enough password', 'a long enough passwerd'); await p.waitForSelector('#bkmsg:has-text("different")'); assert.equal(existsSync(join(dir, 'backup.pass')), false);
  await bk('a long enough password', 'a long enough password'); await p.waitForSelector('#bkmsg:has-text("Saved")'); assert.equal(readFileSync(join(dir, 'backup.pass'), 'utf8'), 'a long enough password'); assert.equal(statSync(join(dir, 'backup.pass')).mode & 0o777, 0o600);
  assert.equal(await p.inputValue('#bkform input[name=a]'), ''); assert.doesNotMatch(JSON.stringify((await call(base, 'GET', '/admin/backup-password', boss.token)).data), /long enough/); assert.equal((await call(base, 'PUT', '/admin/backup-password', boss.token, { password: 'short' })).status, 400);
  await app.close(); app = await createApp(opts); base = `http://localhost:${app.port}/converune`; assert.equal(await gifs(), true, 'kept across a restart');
  assert.equal((await call(base, 'DELETE', '/admin/gif-key', boss.token)).status, 200); assert.equal(await gifs(), false); assert.equal(existsSync(file), false);
  assert.deepEqual(errors, []);
  console.log('ADMIN E2E OK');
} finally { await browser.close(); await app.close(); giphy.close(); rmSync(dir, { recursive: true, force: true }); }
