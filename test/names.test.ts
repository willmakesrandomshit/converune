import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { crude } from '../src/names.ts';
import { call, reg } from './helpers.ts';

test('names: hateful ones are caught however they are spelled, ordinary ones are left alone', () => {
  for (const n of ['jewraper', 'JewRaper2', 'r4pist', 'r.a.p.e', 'raaaape', 'xX_h1tler_Xx', 'NaziBoy', 'n1gger', 'pedo', 'big_pedo', 'paedophile', 'user1488', 'k i k e', 'Hittler_x']) assert.equal(crude(n), true, n);
  for (const n of ['grapefruit', 'Draper', 'skyscraper', 'therapist', 'Nazim', 'Nazir', 'nazia', 'Ignazio', 'torpedo', 'jumpedover', 'pedology', 'snigger', 'Rap Enjoyer', 'rap_enjoyer', 'Wrap Eater', 'Pedro', 'Mike', 'kikeriki', 'wil', 'modrix', 'Eyebux', 'alexrowe', 'elqorix', 'frenchfrilover3891', 'wart', 'elqorixx', 'Arial', 'Weed Empress', 'Zoë', '李雷', '🔥']) assert.equal(crude(n), false, n);
});

test('names: refused at every door, and a ban hides the name, shuts the account out and closes the gap in the first 1,000', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-names-')), dbPath = join(dir, 'c.db'); let app = await createApp({ rateLimit: false, dbPath, dataDir: dir }); const port = app.port, base = `http://localhost:${port}`;
  const sql = (q: string, ...p: any[]) => { const d = new DatabaseSync(dbPath); try { return d.prepare(q).all(...p) as any[]; } finally { d.close(); } };
  const again = async () => { await app.close(); app = await createApp({ rateLimit: false, dbPath, dataDir: dir, port }); for (let i = 0; i < 5; i++) await fetch(base + '/healthz').catch(() => {}); };
  const cli = (...a: string[]) => execFileSync(process.execPath, ['src/cli.ts', ...a], { env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf8', stdio: 'pipe' });
  try {
    assert.equal((await call(base, 'POST', '/register', undefined, { username: 'jewraper2', password: 'correct-horse-battery' })).status, 400);
    assert.equal((await call(base, 'POST', '/register', undefined, { username: 'banned_me', password: 'correct-horse-battery' })).status, 400); assert.equal((await call(base, 'POST', '/register', undefined, { quick: true, name: 'Hitler' })).status, 400);
    const people = []; for (const n of ['boss', 'second', 'awful', 'fourth', 'fifth']) people.push(await reg(base, n)); const [boss, , awful, fourth] = people;
    assert.equal((await call(base, 'PUT', '/me/profile', fourth.token, { displayName: 'Nazi 4 life' })).status, 400); assert.equal((await call(base, 'PUT', '/me/profile', fourth.token, { displayName: 'Grape' })).status, 200);
    const c = (await call(base, 'POST', '/communities', boss.token, { name: 'Lobby', visibility: 'public', encrypted: false })).data, code = (await call(base, 'POST', `/communities/${c.id}/invites`, boss.token, {})).data.code;
    for (const p of [awful, fourth]) assert.equal((await call(base, 'POST', `/invites/${code}/join`, p.token, {})).status, 200); assert.equal((await call(base, 'PUT', `/communities/${c.id}/nickname`, fourth.token, { nickname: 'r4pist' })).status, 400);
    assert.equal((await call(base, 'POST', `/channels/${c.channels[0].id}/messages`, awful.token, { content: 'hello' })).status, 201);
    cli('phase', 'early-alpha'); await again();
    const order = () => sql('SELECT username, og_no FROM users WHERE og_no IS NOT NULL ORDER BY og_no').map((x) => x.username + x.og_no).join(); assert.equal(order(), 'boss1,second2,awful3,fourth4,fifth5');
    sql("UPDATE users SET is_admin = 1 WHERE username = 'boss'"); assert.throws(() => cli('ban', 'boss')); cli('ban', 'awful'); assert.equal(order(), 'boss1,second2,fourth3,fifth4');
    assert.equal((await call(base, 'GET', '/me', awful.token)).status, 401); assert.notEqual((await call(base, 'POST', '/login', undefined, { username: 'awful', password: 'correct-horse-battery' })).status, 200);
    const seen = JSON.stringify([(await call(base, 'GET', `/communities/${c.id}/members`, boss.token)).data, (await call(base, 'GET', `/channels/${c.channels[0].id}/messages`, boss.token)).data]); assert.ok(!seen.includes('awful')); assert.ok(seen.includes('hello'));
    assert.equal(sql('SELECT COUNT(*) n FROM bans WHERE user_id = ?', awful.id)[0].n, 1); assert.equal(JSON.parse(sql('SELECT v FROM kv WHERE k = ?', 'banned:' + awful.id)[0].v).username, 'awful', 'the record is kept for the operator');
    await again(); assert.equal(order(), 'boss1,second2,fourth3,fifth4', 'a restart changes nothing'); await reg(base, 'sixth'); assert.equal(order(), 'boss1,second2,fourth3,fifth4,sixth5');
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
