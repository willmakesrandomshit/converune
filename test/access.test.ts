// One policy for who sees what: enforced, explained, and previewed by the same function.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { decide } from '../src/access.ts';
import { call, reg } from './helpers.ts';

async function setup(opts: any = {}) {
  const app = await createApp({ rateLimit: false, ...opts }), base = `http://localhost:${app.port}`;
  const owner = await reg(base, 'olivia'), mod = await reg(base, 'maya'), pete = await reg(base, 'pete'), sam = await reg(base, 'sam');
  if (opts.safety) assert.equal((await call(base, 'PUT', '/me/birth', owner.token, { birth: `${new Date().getFullYear() - 30}-01` })).status, 200); // before that nobody can make a rune
  const comm = (await call(base, 'POST', '/communities', owner.token, { name: 'Hall', encrypted: false })).data, code = (await call(base, 'POST', `/communities/${comm.id}/invites`, owner.token, {})).data.code;
  for (const u of [mod, pete, sam]) assert.equal((await call(base, 'POST', `/invites/${code}/join`, u.token)).status, 200);
  const role = async (name: string, perms: string[] = []) => (await call(base, 'POST', `/communities/${comm.id}/roles`, owner.token, { name, perms })).data.id as string;
  const give = (u: any, roles: string[]) => call(base, 'PUT', `/communities/${comm.id}/members/${u.id}/roles`, owner.token, { roles });
  const channel = async (name: string, kind = 'text') => (await call(base, 'POST', `/communities/${comm.id}/channels`, owner.token, { name, kind })).data.id as string;
  const rules = (ch: string, overrides: any[], as = owner) => call(base, 'PUT', `/channels/${ch}/overrides`, as.token, { overrides });
  return { app, base, owner, mod, pete, sam, comm, role, give, channel, rules };
}
const O = (role_id: string, view: number, send = 0) => ({ role_id, view, send });

test('the rule itself: person beats roles, allow beats deny, roles beat everyone, writing needs seeing', () => {
  const roles = new Set(['a', 'b']);
  assert.deepEqual(decide([], 'u', roles, 'view'), { ok: true, source: 'open' });
  assert.deepEqual(decide([O('everyone', -1)], 'u', roles, 'view'), { ok: false, source: 'everyone' });
  assert.deepEqual(decide([O('everyone', -1), O('a', -1), O('b', 1)], 'u', roles, 'view'), { ok: true, source: 'role', roleId: 'b' });
  assert.deepEqual(decide([O('b', 1), O('user:u', -1)], 'u', roles, 'view'), { ok: false, source: 'member' });
  assert.equal(decide([O('everyone', -1, 1)], 'u', new Set(), 'send').ok, false);
  assert.equal(decide([O('user:u', 1)], null, new Set(), 'view').source, 'open', 'an imagined person has no rule of their own');
});

