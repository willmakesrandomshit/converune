import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

test('members pick only roles marked pickable, which never carry permissions; other roles are untouched', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false });
  const base = `http://localhost:${app.port}`;
  try {
    const owner = await reg(base, 'rowner'), mem = await reg(base, 'rmember');
    const c = (await call(base, 'POST', '/communities', owner.token, { name: 'Picks', privacy: 'open' })).data;
    const { code } = (await call(base, 'POST', `/communities/${c.id}/invites`, owner.token, {})).data;
    await call(base, 'POST', `/invites/${code}/join`, mem.token);
    // a pickable role cannot grant permissions, on create or on edit
    assert.equal((await call(base, 'POST', `/communities/${c.id}/roles`, owner.token, { name: 'Sneaky', perms: ['kick'], selfAssign: true })).status, 400);
    const artist = (await call(base, 'POST', `/communities/${c.id}/roles`, owner.token, { name: 'Artist', color: '#ff6b8a', selfAssign: true })).data;
    const gamer = (await call(base, 'POST', `/communities/${c.id}/roles`, owner.token, { name: 'Gamer', selfAssign: true })).data;
    const mod = (await call(base, 'POST', `/communities/${c.id}/roles`, owner.token, { name: 'Mod', perms: ['kick'] })).data;
    assert.equal((await call(base, 'PATCH', `/roles/${artist.id}`, owner.token, { perms: ['kick'] })).status, 400, 'cannot add permissions to a pickable role');
    assert.equal((await call(base, 'PATCH', `/roles/${mod.id}`, owner.token, { selfAssign: true })).status, 400, 'cannot make a permission role pickable');
    const listed = (await call(base, 'GET', `/communities/${c.id}/roles`, owner.token)).data.roles;
    assert.equal(listed.find((x: any) => x.id === artist.id).selfAssign, true);
    assert.equal(listed.find((x: any) => x.id === mod.id).selfAssign, false);
    // the onboarding screen lists only pickable roles
    const ob = (await call(base, 'GET', `/communities/${c.id}/onboarding`, mem.token)).data;
    assert.deepEqual(ob.pickRoles.map((x: any) => x.name).sort(), ['Artist', 'Gamer']);
    assert.equal(ob.newMember, true, 'a member who just joined is offered the picker');
    assert.equal((await call(base, 'GET', `/communities/${c.id}/onboarding`, owner.token)).data.newMember, false, 'the owner is not');
    // admin-given role survives the member's own picks
    const fan = (await call(base, 'POST', `/communities/${c.id}/roles`, owner.token, { name: 'Fan' })).data;
    await call(base, 'PUT', `/communities/${c.id}/members/${mem.id}/roles`, owner.token, { roles: [fan.id] });
    assert.equal((await call(base, 'PUT', `/communities/${c.id}/my-roles`, mem.token, { roles: [mod.id] })).status, 400, 'cannot pick a permission role');
    assert.equal((await call(base, 'PUT', `/communities/${c.id}/my-roles`, mem.token, { roles: [fan.id] })).status, 400, 'cannot pick a role that is not pickable');
    const picked = await call(base, 'PUT', `/communities/${c.id}/my-roles`, mem.token, { roles: [artist.id, gamer.id] });
    assert.equal(picked.status, 200); assert.deepEqual(new Set(picked.data.roles), new Set([fan.id, artist.id, gamer.id]));
    const dropped = await call(base, 'PUT', `/communities/${c.id}/my-roles`, mem.token, { roles: [gamer.id] });
    assert.deepEqual(new Set(dropped.data.roles), new Set([fan.id, gamer.id]), 'unpicking removes only that role');
    assert.equal((await call(base, 'GET', `/communities/${c.id}/onboarding`, mem.token)).data.pickRoles.find((x: any) => x.id === gamer.id).mine, true);
    // non-members cannot pick
    const stranger = await reg(base, 'rstranger');
    assert.notEqual((await call(base, 'PUT', `/communities/${c.id}/my-roles`, stranger.token, { roles: [gamer.id] })).status, 200);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
