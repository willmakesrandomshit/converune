import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
// @ts-ignore: browser code
import { RELICS as DRAWN, BORDERS as DRAWN_BORDERS, DECORATIONS as DRAWN_DECORATIONS, EXTRAS as DRAWN_EXTRAS, SOLD, nameOf, looks, swap, wearable } from '../public/assets/relics.js';
import { RELICS, BORDERS, DECORATIONS, EXTRAS, look } from '../src/relics.ts';
import { PRICES, THEMES } from '../src/coins.ts';
import { readFileSync } from 'node:fs';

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

test('coins: each reason pays once, only what you can afford, never twice, and they go with the account', async () => {
  const t = await setup();
  try {
    const a = await reg(t.base, 'alder'), bank = async (u: any = a) => (await call(t.base, 'GET', '/me/coins', u.token)).data, get = (u: any, item: any) => call(t.base, 'POST', '/me/coins', u.token, { item });
    const c = (await call(t.base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data, say = (u: any) => call(t.base, 'POST', `/channels/${c.channels[0].id}/messages`, u.token, { content: 'hello' });
    await say(a); assert.deepEqual([(await bank()).open, (await bank()).balance], [false, 0], "other people's servers have no coins"); assert.equal((await get(a, 'reactor')).status, 403);
    t.open(); for (let i = 0; i < 5; i++) await say(a); assert.equal((await bank()).balance, 10, 'many messages in one day are one day'); assert.equal((await bank()).balance, 10, 'looking again pays nothing');
    assert.deepEqual((await bank()).ways.map((w: any) => [w.id, w.done]), [['day', true], ['picture', false], ['banner', false], ['react', false], ['places', false], ['rune', false]]);
    const no = await get(a, 'reactor'); assert.equal(no.status, 400); assert.match(no.data.error, /40 more coins/); assert.ok(!(await t.me(a)).relics.some((r: any) => r.id === 'reactor'));
    for (const n of [1, 2, 3, 4]) t.sql('UPDATE messages SET created_at = created_at - ? * 86400000 WHERE rowid = (SELECT rowid FROM messages WHERE author_id = ? ORDER BY created_at DESC LIMIT 1)', n, a.id);
    assert.equal((await bank()).balance, 50); for (const bad of ['frostfall', 'gold', 'constructor', '', 7, null, undefined]) assert.equal((await get(a, bad)).status, 400, String(bad));
    const two = await Promise.all([get(a, 'reactor'), get(a, 'reactor')]); assert.deepEqual(two.map((r) => r.status).sort(), [200, 409]); assert.equal((await bank()).balance, 0); assert.deepEqual((await t.me(a)).relics.map((r: any) => r.id), ['frostfall', 'reactor']);
    assert.equal((await call(t.base, 'PUT', '/me/relic', a.token, { relic: 'reactor+crown' })).data.relic, 'reactor+crown'); assert.equal((await call(t.base, 'PUT', '/me/relic', a.token, { relic: 'seraph' })).status, 400, 'not without getting it');
    const people = []; for (const n of ['birch', 'cedar', 'elder']) { const u = await reg(t.base, n); people.push(u); t.sql("INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?, ?, 'member', 1)", c.id, u.id); }
    await say(people[0]); await say(people[0]); await say(people[1]); assert.equal((await bank()).balance, 0, 'two people'); await say(people[2]); assert.equal((await bank()).balance, 50); assert.equal((await bank(people[0])).balance, 10, 'only the owner');
    const mine = (await call(t.base, 'GET', '/me/export', a.token)).data; assert.ok(JSON.stringify(mine).includes('got:reactor'), 'in your copy of your data');
    assert.equal((await call(t.base, 'DELETE', '/me', people[0].token, { password: 'correct-horse-battery' })).status, 200); assert.equal(t.sql('SELECT COUNT(*) AS n FROM coins WHERE user_id = ?', people[0].id)[0].n, 0);
  } finally { await t.close(); }
});

test('everything for sale can be drawn and worn, and the price in the words is the price that is charged', () => {
  assert.deepEqual(Object.keys(DRAWN_EXTRAS).sort(), [...EXTRAS].sort()); assert.deepEqual([...SOLD, ...EXTRAS, ...THEMES].sort(), Object.keys(PRICES).sort());
  const css = readFileSync('public/assets/app.css', 'utf8'), shop = readFileSync('public/assets/looks.js', 'utf8'); for (const id of THEMES) { assert.ok(css.includes(`[data-card=${id}]`) && shop.includes(`'${id}'`), id + ' is drawn and on sale'); assert.equal(look(id, [id]) && wearable(id), null, id + ' is not a border'); }
  for (const id of SOLD) assert.match(DRAWN[id][2], new RegExp(`^Costs ${(PRICES as any)[id]} coins`)); for (const id of Object.keys(PRICES).filter((id) => !THEMES.includes(id))) { assert.ok(nameOf(id), id); assert.equal(look(id, []), null, id + ' is not free'); assert.equal(look(id, [id]), id); assert.equal(wearable(id), id); }
  assert.equal(look('halo+dragon', ['halo', 'dragon']), 'dragon+halo'); assert.equal(look('halo+crown', ['halo']), null, 'one decoration'); assert.equal(look('halo+ghost', ['halo', 'ghost']), null); assert.equal(look('gold+halo', ['halo']), 'gold+halo'); assert.equal(swap('gold+crown', 'halo'), 'gold+halo'); assert.equal(swap('gold+halo', 'halo'), 'gold');
});

test('coins for looking around: a banner, reacting to three people, and writing in three runes', async () => {
  const t = await setup();
  try {
    t.open(); const a = await reg(t.base, 'alder'), done = async () => (await call(t.base, 'GET', '/me/coins', a.token)).data.ways.filter((w: any) => w.done).map((w: any) => w.id), post = async (u: any, ch: string) => { const r = (await call(t.base, 'POST', `/channels/${ch}/messages`, u.token, { content: 'hello' })).data; return r.id ?? r.message.id; };
    const runes = []; for (const n of ['One', 'Two', 'Three']) runes.push((await call(t.base, 'POST', '/communities', a.token, { name: n, encrypted: false })).data); assert.deepEqual(await done(), []);
    const own = await post(a, runes[0].channels[0].id); await post(a, runes[1].channels[0].id); assert.deepEqual(await done(), ['day']); await post(a, runes[2].channels[0].id); assert.deepEqual(await done(), ['day', 'places']);
    const react = (id: string) => call(t.base, 'PUT', `/messages/${id}/reactions/${encodeURIComponent('👍')}`, a.token); let r = await react(own); assert.ok(r.status < 300, JSON.stringify(r)); const ids: string[] = [];
    for (const n of ['birch', 'cedar', 'elder']) { const u = await reg(t.base, n); t.sql("INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?, ?, 'member', 1)", runes[0].id, u.id); ids.push(await post(u, runes[0].channels[0].id)); }
    await react(ids[0]!); await react(ids[1]!); assert.ok(!(await done()).includes('react'), 'two people, and your own does not count'); await react(ids[2]!); assert.ok((await done()).includes('react'));
    t.sql("INSERT INTO user_images (user_id, kind, mime, data, updated_at) VALUES (?, 'banner', 'image/png', x'00', 1)", a.id); assert.ok((await done()).includes('banner')); assert.equal((await call(t.base, 'GET', '/me/coins', a.token)).data.balance, 10 + 20 + 10 + 10 + 50, 'and three people have written in a rune they own');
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

test('midnight: for a message written around the New Year, and no other', async () => {
  const t = await setup();
  try {
    t.open(); const a = await reg(t.base, 'alder'), b = await reg(t.base, 'birch');
    const c = (await call(t.base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data;
    await call(t.base, 'POST', `/channels/${c.channels[0].id}/messages`, a.token, { content: 'happy new year' });
    const at = (when: number) => t.sql('UPDATE messages SET created_at = ?', when), got = async (u: any) => (await t.me(u)).relics.map((r: any) => r.id);
    at(Date.UTC(2026, 11, 29)); assert.ok(!(await got(a)).includes('midnight'), 'too early');
    at(Date.UTC(2027, 0, 3)); assert.ok(!(await got(a)).includes('midnight'), 'too late');
    at(Date.UTC(2027, 0, 1)); assert.ok((await got(a)).includes('midnight'));
    assert.ok(!(await got(b)).includes('midnight'), 'reading is not writing');
  } finally { await t.close(); }
});

test('profile themes: paid for with coins, worn only by whoever paid, shown on their card, gone with the account', async () => {
  const t = await setup();
  try {
    t.open(); const a = await reg(t.base, 'alder'), z = await reg(t.base, 'birch');
    const wear = (u: any, theme: any) => call(t.base, 'PUT', '/me/card-theme', u.token, { theme });
    assert.equal((await wear(a, 'card-snow')).status, 400, 'not paid for');
    t.sql("INSERT INTO coins (user_id, why, amount, at) VALUES (?, 'test', 50, 0)", a.id);
    const got = await call(t.base, 'POST', '/me/coins', a.token, { item: 'card-snow' }); assert.equal(got.status, 200, JSON.stringify(got.data));
    assert.deepEqual([got.data.themes, got.data.balance], [['card-snow'], 10]); assert.ok(!got.data.relics.some((r: any) => r.id === 'card-snow'), 'not a border');
    assert.equal((await call(t.base, 'POST', '/me/coins', a.token, { item: 'card-snow' })).status, 409);
    assert.equal((await wear(a, 'card-snow')).status, 200); assert.equal((await wear(z, 'card-snow')).status, 400);
    assert.equal((await call(t.base, 'GET', '/users/alder', z.token)).data.cardTheme, 'card-snow');
    assert.equal((await wear(a, null)).status, 200); assert.equal((await call(t.base, 'GET', '/users/alder', z.token)).data.cardTheme, null);
  } finally { await t.close(); }
});
