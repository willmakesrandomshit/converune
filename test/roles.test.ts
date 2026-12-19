import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg, listen, sleep } from './helpers.ts';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false });
  const base = `http://localhost:${app.port}`;
  const owner = await reg(base, 'olivia'), mod = await reg(base, 'maya'), plain = await reg(base, 'pete'), outsider = await reg(base, 'oscar');
  const comm = (await call(base, 'POST', '/communities', owner.token, { name: 'Roles Hall', encrypted: false })).data;
  const code = (await call(base, 'POST', `/communities/${comm.id}/invites`, owner.token, {})).data.code;
  for (const u of [mod, plain]) assert.equal((await call(base, 'POST', `/invites/${code}/join`, u.token)).status, 200);
  return { app, base, dir, owner, mod, plain, outsider, comm, general: comm.channels[0].id as string };
}
const done = async (t: any) => { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); };

test('custom roles: colours and permissions are validated; permission holders can act, others cannot', async () => {
  const t = await setup();
  try {
    const R = `/communities/${t.comm.id}/roles`;
    assert.equal((await call(t.base, 'POST', R, t.mod.token, { name: 'x' })).status, 403, 'members cannot create roles');
    assert.equal((await call(t.base, 'POST', R, t.owner.token, { name: 'Mods', color: 'red' })).status, 400);
    assert.equal((await call(t.base, 'POST', R, t.owner.token, { name: 'Mods', perms: ['fly'] })).status, 400);
    const mods = (await call(t.base, 'POST', R, t.owner.token, { name: 'Mods', color: '#ff8800', perms: ['pin', 'delete_messages', 'timeout', 'manage_channels'] })).data;
    const m = (await call(t.base, 'POST', `/channels/${t.general}/messages`, t.plain.token, { content: 'spam' })).data;
    assert.equal((await call(t.base, 'PUT', `/messages/${m.id}/pin`, t.mod.token)).status, 403, 'no role yet');
    assert.equal((await call(t.base, 'PUT', `${R.replace('/roles', '')}/members/${t.mod.id}/roles`, t.mod.token, { roles: [mods.id] })).status, 403, 'cannot give yourself a role');
    assert.equal((await call(t.base, 'PUT', `/communities/${t.comm.id}/members/${t.mod.id}/roles`, t.owner.token, { roles: ['bogus'] })).status, 400);
    assert.equal((await call(t.base, 'PUT', `/communities/${t.comm.id}/members/${t.mod.id}/roles`, t.owner.token, { roles: [mods.id] })).status, 200);
    assert.equal((await call(t.base, 'PUT', `/messages/${m.id}/pin`, t.mod.token)).status, 200, 'pin permission works');
    assert.equal((await call(t.base, 'POST', `/communities/${t.comm.id}/members/${t.plain.id}/timeout`, t.mod.token, { minutes: 5 })).status, 200, 'timeout permission works');
    assert.equal((await call(t.base, 'DELETE', `/communities/${t.comm.id}/members/${t.plain.id}`, t.mod.token)).status, 403, 'kick permission not granted');
    assert.equal((await call(t.base, 'POST', `/communities/${t.comm.id}/members/${t.owner.id}/timeout`, t.mod.token, { minutes: 5 })).status, 403, 'cannot act on the owner');
    assert.equal((await call(t.base, 'POST', `/communities/${t.comm.id}/channels`, t.mod.token, { name: 'made-by-mod' })).status, 201, 'manage_channels works');
    const members = (await call(t.base, 'GET', `/communities/${t.comm.id}/members`, t.owner.token)).data.members;
    assert.equal(members.find((x: any) => x.username === 'maya').color, '#ff8800');
    assert.deepEqual((await call(t.base, 'GET', '/communities', t.mod.token)).data.communities[0].myPerms.sort(), ['delete_messages', 'manage_channels', 'pin', 'timeout']);
    assert.equal((await call(t.base, 'DELETE', `/roles/${mods.id}`, t.owner.token)).status, 200);
    assert.equal((await call(t.base, 'PUT', `/messages/${m.id}/pin`, t.mod.token)).status, 403, 'deleting a role removes its permissions');
  } finally { await done(t); }
});

