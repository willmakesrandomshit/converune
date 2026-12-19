import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

test('role mentions count as mentions for holders only, and the community list carries roles and the caller role ids', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false });
  const base = `http://localhost:${app.port}`;
  try {
    const owner = await reg(base, 'olive'), crew = await reg(base, 'carl'), other = await reg(base, 'otto');
    const comm = (await call(base, 'POST', '/communities', owner.token, { name: 'Ship', encrypted: false })).data;
    const ch = comm.channels[0].id;
    const code = (await call(base, 'POST', `/communities/${comm.id}/invites`, owner.token, {})).data.code;
    for (const u of [crew, other]) assert.equal((await call(base, 'POST', `/invites/${code}/join`, u.token)).status, 200);
    const role = (await call(base, 'POST', `/communities/${comm.id}/roles`, owner.token, { name: 'Deck crew', color: '#3DDC97' })).data;
    assert.equal((await call(base, 'PUT', `/communities/${comm.id}/members/${crew.id}/roles`, owner.token, { roles: [role.id] })).status, 200);
    const list = async (u: { token: string }) => (await call(base, 'GET', '/communities', u.token)).data.communities.find((c: any) => c.id === comm.id);
    const mine = await list(crew);
    assert.deepEqual(mine.roleIds, [role.id]); assert.deepEqual(mine.roles.map((r: any) => [r.id, r.name, r.color]), [[role.id, 'Deck crew', '#3DDC97']]);
    assert.deepEqual((await list(other)).roleIds, []);
    assert.equal((await call(base, 'POST', `/channels/${ch}/messages`, owner.token, { content: `all hands <@&${role.id}> to the deck` })).status, 201);
    const mentionsOf = async (u: { token: string }) => (await list(u)).channels.find((c: any) => c.id === ch).mentions;
    assert.equal(await mentionsOf(crew), 1, 'a holder of the role is mentioned');
    assert.equal(await mentionsOf(other), 0, 'someone without the role is not');
    // auto-moderation's mention limit counts role mentions too
    assert.equal((await call(base, 'PUT', `/communities/${comm.id}/automod`, owner.token, { words: [], links: false, maxMentions: 1 })).status, 200);
    const spam = await call(base, 'POST', `/channels/${ch}/messages`, crew.token, { content: `<@&${role.id}> <@&${role.id}> hey` });
    assert.ok(spam.status >= 400, 'two role mentions exceed a limit of one: ' + spam.status);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
