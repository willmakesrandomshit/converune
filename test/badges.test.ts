import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
import { mailbox, setUp } from './signin-helpers.ts';
// @ts-ignore: browser code
import { BADGES, besideName, known } from '../public/assets/badges.js';
import { GRANTABLE, PHASES } from '../src/badges.ts';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'cv-badges-')), dbPath = join(dir, 'c.db'), box = mailbox(), opts = { rateLimit: false, dbPath, dataDir: dir, sendMail: box.send, signinBase: 'http://127.0.0.1:9' }; let app = await createApp(opts); const port = app.port, base = `http://localhost:${port}`;
  const sql = (q: string, ...p: any[]) => { const d = new DatabaseSync(dbPath); try { return d.prepare(q).all(...p) as any[]; } finally { d.close(); } }, badges = async (u: any) => (await call(base, 'GET', '/me', u.token)).data.user.badges.sort();
  return { base, box, sql, badges, restart: async () => { await app.close(); app = await createApp({ ...opts, port }); for (let i = 0; i < 5; i++) await fetch(base + '/healthz').catch(() => {}); }, close: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}
const APPLY = { kind: 'creator', about: 'I make videos about trains and people copy my name.', links: ['https://example.com/me'] };

test('the browser knows a picture and words for every badge the server can give', () => {
  for (const id of ['staff', ...PHASES, ...GRANTABLE]) assert.ok(BADGES[id]?.[0] && BADGES[id][1] && BADGES[id][2], id);
  assert.deepEqual(known(['og', 'nonsense', 'verified']), ['verified', 'og']); assert.deepEqual(besideName(['og', 'verified', 'alpha', 'staff']), ['staff', 'verified']);
});

test('phases: nothing until an admin starts one, then everyone here gets it, OG for the first thousand and never again', async () => {
  const t = await setup();
  try {
    const boss = await reg(t.base, 'boss'), old = await reg(t.base, 'early_e'); t.sql("UPDATE users SET is_admin = 1 WHERE username = 'boss'"); assert.deepEqual(await t.badges(old), [], 'other servers do not hand these out');
    assert.equal((await call(t.base, 'PUT', '/admin/phase', old.token, { phase: 'beta' })).status, 404); assert.equal((await call(t.base, 'PUT', '/admin/phase', boss.token, { phase: 'gamma' })).status, 400);
    assert.deepEqual((await call(t.base, 'PUT', '/admin/phase', boss.token, { phase: 'early-alpha' })).data, { phase: 'early-alpha', og: true }); assert.deepEqual(await t.badges(old), ['early-alpha', 'og']);
    const guest = (await call(t.base, 'POST', '/register', null, { quick: true, name: 'visitor' })).data; assert.deepEqual(await t.badges(guest), ['early-alpha', 'og']);
    const no = async (n: string) => (await call(t.base, 'GET', '/users/' + n, boss.token)).data.og; assert.deepEqual([await no('boss'), await no('early_e'), await no('visitor')], [1, 2, 3]);
    const brief = await reg(t.base, 'only_a_look'); assert.equal(await no('only_a_look'), 4); await call(t.base, 'DELETE', '/me', brief.token, { password: 'correct-horse-battery' }); assert.equal(t.sql("SELECT COUNT(*) n FROM users WHERE og_no = 4")[0].n, 0, 'free again');
    // 997 more people: together exactly 1,000
    t.sql("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 996) INSERT INTO users (id, username, pw_hash, created_at) SELECT 'x' || i, 'filler' || i, 'x', 1 FROM n");
    const last = await reg(t.base, 'thousandth'), late = await reg(t.base, 'too_late'); assert.ok((await t.badges(last)).includes('og')); assert.deepEqual(await t.badges(late), ['early-alpha']);
    t.sql("UPDATE users SET deleted_at = 1 WHERE username LIKE 'filler%'"); assert.deepEqual(await t.badges(await reg(t.base, 'after_all')), ['early-alpha'], 'people leaving does not open it again');
    await call(t.base, 'PUT', '/admin/phase', boss.token, { phase: 'alpha' }); assert.deepEqual(await t.badges(old), ['alpha', 'early-alpha', 'og'], 'still here, so the next one too'); assert.deepEqual(await t.badges(await reg(t.base, 'newer_n')), ['alpha']); assert.deepEqual(t.sql("SELECT badges FROM users WHERE username = 'after_all'")[0].badges, 'early-alpha', 'someone away does not get it');
    await t.restart(); assert.ok((await t.badges(boss)).includes('staff')); t.sql("UPDATE users SET is_admin = 0 WHERE username = 'boss'"); await t.restart(); assert.ok((await t.badges(boss)).includes('staff'), 'staff can be given on its own, so losing admin does not take it away');
  } finally { await t.close(); }
});

