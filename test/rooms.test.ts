// Hidden channels in encrypted runes have keys of their own: who holds them follows who may see the channel, with real encryption on every side.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
import { e2eeClient } from './e2ee-helpers.ts';

async function rune(names: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'cv-rooms-')), app = await createApp({ dbPath: join(dir, 'c.db'), dataDir: dir, rateLimit: false }), base = `http://localhost:${app.port}`, people: any = {};
  for (const n of names) { const u = await reg(base, n); people[n] = { ...u, ...await e2eeClient(base, u) }; }
  const boss = people[names[0]!], ok = async (who: any, method: string, path: string, body?: unknown) => { const r = await call(base, method, path, who.token, body); assert.ok(r.status < 300, `${method} ${path}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  const c = await ok(boss, 'POST', '/communities', { name: 'Den' }); await boss.c.createCommunityGroup(c.id);
  const code = (await ok(boss, 'POST', `/communities/${c.id}/invites`, {})).code; for (const n of names.slice(1)) { await ok(people[n], 'POST', `/invites/${code}/join`); await boss.c.maintainCommunity(c.id); await people[n].c.syncWelcomes(); await people[n].c.syncCommunity(c.id); }
  const role = (await ok(boss, 'POST', `/communities/${c.id}/roles`, { name: 'Crew', perms: [] })).id, give = (n: string, on: boolean) => ok(boss, 'PUT', `/communities/${c.id}/members/${people[n].id}/roles`, { roles: on ? [role] : [] });
  const crew = (await ok(boss, 'POST', `/communities/${c.id}/channels`, { name: 'crew' })).id, hide = () => ok(boss, 'PUT', `/channels/${crew}/overrides`, { overrides: [{ roleId: 'everyone', view: -1, send: 0 }, { roleId: role, view: 1, send: 1 }] });
  const say = (n: string, text: string, ch = crew) => people[n].c.sendCommunity(c.id, ch, { t: 'm', text }), read = async (n: string, ch = crew) => { await people[n].c.syncWelcomes(); await people[n].c.syncCommunity(c.id); return (await people[n].c.view(c.id, (await ok(people[n], 'GET', `/channels/${ch}/messages`)).messages, { community: true })).map((m: any) => m.content as string); };
  /** What a member gets out of ciphertext they were never meant to have, with every key on their device. */
  const steal = async (n: string, id: string) => { const d = new DatabaseSync(join(dir, 'c.db'), { readOnly: true }), m = d.prepare('SELECT * FROM messages WHERE id = ?').get(id) as any; d.close(); const x = people[n].c, out: string[] = []; for (const g of [c.id, crew]) if (await x.hasGroup(g)) out.push((await x.decrypt(g, { id: 'stolen-' + Math.random(), ciphertext: Buffer.from(m.ciphertext).toString('base64'), authorId: m.author_id, epoch: 1 })).t); return out; };
  return { base, people, boss, ok, c, open: c.channels[0].id as string, crew, role, hide, give, say, read, steal, db: join(dir, 'c.db'), close: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('a hidden channel has its own keys; somebody outside cannot read it even with the ciphertext', async () => {
  const t = await rune(['ann', 'bob', 'cat']); try {
    await t.say('ann', 'before it was hidden'); assert.deepEqual(await t.read('cat'), ['before it was hidden']);
    await t.hide(); await t.give('bob', true); const m = await t.say('ann', 'crew only'); await t.people.ann.c.maintainCommunity(t.c.id);
    const second = await t.say('ann', 'and bob'); assert.deepEqual((await t.read('bob')).slice(-1), ['and bob']); await t.say('bob', 'here'); assert.deepEqual((await t.read('ann')).slice(-3), ['crew only', 'and bob', 'here']);
    assert.ok(!(await t.steal('cat', m.id)).includes('m')); assert.ok(!(await t.steal('cat', second.id)).includes('m')); assert.ok(!(await t.people.cat.c.hasGroup(t.crew)));
    for (const path of ['', '/log?epoch=0', '/info']) assert.equal((await call(t.base, 'GET', `/rooms/${t.crew}${path}`, t.people.cat.token)).status, 404); assert.equal((await call(t.base, 'POST', `/rooms/${t.crew}/join`, t.people.cat.token, {})).status, 404);
    assert.ok(!JSON.stringify(await t.ok(t.people.cat, 'GET', `/communities/${t.c.id}/mls?todo`)).includes(t.crew), 'not even that it exists'); assert.ok(!(await t.ok(t.people.cat, 'GET', `/communities/${t.c.id}/mls/log?epoch=2`)).messages.some((x: any) => x.id === m.id));
    await t.say('cat', 'the open channel still works', t.open); assert.deepEqual(await t.read('bob', t.open), ['the open channel still works']);
  } finally { await t.close(); }
});

test('losing the role ends reading at the next message, and coming back works, by role, by person, by leaving and by kick', async () => {
  const t = await rune(['ann', 'bob', 'cat', 'dan']); try {
    await t.hide(); await t.give('bob', true); await t.give('cat', true); await t.say('ann', 'one'); await t.people.ann.c.maintainCommunity(t.c.id); await t.say('ann', 'two'); assert.deepEqual((await t.read('bob')).slice(-1), ['two']); assert.deepEqual((await t.read('cat')).slice(-1), ['two']);
    const epoch = async () => (await t.ok(t.boss, 'GET', `/rooms/${t.crew}`)).epoch as number, e0 = await epoch();
    await t.give('bob', false); assert.deepEqual((await t.ok(t.boss, 'GET', `/rooms/${t.crew}`)).removed, [t.people.bob.id]);
    const old = await t.people.cat.c._load(t.crew); assert.equal((await call(t.base, 'POST', `/channels/${t.crew}/messages`, t.people.cat.token, { ciphertext: 'AAAA', epoch: Number(old.groupContext.epoch), nonce: 'n1', room: t.crew })).status, 409, 'nothing is taken while an outsider holds keys');
    const three = await t.say('cat', 'three'); assert.equal(await epoch(), e0 + 1, 'the sender renewed the keys first'); assert.ok(!(await t.steal('bob', three.id)).includes('m')); assert.deepEqual((await t.read('ann')).slice(-1), ['three']);
    await t.give('bob', true); await t.say('ann', 'four'); const b = await t.read('bob'); await t.say('ann', 'five'); assert.deepEqual((await t.read('bob')).slice(-1), ['five']); assert.ok(!b.includes('three') && !(await t.read('bob')).includes('three'), 'not what was said meanwhile');
    await t.ok(t.boss, 'PUT', `/channels/${t.crew}/overrides`, { overrides: [{ roleId: 'everyone', view: -1, send: 0 }, { roleId: t.role, view: 1, send: 1 }, { roleId: 'user:' + t.people.cat.id, view: -1, send: 0 }] }); const six = await t.say('bob', 'six'); assert.ok(!(await t.steal('cat', six.id)).includes('m'));
    await t.ok(t.people.bob, 'POST', `/communities/${t.c.id}/leave`).catch(() => t.ok(t.boss, 'DELETE', `/communities/${t.c.id}/members/${t.people.bob.id}`)); const seven = await t.say('ann', 'seven'); assert.ok(!(await t.steal('bob', seven.id)).includes('m')); assert.deepEqual((await t.read('ann')).slice(-2), ['six', 'seven']);
  } finally { await t.close(); }
});

test('threads use the keys of their channel; a channel opened again keeps its own; nothing falls back to the shared keys', async () => {
  const t = await rune(['ann', 'bob', 'cat']); try {
    await t.hide(); await t.give('bob', true); const m = await t.say('ann', 'topic'); await t.people.ann.c.maintainCommunity(t.c.id); const th = (await t.ok(t.boss, 'POST', `/messages/${m.id}/thread`, { name: 'inside' })).id; await t.say('bob', 'in the thread', th); assert.deepEqual(await t.read('ann', th), ['in the thread']);
    const d = new DatabaseSync(t.db, { readOnly: true }); assert.equal((d.prepare('SELECT room FROM messages WHERE channel_id = ?').get(th) as any).room, t.crew); d.close();
    const st = Number((await t.people.ann.c._load(t.c.id)).groupContext.epoch); assert.equal((await call(t.base, 'POST', `/channels/${t.crew}/messages`, t.people.ann.token, { ciphertext: 'AAAA', epoch: st, nonce: 'n2' })).status, 409, 'an old app cannot post with the shared keys');
    const real = t.people.ann.c.api; t.people.ann.c.api = async (method: string, path: string, body: unknown) => { const r = await real(method, path, body); return path.startsWith(`/communities/${t.c.id}/mls`) && r.rooms ? { ...r, rooms: [] } : r; }; await assert.rejects(t.say('ann', 'leak'), /Nothing was sent/); t.people.ann.c.api = real;
    await t.ok(t.boss, 'PUT', `/channels/${t.crew}/overrides`, { overrides: [] }); await t.say('ann', 'open now'); await t.people.ann.c.maintainCommunity(t.c.id); await t.say('ann', 'welcome cat'); assert.deepEqual((await t.read('cat')).slice(-1), ['welcome cat']); await t.say('cat', 'thanks'); assert.deepEqual((await t.read('bob')).slice(-1), ['thanks']);
  } finally { await t.close(); }
});

test('a new device lets itself in, a lost one is taken out, and a room whose holders are all gone starts again', async () => {
  const t = await rune(['ann', 'bob', 'cat']); try {
    await t.hide(); await t.give('bob', true); await t.say('ann', 'one'); await t.people.ann.c.maintainCommunity(t.c.id); await t.read('bob');
    const second = await e2eeClient(t.base, t.people.bob); assert.equal(await second.c.joinSelf(t.c.id), true); await second.c.syncCommunity(t.c.id); assert.equal(await second.c.hasGroup(t.crew), true); const two = await t.say('ann', 'two'); await second.c.syncCommunity(t.c.id); assert.equal((await second.store.get('pt:' + two.id)).text, 'two');
    await second.c.changeDevice(t.c.id, true, 'remove', t.people.bob.c.deviceId); const three = await t.say('ann', 'three'); assert.ok(!(await t.steal('bob', three.id)).includes('m'), 'the lost device'); await second.c.syncCommunity(t.c.id); const four = await t.say('ann', 'four'); await second.c.syncCommunity(t.c.id); assert.equal((await second.store.get('pt:' + four.id)).text, 'four', 'the one that is left is back');
    // only ann and bob hold keys; the channel now belongs to cat (and the owner, on a new device that never had them)
    const fresh = await e2eeClient(t.base, t.people.ann); await fresh.c.joinSelf(t.c.id); await t.give('bob', false); const s = new DatabaseSync(t.db); s.prepare('UPDATE room_people SET renew = 1 WHERE room_id = ?').run(t.crew); s.close(); await t.give('cat', true);
    await t.people.cat.c.syncCommunity(t.c.id); const five = await t.say('cat', 'five'); assert.ok(!(await t.steal('bob', five.id)).includes('m')); await t.people.cat.c.maintainCommunity(t.c.id); const six = await t.say('cat', 'six'); await t.read('ann'); await t.say('ann', 'seven'); assert.deepEqual((await t.read('cat')).slice(-3), ['five', 'six', 'seven']); void six;
  } finally { await t.close(); }
});

test('two people make and change the keys at the same time, and nothing is lost', async () => {
  const t = await rune(['ann', 'bob', 'cat', 'dan']); try {
    await t.hide(); for (const n of ['bob', 'cat', 'dan']) await t.give(n, true); await Promise.all(['ann', 'bob', 'cat', 'dan'].map((n) => t.people[n].c.maintainCommunity(t.c.id))); await Promise.all(['ann', 'bob', 'cat', 'dan'].map((n) => t.people[n].c.maintainCommunity(t.c.id)));
    await Promise.all(['ann', 'bob', 'cat', 'dan'].flatMap((n) => [1, 2, 3].map((i) => t.say(n, `${n} ${i}`)))); for (const n of ['ann', 'bob', 'cat', 'dan']) assert.equal((await t.read(n)).filter((x: string) => /^(ann|bob|cat|dan) \d$/.test(x)).length, 12, n);
    await t.give('dan', false); await Promise.all(['ann', 'bob', 'cat'].map((n) => t.say(n, 'later ' + n))); for (const n of ['ann', 'bob', 'cat']) assert.equal((await t.read(n)).filter((x: string) => x.startsWith('later')).length, 3, n);
  } finally { await t.close(); }
});

test('a rune with many devices: a change of keys larger than 64 kB is accepted', async () => {
  const t = await rune(['ann', 'bob']); try {
    const big = 'A'.repeat(200_000); const r = await call(t.base, 'PUT', `/e2ee/${t.c.id}/info`, t.people.ann.token, { epoch: (await t.ok(t.boss, 'GET', `/communities/${t.c.id}/mls`)).epoch, info: big }); assert.equal(r.status, 200, JSON.stringify(r.data));
  } finally { await t.close(); }
});
