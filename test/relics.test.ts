import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
// @ts-ignore: browser code
import { RELICS as DRAWN, BORDERS as DRAWN_BORDERS, DECORATIONS as DRAWN_DECORATIONS, looks, swap, wearable } from '../public/assets/relics.js';
import { RELICS, BORDERS, DECORATIONS, look } from '../src/relics.ts';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'cv-relics-')), dbPath = join(dir, 'c.db'), app = await createApp({ rateLimit: false, dbPath, dataDir: dir }), base = `http://localhost:${app.port}`;
  const sql = (q: string, ...p: any[]) => { const d = new DatabaseSync(dbPath); try { return d.prepare(q).all(...p) as any[]; } finally { d.close(); } };
  const me = async (u: any) => (await call(base, 'GET', '/me', u.token)).data.user;
  const open = () => { sql("INSERT OR REPLACE INTO kv (k, v) VALUES ('phase', 'alpha')"); sql("INSERT OR REPLACE INTO kv (k, v) VALUES ('relic_until:frostfall', ?)", String(Date.now() + 3_600_000)); };
  return { base, sql, me, open, close: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('the browser can draw every relic the server can give', () => {
  for (const id of RELICS) assert.ok(DRAWN[id]?.[0] && DRAWN[id][1] && DRAWN[id][2], id);
});

test('frostfall: numbered in order, worn at once, only while it is open, never to servers without a phase', async () => {
  const t = await setup();
  try {
    const a = await reg(t.base, 'alder'), b = await reg(t.base, 'birch');
    assert.deepEqual((await t.me(a)).relics, [], 'other people\'s servers hand out nothing');
    t.open();
    const first = await t.me(a); assert.deepEqual(first.relics, [{ id: 'frostfall', no: 1 }]); assert.equal(first.relic, 'frostfall');
    assert.deepEqual((await t.me(b)).relics, [{ id: 'frostfall', no: 2 }]);
    assert.deepEqual((await t.me(a)).relics, [{ id: 'frostfall', no: 1 }], 'once');
    t.sql("UPDATE kv SET v = '1' WHERE k = 'relic_until:frostfall'");
    assert.deepEqual((await t.me(await reg(t.base, 'late_one'))).relics, []);
    assert.deepEqual((await t.me(a)).relics, [{ id: 'frostfall', no: 1 }], 'kept after it closes');
  } finally { await t.close(); }
});

test('taking it off stays off, only your own can be worn, others see it, and a number is not reused', async () => {
  const t = await setup();
  try {
    t.open(); const a = await reg(t.base, 'alder'), b = await reg(t.base, 'birch'); await t.me(a); await t.me(b);
    const seen = async () => (await call(t.base, 'GET', '/users/alder', b.token)).data;
    assert.deepEqual([(await seen()).relic, (await seen()).relics], ['frostfall', [{ id: 'frostfall', no: 1 }]]);
    assert.equal((await call(t.base, 'PUT', '/me/relic', a.token, { relic: 'founders-ember' })).status, 400);
    assert.equal((await call(t.base, 'PUT', '/me/relic', a.token, { relic: null })).status, 200);
    assert.equal((await t.me(a)).relic, null); assert.equal((await seen()).relic, null);
    assert.equal((await call(t.base, 'PUT', '/me/relic', a.token, { relic: 'frostfall' })).status, 200);
    const c = (await call(t.base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data;
    const sent = (await call(t.base, 'POST', `/channels/${c.channels[0].id}/messages`, a.token, { content: 'hello' })).data;
    assert.equal(sent.relic ?? sent.message?.relic, 'frostfall');
    assert.equal((await call(t.base, 'GET', `/communities/${c.id}/members`, a.token)).data.members[0].relic, 'frostfall');
    assert.equal((await call(t.base, 'DELETE', '/me', b.token, { password: 'correct-horse-battery' })).status, 200);
    assert.equal(t.sql('SELECT COUNT(*) AS n FROM relics')[0].n, 1);
    const d = await reg(t.base, 'cedar'); assert.deepEqual((await t.me(d)).relics, [{ id: 'frostfall', no: 3 }]);
  } finally { await t.close(); }
});

test("founder's ember: five other people in a rune you own", async () => {
  const t = await setup();
  try {
    t.open(); const owner = await reg(t.base, 'owner_o');
    const c = (await call(t.base, 'POST', '/communities', owner.token, { name: 'Den', encrypted: false })).data;
    const join5 = async (n: number) => { const u = await reg(t.base, 'friend' + n); t.sql("INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?, ?, 'member', 1)", c.id, u.id); };
    for (let i = 1; i <= 4; i++) await join5(i);
    assert.equal((await t.me(owner)).relics.length, 1);
    await join5(5);
    const u = await t.me(owner); assert.deepEqual(u.relics.map((r: any) => r.id).sort(), ['founders-ember', 'frostfall']); assert.equal(u.relic, 'frostfall', 'what you wear is not swapped for you');
  } finally { await t.close(); }
});

test('reactor: written on five different days. seraph: three other people have written in a rune you own', async () => {
  const t = await setup();
  try {
    t.open(); const a = await reg(t.base, 'alder'), ids = async () => (await t.me(a)).relics.map((r: any) => r.id), c = (await call(t.base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data, ch = c.channels[0].id, say = (u: any) => call(t.base, 'POST', `/channels/${ch}/messages`, u.token, { content: 'hello' });
    for (let i = 0; i < 6; i++) await say(a); assert.deepEqual(await ids(), ['frostfall'], 'many messages in one day are one day, and your own do not count for the rune');
    const day = (n: number) => t.sql('UPDATE messages SET created_at = created_at - ? * 86400000 WHERE rowid = (SELECT rowid FROM messages WHERE author_id = ? ORDER BY created_at DESC LIMIT 1)', n, a.id);
    for (const n of [1, 2, 3]) day(n); assert.deepEqual(await ids(), ['frostfall'], 'four days'); day(4); assert.deepEqual(await ids(), ['frostfall', 'reactor']);
    const people = []; for (const n of ['birch', 'cedar', 'elder']) { const u = await reg(t.base, n); people.push(u); t.sql("INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?, ?, 'member', 1)", c.id, u.id); }
    await say(people[0]); await say(people[0]); await say(people[1]); assert.ok(!(await ids()).includes('seraph'), 'two people'); await say(people[2]); assert.ok((await ids()).includes('seraph'));
    assert.ok(!(await t.me(people[0])).relics.some((r: any) => r.id === 'seraph'), 'only the owner');
    assert.equal((await call(t.base, 'PUT', '/me/relic', people[0].token, { relic: 'reactor' })).status, 400, 'not without earning it'); assert.equal((await call(t.base, 'PUT', '/me/relic', a.token, { relic: 'seraph+crown' })).data.relic, 'seraph+crown');
  } finally { await t.close(); }
});

test('borders and decorations: the server and the browser know the same ones, and one of each can be worn', () => {
  assert.deepEqual(Object.keys(DRAWN_BORDERS), [...BORDERS]); assert.deepEqual(Object.keys(DRAWN_DECORATIONS), [...DECORATIONS]);
  const every = [...RELICS, ...BORDERS, ...DECORATIONS]; assert.equal(new Set(every).size, every.length, 'no name is used twice');
  assert.equal(look('gold', []), 'gold'); assert.equal(look('crown+gold', []), 'gold+crown', 'always the same order'); assert.equal(look('frostfall+crown', ['frostfall']), 'frostfall+crown');
  for (const bad of ['gold+neon', 'crown+stars', 'gold+gold', 'frostfall', 'frostfall+crown', 'gold+', '', 'constructor', '<svg>', 'gold+crown+stars', 7, {}, ['gold'], undefined]) assert.equal(look(bad, []), null, String(bad));
  assert.equal(swap(null, 'gold'), 'gold'); assert.equal(swap('gold', 'crown'), 'gold+crown'); assert.equal(swap('gold+crown', 'neon'), 'neon+crown'); assert.equal(swap('neon+crown', 'crown'), 'neon'); assert.equal(swap('neon', 'neon'), null);
  assert.equal(wearable('from-a-newer-version'), null); assert.equal(wearable('from-a-newer-version+crown'), 'crown'); assert.equal(wearable('constructor'), null); assert.deepEqual(looks(null), { round: null, on: null });
});

test('anybody can wear a border and a decoration, others see them, and an earned relic still has to be earned', async () => {
  const t = await setup();
  try {
    const a = await reg(t.base, 'alder'), b = await reg(t.base, 'birch'), put = (relic: unknown) => call(t.base, 'PUT', '/me/relic', a.token, { relic });
    const r = await put('crown+sunset'); assert.equal(r.status, 200); assert.equal(r.data.relic, 'sunset+crown');
    assert.equal((await t.me(a)).relic, 'sunset+crown'); assert.equal((await call(t.base, 'GET', '/users/alder', b.token)).data.relic, 'sunset+crown');
    for (const bad of ['frostfall', 'frostfall+crown', 'gold+neon', 'nothing', '']) assert.equal((await put(bad)).status, 400, bad);
    assert.equal((await t.me(a)).relic, 'sunset+crown', 'a refusal changes nothing'); assert.equal((await put(null)).status, 200); assert.equal((await t.me(a)).relic, null);
    t.open(); await put('gold'); const u = await t.me(a); assert.deepEqual([u.relic, u.relics], ['gold', [{ id: 'frostfall', no: 1 }]], 'a relic that arrives does not swap what you wear');
    assert.equal((await put('frostfall+stars')).status, 200);
  } finally { await t.close(); }
});