test('verification: who may apply, what is refused, and what a decision does', async () => {
  const t = await setup();
  try {
    const boss = await reg(t.base, 'boss'), a = await reg(t.base, 'maya'), b = await reg(t.base, 'otis'); t.sql("UPDATE users SET is_admin = 1, email = 'boss@example.com' WHERE username = 'boss'"); await setUp(t.base, boss.token); t.box.mails.length = 0;
    const post = (u: any, x: any = {}) => call(t.base, 'POST', '/me/verification', u.token, { ...APPLY, ...x }), state = async (u: any) => (await call(t.base, 'GET', '/me/verification', u.token)).data;
    assert.equal((await state(a)).needs.length, 2); assert.equal((await post(a)).status, 403); t.sql("UPDATE users SET email = username || '@example.com', created_at = created_at - 400000000 WHERE username IN ('maya', 'otis')"); assert.deepEqual((await state(a)).needs, []);
    for (const x of [{ kind: 'king' }, { about: 'short' }, { links: [] }, { links: ['http://example.com'] }, { links: ['javascript:alert(1)'] }, { links: ['https://a@example.com'] }, { links: ['https://localhost'] }, { links: Array(4).fill('https://example.com') }]) { t.sql("DELETE FROM verify_requests"); assert.equal((await call(t.base, 'POST', '/me/verification', a.token, { ...APPLY, ...x })).status, 400, JSON.stringify(x)); }
    assert.equal((await post(a)).status, 201); assert.equal((await post(a)).status, 409); assert.equal((await state(a)).request.status, 'open'); assert.match(t.box.last('boss@example.com')!.subject, /applied for verification/); assert.ok(!/trains|maya/.test(t.box.last('boss@example.com')!.text));
    assert.equal((await call(t.base, 'GET', '/admin/verification', a.token)).status, 404); let q = (await call(t.base, 'GET', '/admin/verification', boss.token)).data.requests; assert.equal(q.length, 1); assert.equal(q[0].username, 'maya'); assert.equal(q[0].email, undefined);
    assert.equal((await call(t.base, 'POST', `/admin/verification/${q[0].id}`, a.token, { approve: true })).status, 404); assert.equal((await call(t.base, 'POST', `/admin/verification/${q[0].id}`, boss.token, { approve: true })).status, 200); assert.deepEqual(await t.badges(a), ['verified']); assert.match(t.box.last('maya@example.com')!.subject, /You are verified/); assert.equal((await post(a)).status, 409); assert.equal((await call(t.base, 'POST', `/admin/verification/${q[0].id}`, boss.token, { approve: false })).status, 404, 'decided once');
    await post(b); q = (await call(t.base, 'GET', '/admin/verification', boss.token)).data.requests; await call(t.base, 'POST', `/admin/verification/${q[0].id}`, boss.token, { approve: false, note: 'your name was not on the page' }); const s = await state(b); assert.equal(s.request.note, 'your name was not on the page'); assert.equal(s.needs.length, 1); assert.equal((await post(b)).status, 403); assert.deepEqual(await t.badges(b), []);
    t.sql('UPDATE verify_requests SET decided_at = decided_at - 1300000000'); assert.equal((await post(b)).status, 201); await call(t.base, 'DELETE', '/me/verification', b.token); assert.equal((await call(t.base, 'GET', '/admin/verification', boss.token)).data.requests.length, 0);
    const give = (badge: string, on = true, by = boss) => call(t.base, 'POST', '/admin/users/otis/badges', by.token, { badge, on }); assert.equal((await give('bughunter')).status, 200); assert.deepEqual(await t.badges(b), ['bughunter']); assert.equal((await give('alpha')).status, 400); assert.equal((await give('verified', true, b)).status, 404); await give('bughunter', false); assert.deepEqual(await t.badges(b), []);
  } finally { await t.close(); }
});
