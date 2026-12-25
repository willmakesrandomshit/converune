import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
const world = async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-roles-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`, people: any = {}; for (const n of ['own', 'adm', 'lead', 'peer', 'kid']) people[n] = await reg(base, n + '_r');
  const go = (u: string, m: string, p: string, b?: any) => call(base, m, p, people[u].token, b), ok = async (u: string, m: string, p: string, b?: any) => { const r = await go(u, m, p, b); assert.ok(r.status < 300, `${m} ${p} ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
  const c = await ok('own', 'POST', '/communities', { name: 'Den', encrypted: false }), code = (await ok('own', 'POST', `/communities/${c.id}/invites`, {})).code; for (const n of ['adm', 'lead', 'peer', 'kid']) await ok(n, 'POST', `/invites/${code}/join`); await ok('own', 'POST', `/communities/${c.id}/members/${people.adm.id}/role`, { role: 'admin' });
  const role = async (name: string, perms: string[] = [], by = 'own') => (await ok(by, 'POST', `/communities/${c.id}/roles`, { name, perms })).id, give = (by: string, who: string, roles: string[], until?: any) => go(by, 'PUT', `/communities/${c.id}/members/${people[who].id}/roles`, { roles, until }), order = (by: string, ids: string[]) => go(by, 'PUT', `/communities/${c.id}/role-order`, { ids });
  const has = async (who: string) => (await ok('own', 'GET', `/communities/${c.id}/members/${people[who].id}/roles`)).roles; return { app, base, dbPath, people, go, ok, c, role, give, order, has };
};
test('roles: somebody trusted with roles stays below their own, and gives away only what they have', async () => {
  const t = await world(); try {
    const boss = await t.role('Boss', ['ban', 'manage_roles']), lead = await t.role('Lead', ['manage_roles', 'pin']), helper = await t.role('Helper', ['pin']), bouncer = await t.role('Bouncer', ['kick']), plain = await t.role('Gardener'); await t.ok('own', 'PUT', `/communities/${t.c.id}/role-order`, { ids: [boss, lead, helper, bouncer, plain] });
    assert.equal((await t.give('own', 'lead', [lead])).status, 200); assert.equal((await t.give('own', 'peer', [lead])).status, 200);
    // giving
    assert.equal((await t.give('lead', 'kid', [helper, plain])).status, 200); assert.equal((await t.give('lead', 'kid', [helper, plain, bouncer])).status, 403, 'Bouncer may remove people, Lead may not'); assert.equal((await t.give('lead', 'kid', [helper, plain, lead])).status, 403, 'their own rank'); assert.equal((await t.give('lead', 'kid', [helper, plain, boss])).status, 403);
    assert.equal((await t.give('lead', 'lead', [lead, boss])).status, 403, 'not to themselves either'); assert.equal((await t.give('lead', 'lead', [lead, helper])).status, 200); assert.equal((await t.give('lead', 'lead', [helper])).status, 403); assert.equal((await t.give('lead', 'peer', [])).status, 403); for (const who of ['own', 'adm']) assert.equal((await t.give('lead', who, [plain])).status, 403); assert.equal((await t.give('kid', 'kid', [helper, plain, bouncer])).status, 403);
    // what is above somebody stays when they change what is below
    await t.give('own', 'kid', [bouncer, helper]); assert.equal((await t.give('lead', 'kid', [bouncer, plain])).status, 200); assert.deepEqual((await t.has('kid')).map((x: any) => x.id).sort(), [bouncer, plain].sort()); assert.equal((await t.give('lead', 'kid', [plain])).status, 200, 'taking away needs only the rank');
    // making and changing
    assert.equal((await t.go('lead', 'POST', `/communities/${t.c.id}/roles`, { name: 'X', perms: ['ban'] })).status, 403); const mine = await t.role('Pinner', ['pin'], 'lead'); assert.equal((await t.go('lead', 'PATCH', `/roles/${mine}`, { perms: ['pin', 'manage_channels'] })).status, 403); assert.equal((await t.go('lead', 'PATCH', `/roles/${lead}`, { name: 'Leads' })).status, 403); assert.equal((await t.go('lead', 'PATCH', `/roles/${boss}`, { perms: [] })).status, 403); assert.equal((await t.go('lead', 'DELETE', `/roles/${boss}`)).status, 403);
    assert.equal((await t.go('lead', 'PATCH', `/roles/${bouncer}`, { name: 'Door' })).status, 200, 'what a role already allows may stay'); assert.deepEqual((await t.ok('own', 'GET', `/communities/${t.c.id}/roles`)).roles.find((x: any) => x.id === bouncer).perms, ['kick']); assert.equal((await t.go('lead', 'PATCH', `/roles/${mine}`, { selfAssign: true })).status, 400);
    // order
    assert.equal((await t.order('lead', [lead, boss, helper, bouncer, plain, mine])).status, 403); assert.equal((await t.order('lead', [boss, helper, lead, bouncer, plain, mine])).status, 403); assert.equal((await t.order('lead', [boss, lead, plain, bouncer, helper, mine])).status, 200); assert.equal((await t.order('adm', [plain, boss, lead, bouncer, helper, mine])).status, 200);
    // what the app is told
    const seen = await t.ok('lead', 'GET', `/communities/${t.c.id}/roles`), of = (id: string) => { const x = seen.roles.find((y: any) => y.id === id); return [x.mayChange, x.mayGive]; }; assert.deepEqual([of(boss), of(lead), of(helper), of(bouncer)], [[false, false], [false, false], [true, true], [true, false]]); assert.deepEqual(seen.mayGrant.sort(), ['manage_roles', 'pin']); assert.equal((await t.ok('kid', 'GET', `/communities/${t.c.id}/roles`)).roles[0].mayChange, undefined); assert.equal((await t.go('kid', 'POST', `/communities/${t.c.id}/roles`, { name: 'x' })).status, 403);
    const out = await reg(t.base, 'outsider'); for (const [m, p] of [['GET', `/communities/${t.c.id}/roles`], ['DELETE', `/roles/${plain}`], ['GET', `/communities/${t.c.id}/members/${t.people.kid.id}/roles`]]) assert.equal((await call(t.base, m!, p!, out.token)).status, 404);
  } finally { await t.app.close(); }
});
test('roles: each new permission opens its own door and no other', async () => {
  const t = await world(); try {
    const doors: Record<string, [string, string, any?]> = { manage_invites: ['POST', `/communities/${t.c.id}/invites`, {}], handle_reports: ['GET', `/communities/${t.c.id}/reports`], ban: ['GET', `/communities/${t.c.id}/appeals`], view_audit: ['GET', `/communities/${t.c.id}/audit`], manage_roles: ['POST', `/communities/${t.c.id}/roles`, { name: 'new' }] }, id = await t.role('Trusted'); await t.give('own', 'lead', [id]);
    for (const p of Object.keys(doors)) { await t.ok('own', 'PATCH', `/roles/${id}`, { perms: [p] }); for (const [q, [m, path, b]] of Object.entries(doors)) { const s = (await t.go('lead', m, path, b)).status; assert.equal(s < 300, p === q, `${p} at ${q}: ${s}`); } }
    await t.ok('own', 'PATCH', `/roles/${id}`, { perms: ['ban'] }); for (const who of ['own', 'adm']) assert.equal((await t.go('lead', 'POST', `/communities/${t.c.id}/members/${t.people[who].id}/ban`, {})).status, 403); assert.equal((await t.go('lead', 'DELETE', `/communities/${t.c.id}/members/${t.people.kid.id}`)).status, 403, 'banning is not removing'); await t.give('own', 'peer', [id]); assert.equal((await t.go('lead', 'POST', `/communities/${t.c.id}/members/${t.people.peer.id}/ban`, {})).status, 403, 'same rank'); assert.equal((await t.go('lead', 'POST', `/communities/${t.c.id}/members/${t.people.kid.id}/ban`, {})).status, 200);
  } finally { await t.app.close(); }
});
test('roles: one that ends takes its channels with it, and other changes do not make it last', async () => {
  const t = await world(); try {
    const id = await t.role('Guest host', ['pin']), other = await t.role('Other'), ch = (await t.ok('own', 'POST', `/communities/${t.c.id}/channels`, { name: 'stage' })).id; await t.ok('own', 'PUT', `/channels/${ch}/overrides`, { overrides: [{ roleId: 'everyone', view: -1 }, { roleId: id, view: 1 }] });
    for (const bad of [Date.now() - 1, 'soon', Date.now() + 500 * 86_400_000]) assert.equal((await t.give('own', 'kid', [id], { [id]: bad })).status, 400); const until = Date.now() + 3600_000; assert.equal((await t.give('own', 'kid', [id], { [id]: until })).status, 200); assert.deepEqual(await t.has('kid'), [{ id, until }]);
    assert.equal((await t.give('own', 'kid', [id, other])).status, 200); assert.equal((await t.has('kid')).find((x: any) => x.id === id).until, until); t.app.deliverScheduled(); assert.equal((await t.go('kid', 'GET', `/channels/${ch}/messages`)).status, 200);
    const db = new DatabaseSync(t.dbPath); db.prepare('UPDATE member_roles SET until = ? WHERE role_id = ?').run(Date.now() - 1, id); db.close(); t.app.deliverScheduled(); assert.deepEqual((await t.has('kid')).map((x: any) => x.id), [other]); assert.equal((await t.go('kid', 'GET', `/channels/${ch}/messages`)).status, 404); assert.ok((await t.ok('own', 'GET', `/communities/${t.c.id}/audit`)).entries.some((x: any) => x.action === 'role.ended' && x.detail === 'Guest host'));
    await t.give('own', 'kid', [id], { [id]: Date.now() + 3600_000 }); await t.give('own', 'kid', [id], { [id]: null }); assert.deepEqual(await t.has('kid'), [{ id, until: null }]);
  } finally { await t.app.close(); }
});
test('roles: reports from hidden channels, and about themselves, stay with the admins', async () => {
  const t = await world(); try {
    const id = await t.role('Reports', ['handle_reports']); await t.give('own', 'lead', [id]); const ch = (await t.ok('own', 'POST', `/communities/${t.c.id}/channels`, { name: 'vault' })).id, open = (await t.ok('own', 'GET', '/communities')).communities.find((x: any) => x.id === t.c.id).channels.find((x: any) => x.name === 'general').id;
    const say = async (who: string, channel: string, content: string) => { const x = await t.ok(who, 'POST', `/channels/${channel}/messages`, { content }); await t.ok('own', 'POST', `/messages/${x.id}/report`, { reason: 'please look' }); return x.id; };
    const secret = await say('peer', ch, 'the hidden words'); await say('lead', open, 'about the moderator'); await say('kid', open, 'plain'); await t.ok('own', 'PUT', `/channels/${ch}/overrides`, { overrides: [{ roleId: 'everyone', view: -1 }] });
    const of = async (who: string) => (await t.ok(who, 'GET', `/communities/${t.c.id}/reports`)).reports, all = await of('own'); assert.equal(all.length, 3); const seen = await of('lead'); assert.equal(seen.length, 1); assert.ok(!JSON.stringify(seen).includes('hidden words'));
    for (const x of all) { const s = (await t.go('lead', 'POST', `/reports/${x.id}/resolve`, { action: 'dismiss' })).status; assert.equal(s, x.author_id === t.people.kid.id ? 200 : 404); } assert.ok((await of('own')).some((x: any) => x.message_id === secret));
  } finally { await t.app.close(); }
});