test('private channels: hidden from lists, reads, writes, search, files, realtime and voice for people without access', async () => {
  const t = await setup();
  try {
    const staff = (await call(t.base, 'POST', `/communities/${t.comm.id}/roles`, t.owner.token, { name: 'Staff' })).data;
    await call(t.base, 'PUT', `/communities/${t.comm.id}/members/${t.mod.id}/roles`, t.owner.token, { roles: [staff.id] });
    const sec = (await call(t.base, 'POST', `/communities/${t.comm.id}/channels`, t.owner.token, { name: 'staff-room' })).data;
    const vc = (await call(t.base, 'POST', `/communities/${t.comm.id}/channels`, t.owner.token, { name: 'staff-voice', kind: 'voice' })).data;
    const wsPlain = listen(t.app.port, t.plain.token), wsMod = listen(t.app.port, t.mod.token); await sleep(150);
    assert.equal((await call(t.base, 'PUT', `/channels/${sec.id}/overrides`, t.plain.token, { overrides: [] })).status, 403);
    assert.equal((await call(t.base, 'PUT', `/channels/${sec.id}/overrides`, t.owner.token, { overrides: [{ roleId: 'nope', view: 1 }] })).status, 400);
    for (const id of [sec.id, vc.id]) assert.equal((await call(t.base, 'PUT', `/channels/${id}/overrides`, t.owner.token, { overrides: [{ roleId: 'everyone', view: -1 }, { roleId: staff.id, view: 1 }] })).status, 200);
    const names = async (tok: string) => (await call(t.base, 'GET', '/communities', tok)).data.communities[0].channels.map((c: any) => c.name);
    assert.ok(!(await names(t.plain.token)).includes('staff-room'), 'hidden from the channel list');
    assert.ok((await names(t.mod.token)).includes('staff-room')); assert.ok((await names(t.owner.token)).includes('staff-room'));
    assert.equal((await call(t.base, 'GET', '/communities', t.mod.token)).data.communities[0].channels.find((c: any) => c.name === 'staff-room').private, true);
    const posted = await call(t.base, 'POST', `/channels/${sec.id}/messages`, t.mod.token, { content: 'staffonly-secret' });
    assert.equal(posted.status, 201);
    assert.equal((await call(t.base, 'GET', `/channels/${sec.id}/messages`, t.plain.token)).status, 404, 'cannot read');
    assert.equal((await call(t.base, 'POST', `/channels/${sec.id}/messages`, t.plain.token, { content: 'let me in' })).status, 404, 'cannot write');
    assert.equal((await call(t.base, 'PUT', `/messages/${posted.data.id}/reactions/${encodeURIComponent('👍')}`, t.plain.token)).status, 404, 'cannot react');
    assert.equal((await call(t.base, 'GET', `/channels/${sec.id}/pins`, t.plain.token)).status, 404);
    assert.equal((await call(t.base, 'GET', `/communities/${t.comm.id}/search?q=staffonly`, t.plain.token)).data.results.length, 0, 'search hides it');
    assert.equal((await call(t.base, 'GET', `/communities/${t.comm.id}/search?q=staffonly`, t.mod.token)).data.results.length, 1);
    await sleep(300);
    assert.ok(JSON.stringify(wsMod.events).includes('staffonly-secret'), 'the permitted member does get the live event (so the negative check below is meaningful)');
    assert.ok(!JSON.stringify(wsPlain.events).includes('staffonly-secret'), 'no realtime leak');
    wsPlain.send({ type: 'voice.join', channelId: vc.id }); await sleep(200);
    assert.ok(!wsPlain.events.some((e) => e.type === 'voice.joined'), 'cannot join the hidden voice channel');
    assert.equal((await call(t.base, 'GET', `/channels/${sec.id}/messages`, t.outsider.token)).status, 404);
    // deleting the override makes it public again
    await call(t.base, 'PUT', `/channels/${sec.id}/overrides`, t.owner.token, { overrides: [] });
    assert.equal((await call(t.base, 'GET', `/channels/${sec.id}/messages`, t.plain.token)).status, 200);
    wsPlain.ws.close(); wsMod.ws.close();
  } finally { await done(t); }
});

test('read-only channels: deny send for @everyone, allow for a role; send requires view', async () => {
  const t = await setup();
  try {
    const writers = (await call(t.base, 'POST', `/communities/${t.comm.id}/roles`, t.owner.token, { name: 'Writers' })).data;
    await call(t.base, 'PUT', `/communities/${t.comm.id}/members/${t.mod.id}/roles`, t.owner.token, { roles: [writers.id] });
    await call(t.base, 'PUT', `/channels/${t.general}/overrides`, t.owner.token, { overrides: [{ roleId: 'everyone', send: -1 }, { roleId: writers.id, send: 1 }] });
    assert.equal((await call(t.base, 'POST', `/channels/${t.general}/messages`, t.plain.token, { content: 'hi' })).status, 403);
    assert.equal((await call(t.base, 'POST', `/channels/${t.general}/messages`, t.mod.token, { content: 'hi' })).status, 201);
    assert.equal((await call(t.base, 'GET', `/channels/${t.general}/messages`, t.plain.token)).status, 200, 'still readable');
    const ch = (await call(t.base, 'GET', '/communities', t.plain.token)).data.communities[0].channels[0];
    assert.equal(ch.canSend, false); assert.equal(ch.private, false);
  } finally { await done(t); }
});

test('custom rank protects higher moderators and pausing joins preserves invite uses',async () => {
  const t = await setup();
  try {
    const c = '/communities/'+t.comm.id;
    const ids = [];
    for (const u of [t.mod,t.plain]) {
      const r = (await call(t.base,'POST',c+'/roles',t.owner.token,{name:u.name,perms:['timeout']})).data;
      ids.push(r.id);
      await call(t.base,'PUT',c+'/members/'+u.id+'/roles',t.owner.token,{roles:[r.id]});
    }
    const order = c+'/role-order';
    assert.equal((await call(t.base,'PUT',order,t.mod.token,{ids})).status,403);
    assert.equal((await call(t.base,'PUT',order,t.owner.token,{ids})).status,200);
    assert.equal((await call(t.base,'POST',c+'/members/'+t.mod.id+'/timeout',t.plain.token,{minutes:1})).status,403);
    assert.equal((await call(t.base,'POST',c+'/members/'+t.plain.id+'/timeout',t.mod.token,{minutes:1})).status,200);
    const code = (await call(t.base,'POST',c+'/invites',t.owner.token,{maxUses:1})).data.code;
    const join = () => call(t.base,'POST','/invites/'+code+'/join',t.outsider.token);
    for (const minutes of [15,0]) {
      assert.equal((await call(t.base,'PUT',c+'/join-policy',t.owner.token,{pauseMinutes:minutes,perMinute:0})).status,200);
      assert.equal((await join()).status,minutes ? 403 : 200);
    }
  } finally {await done(t);}
});
