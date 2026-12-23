// Moving to another address: people who used the old one end up signed in at the new one, with every message readable.
// Two real HTTPS addresses in a real browser, through a small local proxy, because browsers keep storage per address.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as http } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { createServer as tls } from 'node:tls';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createApp } from '../src/server.ts';
import { call, listen, PW, reg } from '../test/helpers.ts';
const dir = mkdtempSync(join(tmpdir(), 'cv-moved-')), dbPath = join(dir, 'c.db'), OLD = 'https://old.test/converune', NEW = 'https://chat.old.test';
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=old.test', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore' });
let app = await createApp({ rateLimit: false, dbPath, dataDir: dir, basePath: '/converune' });
const quiet = (s: any) => s.on('error', () => s.destroy()), pipe = (a: any, b: any) => { quiet(a); quiet(b); a.pipe(b).pipe(a); a.on('close', () => b.destroy()); b.on('close', () => a.destroy()); };
const edge = tls({ key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) }, (s) => pipe(s, connect(app.port, 'localhost'))); edge.on('tlsClientError', () => {}); await new Promise<void>((r) => edge.listen(0, '127.0.0.1', r));
const proxy = http((_q, r) => { r.writeHead(502); r.end(); }); proxy.on('connect', (q, s) => { if (!/^(chat\.)?old\.test:443$/.test(q.url!)) return void s.destroy(); s.write('HTTP/1.1 200 OK\r\n\r\n'); pipe(s, connect((edge.address() as AddressInfo).port, '127.0.0.1')); }); await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ proxy: { server: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}` } });
const person = async () => { const c = await browser.newContext({ ignoreHTTPSErrors: true }), p = await c.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => { throw e; }); return p; };
const say = async (p: any, text: string) => { await p.waitForSelector('#text:not([disabled])'); await p.fill('#text', text); await p.click('#send'); await p.waitForSelector(`#msgs li:has-text("${text}")`); };
const openDm = async (p: any) => { await p.click('[aria-label^="Direct messages"]'); await p.waitForSelector('#chtitle:has-text("@")'); };
const device = (p: any) => p.evaluate(async () => { const n = (await indexedDB.databases()).find((d: any) => d.name.startsWith('concord-e2ee-'))?.name; if (!n) return null; const db: any = await new Promise((r) => { const q = indexedDB.open(n); q.onsuccess = () => r(q.result); }); const out = await new Promise((r) => { const q = db.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => r(q.result.length); }); db.close(); return out; });
try {
  // before: two people talk at the old address, and one arrived with only a name
  let base = `http://localhost:${app.port}/converune`; const a = await reg(base, 'maya'), b = await reg(base, 'sam');
  const comm = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data, inv = (await call(base, 'POST', `/communities/${comm.id}/invites`, a.token, {})).data.code; assert.ok(inv);
  const signIn = async (name: string) => { const p = await person(); await p.goto(OLD + '/app'); await p.fill('#authForm [name=username]', name); await p.fill('#authForm [name=password]', PW); await p.click('#authForm button[value=login]'); await p.waitForSelector('#conn.on'); return p; };
  const A = await signIn('maya'), B = await signIn('sam'); await B.waitForTimeout(500);
  await call(base, 'POST', '/dms', a.token, { usernames: ['sam'] }); await A.reload(); await A.waitForSelector('#conn.on');
  await openDm(A); await say(A, 'see you at nine'); await openDm(B); await B.waitForSelector('#msgs li:has-text("see you at nine")'); await say(B, 'bringing snacks'); await A.waitForSelector('#msgs li:has-text("bringing snacks")');
  await A.evaluate(() => { localStorage.setItem('other_site_setting', 'keep me'); localStorage.setItem('cc_prefs', JSON.stringify({ theme: 'tide' })); }); await A.waitForTimeout(1200);
  const devices = async () => (await call(base, 'GET', '/sessions', a.token)).status === 200 && (await A.evaluate(() => localStorage.getItem('cc_token')));
  const token = await devices(), before = await device(A); assert.ok(token && before > 3);

  // the switch
  const port = app.port; await app.close(); app = await createApp({ rateLimit: false, dbPath, dataDir: dir, port, publicUrl: NEW, movedFrom: OLD, legacyBasePath: '/concord' }); base = `http://localhost:${app.port}`;

  // a tab still open at the old address stops, and is not signed out by it
  const stuck = await A.evaluate(async () => (await fetch('api/me', { headers: { authorization: 'Bearer ' + localStorage.getItem('cc_token') } })).status); assert.equal(stuck, 410);
  await A.waitForTimeout(2500); assert.notEqual(await A.getAttribute('#conn', 'class'), 'on'); assert.equal(await A.evaluate(() => localStorage.getItem('cc_token')), token);

  // old links end up in the right place, signed in, on the same device, with everything readable
  await A.goto(OLD + '/app'); await A.waitForSelector('#conn.on'); assert.equal(new URL(A.url()).origin, NEW); assert.equal(new URL(A.url()).pathname, '/app');
  assert.equal(await A.evaluate(() => localStorage.getItem('cc_token')), token); assert.equal(await A.evaluate(() => document.documentElement.dataset.theme), 'tide'); assert.ok(await device(A) >= before, 'all keys came along');
  await openDm(A); for (const t of ['see you at nine', 'bringing snacks']) await A.waitForSelector(`#msgs li:has-text("${t}")`); assert.equal(await A.locator('#msgs li:has-text("🔒")').count(), 0);
  await B.goto(`${OLD}/i/${inv}`); await B.waitForSelector('dialog[open]:has-text("Den"), #cname:has-text("Den")'); assert.equal(new URL(B.url()).origin, NEW); if (await B.isVisible('dialog[open]')) { await B.waitForTimeout(10_500); assert.equal(await B.isVisible('#bootfail'), false, 'taking your time is not an error'); await B.click('#dlgOk'); } await B.waitForSelector('#conn.on'); await B.waitForSelector('#cname:has-text("Den")');
  await openDm(B); await say(B, 'new place, same snacks'); await A.waitForSelector('#msgs li:has-text("new place, same snacks")'); await say(A, 'found it'); await B.waitForSelector('#msgs li:has-text("found it")');
  await A.reload(); await A.waitForSelector('#conn.on'); await openDm(A); await A.waitForSelector('#msgs li:has-text("found it")');

  // handed over once only, and the old copy is removed a day later without touching what belongs to others
  const left = async () => { const p = await A.context().newPage(); await p.goto('https://old.test/converune/healthz'); const out = await p.evaluate(async () => ({ keys: Object.keys(localStorage).sort(), stores: (await indexedDB.databases()).map((d) => d.name).filter((n) => n!.startsWith('concord-e2ee-')).length })); await p.close(); return out; };
  const kept = await left(); assert.ok(kept.keys.includes('cc_moved') && kept.keys.includes('cc_token') && kept.stores === 1, 'the old copy stays for a day, in case');
  await A.evaluate(() => { localStorage.removeItem('cc_token'); localStorage.removeItem('cc_carried'); }); await A.reload(); await A.waitForSelector('#auth:visible'); assert.equal(await A.evaluate(() => localStorage.getItem('cc_token')), null, 'an old sign-in never comes back');
  await A.evaluate((t) => { localStorage.setItem('cc_token', t!); localStorage.setItem('cc_carried', String(Date.now() - 2 * 86400_000)); }, token); await A.reload(); await A.waitForSelector('#conn.on'); await A.waitForFunction(() => localStorage.getItem('cc_carried') === 'done');
  assert.deepEqual(await left(), { keys: ['cc_moved', 'other_site_setting'], stores: 0 }); await openDm(A); await A.waitForSelector('#msgs li:has-text("found it")');

  // somebody new is not held up, and the front page signs people in too
  const C = await person(); await C.goto(NEW + '/'); await C.fill('#enterName', 'noor'); await C.click('#enter .btn'); await C.waitForSelector('#conn.on'); assert.equal(new URL(C.url()).origin, NEW);

  // everything that is not a page keeps working at the old address
  const o = `http://localhost:${app.port}`, to = async (p: string) => { const r = await fetch(o + p, { redirect: 'manual' }); return [r.status, r.headers.get('location')]; };
  assert.deepEqual(await to('/converune'), [302, NEW + '/']); assert.deepEqual(await to('/converune/docs?x=1'), [302, NEW + '/docs?x=1']); assert.deepEqual(await to('/concord/app'), [302, NEW + '/app']); assert.deepEqual(await to('/converune/assets/brand/og.png'), [200, null]);
  assert.equal((await call(o + '/converune', 'GET', '/me', token as string)).status, 200, 'bots'); const ws = listen(app.port, token as string, '/converune/ws'); await ws.waitFor((e) => e.type === 'ready'); ws.ws.close();
  const frame = await fetch(o + '/converune/carry'); assert.match(frame.headers.get('content-security-policy')!, /frame-ancestors https:\/\/chat\.old\.test;/); assert.equal((await fetch(o + '/carry')).status, 404);
  for (const p of ['/', '/docs', '/sitemap.xml', '/robots.txt', '/app']) { const t = await (await fetch(o + p)).text(); assert.ok(!/%[A-Z]+%/.test(t), p); assert.ok(!t.includes(OLD + '/') , p); }
  assert.match(await (await fetch(o + '/robots.txt')).text(), /Sitemap: https:\/\/chat\.old\.test\/sitemap\.xml/);
  console.log('moved to a new address: sign-ins, keys, messages, invites, bots and old links OK');
} finally { await browser.close(); proxy.closeAllConnections(); proxy.close(); edge.close(); await app.close(); rmSync(dir, { recursive: true, force: true }); }
