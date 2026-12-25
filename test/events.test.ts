import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
const world = async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-events-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`, people: any = {}; for (const n of ['own', 'ann', 'ben', 'cat', 'dan']) people[n] = await reg(base, n + '_e');
  const go = (u: string, m: string, p: string, b?: any) => call(base, m, p, people[u].token, b), ok = async (u: string, m: string, p: string, b?: any) => { const r = await go(u, m, p, b); assert.ok(r.status < 300, `${m} ${p} ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  const c = await ok('own', 'POST', '/communities', { name: 'Den', encrypted: false }), code = (await ok('own', 'POST', `/communities/${c.id}/invites`, {})).code; for (const n of ['ann', 'ben', 'cat', 'dan']) await ok(n, 'POST', `/invites/${code}/join`);
  const plan = async (b: any = {}) => (await ok('own', 'POST', `/communities/${c.id}/events`, { title: 'Walk', startsAt: Date.now() + 86_400_000 * 2, ...b })).id, say = (u: string, id: string, b: any) => go(u, 'PUT', `/events/${id}/rsvp`, b), see = async (u: string, id: string) => (await ok(u, 'GET', `/communities/${c.id}/events`)).events.find((x: any) => x.id === id);
  return { app, base, dbPath, people, go, ok, c, plan, say, see };
};
test('events: places run out, people wait in order, and a free place goes to the next', async () => {
  const t = await world(); try {
    const id = await t.plan({ places: 2 }); for (const bad of [0.5, -1, 'x', 20_000]) assert.equal((await t.go('own', 'PATCH', `/events/${id}`, { places: bad })).status, 400);
    for (const u of ['ann', 'ben']) assert.equal((await t.say(u, id, { state: 'going' })).data.mine, 'going'); assert.deepEqual([(await t.say('cat', id, { state: 'going' })).data.ahead, (await t.say('dan', id, { state: 'going' })).data.ahead], [0, 1]); assert.equal((await t.say('cat', id, { state: 'going' })).data.mine, 'waiting', 'asking again keeps the place in the queue');
    const e = await t.see('own', id); assert.deepEqual([e.count, e.waiting, e.places], [2, 2, 2]); await t.say('ann', id, { state: 'maybe' }); assert.equal((await t.see('cat', id)).mine, 'going'); assert.equal((await t.see('dan', id)).ahead, 0); assert.equal((await t.say('ann', id, { state: 'going' })).data.ahead, 1, 'whoever gave up their place queues again');
    await t.ok('ben', 'POST', `/communities/${t.c.id}/leave`); assert.equal((await t.see('dan', id)).mine, 'going', 'somebody left the rune'); await t.ok('own', 'PATCH', `/events/${id}`, { places: null }); assert.deepEqual([(await t.see('own', id)).count, (await t.see('own', id)).waiting], [3, 0]);
    await t.ok('own', 'PATCH', `/events/${id}`, { places: 1 }); assert.equal((await t.see('own', id)).count, 3, 'nobody is thrown out by a smaller number'); await t.ok('own', 'POST', `/events/${id}/cancel`, {}); assert.equal((await t.say('own', id, { state: 'going' })).status, 400);
    const race = await t.plan({ places: 1 }); await Promise.all(['ann', 'cat', 'dan', 'own'].map((u) => t.say(u, race, { state: 'going' }))); assert.deepEqual([(await t.see('own', race)).count, (await t.see('own', race)).waiting], [1, 3]);
  } finally { await t.app.close(); }
});
test('events: names are seen by whom people were told, and hosts run their event only', async () => {
  const t = await world(); try {
    const id = await t.plan({ names: 'hosts', hosts: [t.people.ann.id] }), old = await t.plan(), open = await t.plan({ names: 'all' }); for (const x of [id, old, open]) await t.say('cat', x, { state: 'going' }); const names = async (u: string, x: string) => { const r = await t.go(u, 'GET', `/events/${x}/people`); return r.status === 200 ? r.data.people.map((p: any) => p.username) : r.status; };
    assert.deepEqual([await names('own', id), await names('ann', id), await names('ben', id)], [['cat_e'], ['cat_e'], 403]); assert.deepEqual([await names('own', old), await names('ben', open)], [403, ['cat_e']]); for (const [x, to] of [[old, 'all'], [old, 'hosts'], [id, 'all']]) assert.equal((await t.go('own', 'PATCH', `/events/${x}`, { names: to })).status, 409, 'never wider than when they answered'); await t.ok('own', 'PATCH', `/events/${open}`, { names: 'count' }); assert.equal(await names('ben', open), 403);
    await t.ok('ann', 'PATCH', `/events/${id}`, { title: 'Long walk' }); assert.equal((await t.go('ann', 'PATCH', `/events/${id}`, { hosts: [t.people.ann.id, t.people.ben.id] })).status, 403); assert.equal((await t.go('ann', 'DELETE', `/events/${id}`)).status, 403); assert.equal((await t.go('ann', 'PATCH', `/events/${old}`, { title: 'x' })).status, 403); assert.equal((await t.go('ben', 'PATCH', `/events/${id}`, { title: 'x' })).status, 403);
    await t.ok('own', 'DELETE', `/communities/${t.c.id}/members/${t.people.ann.id}`); const code = (await t.ok('own', 'POST', `/communities/${t.c.id}/invites`, {})).code; await t.ok('ann', 'POST', `/invites/${code}/join`); assert.equal((await t.go('ann', 'PATCH', `/events/${id}`, { title: 'back' })).status, 403, 'coming back does not bring it back'); assert.equal((await t.go('own', 'POST', `/communities/${t.c.id}/events`, { title: 'x', startsAt: Date.now() + 1e6, hosts: [crypto.randomUUID()] })).status, 400);
  } finally { await t.app.close(); }
});
test('events: each person is told once, as early as they asked, and again when it moves', async () => {
  const t = await world(); try {
    const id = await t.plan({ startsAt: Date.now() + 50 * 60_000 }); const told = () => { t.app.deliverScheduled(); const db = new DatabaseSync(t.dbPath, { readOnly: true }), l = db.prepare('SELECT u.username FROM event_rsvps v JOIN users u ON u.id = v.user_id WHERE v.told = 1 ORDER BY 1').all().map((x: any) => x.username); db.close(); return l; };
    await t.say('ann', id, { state: 'going', remind: 60 }); await t.say('ben', id, { state: 'going' }); await t.say('cat', id, { state: 'no', remind: 60 }); await t.say('dan', id, { state: 'maybe', remind: 0 }); assert.equal((await t.say('ann', id, { remind: 7 })).status, 400);
    assert.deepEqual(told(), ['ann_e']); assert.equal((await t.say('ben', id, { remind: 1440 })).data.mine, 'going'); assert.deepEqual(told(), ['ann_e', 'ben_e']); await t.ok('own', 'PATCH', `/events/${id}`, { title: 'Same time' }); assert.deepEqual(told(), ['ann_e', 'ben_e']); await t.ok('own', 'PATCH', `/events/${id}`, { startsAt: Date.now() + 5 * 3600_000 }); assert.deepEqual(told(), ['ben_e'], 'an hour before is not yet');
    assert.deepEqual((await t.ok('ann', 'GET', '/me/reminders')).events, []); await t.ok('own', 'PATCH', `/events/${id}`, { startsAt: Date.now() + 55 * 60_000 }); assert.equal((await t.ok('ann', 'GET', '/me/reminders')).events.length, 1); assert.equal((await t.ok('ben', 'GET', '/me/reminders')).events.length, 0, 'due long ago: opening the app does not repeat it');
  } finally { await t.app.close(); }
});
