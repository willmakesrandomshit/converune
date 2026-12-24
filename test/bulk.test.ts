// Many people or channels at once: the same rules as one at a time, a preview that changes nothing, and an undo that respects what happened since.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

async function world() { const app = await createApp({ rateLimit: false }); try { return await build(app); } catch (e) { await app.close(); throw e; } }
async function build(app: Awaited<ReturnType<typeof createApp>>) {
  const base = `http://localhost:${app.port}`, u: any = {}; for (const n of ['own', 'adm', 'mara', 'p_one', 'p_two', 'p_three', 'out']) u[n] = await reg(base, n);
  const as = (n: string) => (method: string, path: string, body?: unknown) => call(base, method, path, u[n].token, body), ok = async (n: string, method: string, path: string, body?: unknown) => { const r = await as(n)(method, path, body); assert.ok(r.status < 300, `${n} ${method} ${path}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  const c = await ok('own', 'POST', '/communities', { name: 'Hall', encrypted: false }), cid = c.id, code = (await ok('own', 'POST', `/communities/${cid}/invites`, {})).code; for (const n of ['adm', 'mara', 'p_one', 'p_two', 'p_three']) await ok(n, 'POST', `/invites/${code}/join`); await ok('own', 'POST', `/communities/${cid}/members/${u.adm.id}/role`, { role: 'admin' });
  const role = async (name: string, perms: string[] = []) => (await ok('own', 'POST', `/communities/${cid}/roles`, { name, perms })).id as string, mods = await role('Mods', ['timeout', 'kick']), crew = await role('Crew'); await ok('own', 'PUT', `/communities/${cid}/members/${u.mara.id}/roles`, { roles: [mods] });
  const roles = async () => Object.fromEntries((await ok('own', 'GET', `/communities/${cid}/members`)).members.map((m: any) => [m.username, m.roleIds])), chan = async (name: string) => (await ok('own', 'POST', `/communities/${cid}/channels`, { name })).id as string;
  return { app, base, u, as, ok, cid, crew, mods, roles, chan, first: c.channels[0].id as string, bulk: `/communities/${cid}/bulk`, ids: (...n: string[]) => n.map((x) => u[x].id) };
}

test('a role for many: the preview changes nothing, says what it opens and who is skipped; undo leaves later changes alone', async () => {
  const t = await world(); try {
    const secret = await t.chan('secret'); await t.ok('own', 'PUT', `/channels/${secret}/overrides`, { overrides: [{ roleId: 'everyone', view: -1 }, { roleId: t.crew, view: 1 }] }); await t.ok('own', 'PUT', `/communities/${t.cid}/members/${t.u.p_three.id}/roles`, { roles: [t.crew] });
    const body = { do: 'role.add', role: t.crew, ids: t.ids('p_one', 'p_two', 'p_three', 'own', 'out') }, p = await t.ok('adm', 'POST', t.bulk + '/preview', body);
    assert.equal(p.count, 2); assert.deepEqual(p.names, ['p_one', 'p_two']); assert.deepEqual(p.effect, [{ channel: 'secret', gain: 2 }]); assert.deepEqual(p.skipped.map((x: any) => x.why).sort(), ['already so', 'cannot act on equal or higher role', 'not found']); assert.deepEqual((await t.roles()).p_one, []);
    const r = await t.ok('adm', 'POST', t.bulk, body); assert.equal(r.done, 2); assert.equal((await t.as('p_one')('GET', `/channels/${secret}/messages`)).status, 200);
    await t.ok('own', 'PUT', `/communities/${t.cid}/members/${t.u.p_two.id}/roles`, { roles: [] }); const un = await t.ok('adm', 'POST', `${t.bulk}/${r.id}/undo`); assert.equal(un.done, 1); assert.deepEqual(un.left, [{ name: 'p_two', why: 'changed since' }]);
    const now = await t.roles(); assert.deepEqual([now.p_one, now.p_two, now.p_three], [[], [], [t.crew]], 'who had it before keeps it'); assert.equal((await t.as('adm')('POST', `${t.bulk}/${r.id}/undo`)).status, 409);
  } finally { await t.app.close(); }
});

test('nobody can do more here than one at a time', async () => {
  const t = await world(); try {
    for (const n of ['p_one', 'mara']) assert.equal((await t.as(n)('POST', t.bulk, { do: 'role.add', role: t.mods, ids: t.ids('p_one') })).status, 403, n); for (const path of ['', '/people']) { assert.equal((await t.as('p_one')('GET', t.bulk + path)).status, 403); assert.equal((await t.as('out')('GET', t.bulk + path)).status, 404); }
    assert.equal((await t.as('mara')('POST', t.bulk, { do: 'slowmode', seconds: 5, ids: [t.first] })).status, 403); const r = await t.ok('mara', 'POST', t.bulk, { do: 'timeout', minutes: 60, ids: t.ids('own', 'adm', 'mara', 'p_one', 'p_two') }); assert.equal(r.done, 2); assert.equal(r.skipped.length, 3); assert.equal((await t.as('p_one')('POST', `/channels/${t.first}/messages`, { content: 'hi', nonce: '1' })).status, 403);
    const role = await t.ok('adm', 'POST', t.bulk, { do: 'role.add', role: t.crew, ids: t.ids('p_one') }); assert.ok(!(await t.ok('mara', 'GET', t.bulk)).changes.some((x: any) => x.id === role.id), 'not told about changes they could not make'); assert.equal((await t.as('mara')('POST', `${t.bulk}/${role.id}/undo`)).status, 403);
    await t.ok('adm', 'POST', `${t.bulk}/${role.id}/undo`); assert.deepEqual((await t.ok('mara', 'POST', `${t.bulk}/${r.id}/undo`)).left, []); assert.equal((await t.as('p_one')('POST', `/channels/${t.first}/messages`, { content: 'hi', nonce: '2' })).status, 201);
    for (const bad of [{ do: 'constructor', ids: ['x'] }, { do: 'timeout', minutes: 5, ids: [] }, { do: 'timeout', minutes: -1, ids: t.ids('p_one') }, { do: 'role.add', role: 'nope', ids: t.ids('p_one') }, { do: 'timeout', minutes: 5, ids: Array.from({ length: 501 }, (_, i) => String(i)) }]) assert.equal((await t.as('own')('POST', t.bulk, bad)).status, 400, JSON.stringify(bad).slice(0, 60));
    const kick = await t.ok('mara', 'POST', t.bulk, { do: 'kick', ids: t.ids('mara', 'adm', 'p_one', 'p_two') }); assert.equal(kick.done, 2); assert.equal(kick.canUndo, false); assert.equal((await t.as('p_one')('GET', `/communities/${t.cid}/members`)).status, 404); assert.equal((await t.as('own')('POST', `${t.bulk}/${kick.id}/undo`)).status, 400);
  } finally { await t.app.close(); }
});

test('channels: permissions copied with the effect shown, moved, slowed, and all put back', async () => {
  const t = await world(); try {
    const a = await t.chan('a'), b = await t.chan('b'), from = await t.chan('staff'); await t.ok('own', 'PUT', `/channels/${from}/overrides`, { overrides: [{ roleId: 'everyone', view: -1 }, { roleId: t.crew, view: 1 }, { roleId: 'user:' + t.u.p_one.id, view: 1 }] }); await t.ok('own', 'PUT', `/channels/${b}/overrides`, { overrides: [{ roleId: 'everyone', send: -1 }] });
    const body = { do: 'permissions', from, ids: [a, b, from] }, p = await t.ok('adm', 'POST', t.bulk + '/preview', body); assert.equal(p.count, 2); assert.deepEqual(p.effect.map((x: any) => [x.channel, x.gain, x.lose]), [['a', 0, 3], ['b', 0, 3]]); const r = await t.ok('adm', 'POST', t.bulk, body);
    for (const id of [a, b]) { assert.equal((await t.as('p_one')('GET', `/channels/${id}/messages`)).status, 200); assert.equal((await t.as('p_two')('GET', `/channels/${id}/messages`)).status, 404); }
    await t.ok('own', 'POST', `${t.bulk}/${r.id}/undo`); assert.equal((await t.as('p_two')('GET', `/channels/${a}/messages`)).status, 200); assert.equal((await t.as('p_two')('POST', `/channels/${b}/messages`, { content: 'x', nonce: 'x' })).status, 403, 'b is read only again');
    const cat = (await t.ok('own', 'POST', `/communities/${t.cid}/categories`, { name: 'Work' })).id, mv = await t.ok('own', 'POST', t.bulk, { do: 'category', category: cat, ids: [a, b] }), at = async () => (await t.ok('own', 'GET', '/communities')).communities[0].channels.filter((x: any) => [a, b].includes(x.id)).map((x: any) => x.categoryId); assert.deepEqual(await at(), [cat, cat]); await t.ok('own', 'POST', `${t.bulk}/${mv.id}/undo`); assert.deepEqual(await at(), [null, null]);
    await t.ok('own', 'POST', t.bulk, { do: 'slowmode', seconds: 30, ids: [a, b] }); assert.equal((await t.ok('own', 'GET', '/communities')).communities[0].channels.find((x: any) => x.id === a).slowmode, 30); assert.equal((await t.ok('own', 'GET', t.bulk)).changes.length, 3); assert.ok((await t.ok('own', 'GET', `/communities/${t.cid}/audit`)).entries.some((x: any) => x.action === 'bulk.undo'));
  } finally { await t.app.close(); }
});

test('a hidden-channel role taken from many: they lose the keys too', async () => {
  const { e2eeClient } = await import('./e2ee-helpers.ts'), app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`; try {
    const a = await reg(base, 'ann'), b = await reg(base, 'ben'), A = (await e2eeClient(base, a)).c, B = (await e2eeClient(base, b)).c, ok = async (u: any, m: string, p: string, x?: unknown) => { const r = await call(base, m, p, u.token, x); assert.ok(r.status < 300, p + JSON.stringify(r.data)); return r.data; };
    const c = await ok(a, 'POST', '/communities', { name: 'Den' }); await A.createCommunityGroup(c.id); await ok(b, 'POST', `/invites/${(await ok(a, 'POST', `/communities/${c.id}/invites`, {})).code}/join`); await A.maintainCommunity(c.id); await B.syncWelcomes(); await B.syncCommunity(c.id);
    const role = (await ok(a, 'POST', `/communities/${c.id}/roles`, { name: 'Crew' })).id, ch = (await ok(a, 'POST', `/communities/${c.id}/channels`, { name: 'crew' })).id; await ok(a, 'PUT', `/channels/${ch}/overrides`, { overrides: [{ roleId: 'everyone', view: -1 }, { roleId: role, view: 1 }] }); await ok(a, 'POST', `/communities/${c.id}/bulk`, { do: 'role.add', role, ids: [b.id] }); await A.sendCommunity(c.id, ch, { t: 'm', text: '1' }); await A.maintainCommunity(c.id); await B.syncWelcomes(); assert.equal(await B.hasGroup(ch), true);
    await ok(a, 'POST', `/communities/${c.id}/bulk`, { do: 'role.remove', role, ids: [b.id] }); assert.deepEqual((await ok(a, 'GET', `/rooms/${ch}`)).removed, [b.id]); await A.sendCommunity(c.id, ch, { t: 'm', text: '2' }); assert.deepEqual((await ok(a, 'GET', `/rooms/${ch}`)).removed, []);
  } finally { await app.close(); }
});
