import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

test('a community saved as a template recreates its channels, categories and roles, but nothing else', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false });
  const base = `http://localhost:${app.port}`;
  try {
    const owner = await reg(base, 'towner'), member = await reg(base, 'tmember'), copier = await reg(base, 'tcopier');
    const src = (await call(base, 'POST', '/communities', owner.token, { name: 'Original', template: 'gaming', encrypted: false })).data;
    await call(base, 'POST', `/communities/${src.id}/roles`, owner.token, { name: 'Mod', color: '#3ddc97', perms: ['kick'] });
    await call(base, 'POST', `/communities/${src.id}/roles`, owner.token, { name: 'Raider', selfAssign: true });
    await call(base, 'POST', `/channels/${src.channels[0].id}/messages`, owner.token, { content: 'private history', nonce: 'x1' });
    const { code: inv } = (await call(base, 'POST', `/communities/${src.id}/invites`, owner.token, {})).data;
    await call(base, 'POST', `/invites/${inv}/join`, member.token);

    assert.equal((await call(base, 'POST', `/communities/${src.id}/template`, member.token)).status, 403, 'members cannot save templates');
    const saved = await call(base, 'POST', `/communities/${src.id}/template`, owner.token);
    assert.equal(saved.status, 200); const code = saved.data.code; assert.ok(code);
    assert.equal((await call(base, 'POST', `/communities/${src.id}/template`, owner.token)).data.code, code, 'saving again updates the same link');

    const preview = await call(base, 'GET', `/templates/${code}`, copier.token);
    assert.equal(preview.status, 200); assert.equal(preview.data.name, 'Original');
    assert.ok(!JSON.stringify(preview.data).includes('private history'), 'no messages in the template');
    assert.ok(!JSON.stringify(preview.data).includes('tmember'), 'no members in the template');

    const copy = await call(base, 'POST', '/communities', copier.token, { name: 'Copy', templateCode: code, encrypted: false });
    assert.equal(copy.status, 201);
    const shape = (chs: any[]) => chs.filter((c) => !c.parentChannelId).map((c) => `${c.name}:${c.kind}`).sort();
    assert.deepEqual(shape(copy.data.channels), shape(src.channels));
    const roles = (await call(base, 'GET', `/communities/${copy.data.id}/roles`, copier.token)).data.roles;
    assert.deepEqual(roles.map((x: any) => [x.name, x.perms.join(','), x.selfAssign]), [['Mod', 'kick', false], ['Raider', '', true]]);
    const members = (await call(base, 'GET', `/communities/${copy.data.id}/members`, copier.token)).data.members;
    assert.deepEqual(members.map((x: any) => x.username), ['tcopier'], 'only the creator is a member');

    assert.equal((await call(base, 'POST', '/communities', copier.token, { name: 'Bad', templateCode: 'nope' })).status, 400);
    assert.equal((await call(base, 'DELETE', `/communities/${src.id}/template`, owner.token)).status, 200);
    assert.equal((await call(base, 'GET', `/templates/${code}`, copier.token)).status, 404, 'deleted templates stop working');
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