test('the inspector says what really happens, for everybody and every channel', async () => {
  const t = await setup();
  try {
    const team = await t.role('Team'), quiet = await t.role('Quiet'), boss = await t.role('Boss', ['manage_channels']);
    await t.give(t.mod, [boss, team]); await t.give(t.pete, [quiet]);
    const secret = await t.channel('secret'), slow = await t.channel('slow'), news = await t.channel('news', 'announce');
    await t.rules(secret, [{ roleId: 'everyone', view: -1 }, { roleId: team, view: 1 }, { roleId: 'user:' + t.sam.id, view: 1, send: -1 }]); await t.rules(slow, [{ roleId: quiet, send: -1 }]);
    for (const u of [t.owner, t.mod, t.pete, t.sam]) {
      const seen = (await call(t.base, 'GET', '/communities', u.token)).data.communities.find((c: any) => c.id === t.comm.id).channels, said = (await call(t.base, 'GET', `/communities/${t.comm.id}/access?member=${u.id}`, t.owner.token)).data.channels;
      assert.deepEqual(said.filter((c: any) => c.view.ok).map((c: any) => c.id).sort(), seen.map((c: any) => c.id).sort(), 'the same channels');
      for (const c of said) { const real = await call(t.base, 'POST', `/channels/${c.id}/messages`, u.token, { content: 'x' }); assert.equal(real.status === 201, c.send.ok, `${c.name}: said ${JSON.stringify(c.send)}, was ${real.status}`); }
    }
    const pete = (await call(t.base, 'GET', `/communities/${t.comm.id}/access?member=${t.pete.id}`, t.owner.token)).data; const by = (id: string) => pete.channels.find((c: any) => c.id === id);
    assert.equal(by(secret).view.why, 'everyone'); assert.deepEqual([by(slow).send.why, by(slow).send.role], ['role', 'Quiet']); assert.equal(by(news).send.why, 'announce');
    const as = (await call(t.base, 'GET', `/communities/${t.comm.id}/access?roles=${team}`, t.owner.token)).data; assert.equal(as.channels.find((c: any) => c.id === secret).view.role, 'Team');
    const one = (await call(t.base, 'GET', `/channels/${secret}/access`, t.owner.token)).data; assert.deepEqual(one.people.map((p: any) => p.username), ['olivia', 'maya', 'sam']); assert.equal(one.canSend, 2);
    assert.equal((await call(t.base, 'GET', `/communities/${t.comm.id}/access`, t.pete.token)).status, 403); assert.equal((await call(t.base, 'GET', `/channels/${secret}/access`, t.pete.token)).status, 404);
    await t.give(t.mod, [boss]); const list = (await call(t.base, 'GET', `/communities/${t.comm.id}/access?member=${t.owner.id}`, t.mod.token)).data.channels.map((c: any) => c.id); assert.ok(!list.includes(secret), 'a manager is not shown channels closed to them');
  } finally { await t.app.close(); }
});

test('a planned change is previewed without happening', async () => {
  const t = await setup();
  try {
    const ch = await t.channel('plans'), team = await t.role('Team'); await t.give(t.mod, [team]);
    const p = (await call(t.base, 'POST', `/channels/${ch}/access/preview`, t.owner.token, { overrides: [{ roleId: 'everyone', view: -1 }, { roleId: team, view: 1, send: -1 }] })).data;
    assert.deepEqual(p.loseView, { count: 2, names: ['pete', 'sam'] }); assert.deepEqual(p.loseSend, { count: 1, names: ['maya'] }); assert.equal(p.canView, 2);
    assert.equal((await call(t.base, 'GET', `/channels/${ch}/messages`, t.pete.token)).status, 200, 'nothing changed yet');
    assert.equal((await call(t.base, 'POST', `/channels/${ch}/access/preview`, t.owner.token, { overrides: [{ roleId: 'nope', view: 1 }] })).status, 400);
  } finally { await t.app.close(); }
});

test('nobody learns from the inspector that a member is under 18', async () => {
  const t = await setup({ safety: true });
  try {
    const y = new Date().getFullYear(); await call(t.base, 'PUT', '/me/birth', t.sam.token, { birth: `${y - 30}-01` }); await call(t.base, 'PUT', '/me/birth', t.pete.token, { birth: `${y - 15}-01` });
    const ch = await t.channel('late'); assert.equal((await call(t.base, 'PATCH', `/channels/${ch}`, t.owner.token, { nsfw: true })).status, 200);
    const of = async (u: any) => (await call(t.base, 'GET', `/communities/${t.comm.id}/access?member=${u.id}`, t.owner.token)).data.channels.find((c: any) => c.id === ch), a = await of(t.pete), b = await of(t.sam);
    assert.deepEqual(a, b, 'a teenager and an adult look the same'); assert.equal(a.ageRestricted, true);
    const all = (await call(t.base, 'GET', `/channels/${ch}/access`, t.owner.token)).data; assert.ok(all.people.some((p: any) => p.username === 'pete')); assert.equal(all.ageRestricted, true);
    assert.equal((await call(t.base, 'GET', `/channels/${ch}/messages`, t.pete.token)).status, 404, 'and the door itself stays shut');
  } finally { await t.app.close(); }
});
