import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

test('custom invite links: owner-only, validated, unique, joinable, respect bans and can be removed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false });
  const base = `http://localhost:${app.port}`;
  try {
    const owner = await reg(base, 'vowner'), other = await reg(base, 'vother'), joiner = await reg(base, 'vjoin'), banned = await reg(base, 'vbanned');
    const c = (await call(base, 'POST', '/communities', owner.token, { name: 'Vanity' })).data;
    const c2 = (await call(base, 'POST', '/communities', other.token, { name: 'Other' })).data;
    for (const bad of ['ab', '-abc', 'abc-', 'has space', 'UPPER_case!', 'x'.repeat(33)]) {
      assert.equal((await call(base, 'PUT', `/communities/${c.id}/vanity`, owner.token, { code: bad })).status, 400, bad);
    }
    const set = await call(base, 'PUT', `/communities/${c.id}/vanity`, owner.token, { code: 'Print-Club' });
    assert.equal(set.status, 200); assert.equal(set.data.vanity, 'print-club', 'stored lowercase');
    assert.equal((await call(base, 'PUT', `/communities/${c2.id}/vanity`, other.token, { code: 'print-club' })).status, 409, 'taken by another community');
    // members who are not the owner cannot change it
    const j = await call(base, 'POST', '/invites/PRINT-CLUB/join', joiner.token);
    assert.equal(j.status, 200); assert.equal(j.data.id, c.id, 'joins case-insensitively');
    assert.equal((await call(base, 'PUT', `/communities/${c.id}/vanity`, joiner.token, { code: 'mine' })).status, 403);
    assert.equal((await call(base, 'GET', `/communities/${c.id}/vanity`, joiner.token)).data.vanity, 'print-club');
    assert.equal((await call(base, 'GET', `/communities/${c.id}/vanity`, banned.token)).status, 404, 'non-members cannot read it');
    // a ban still applies to the public link
    await call(base, 'POST', '/invites/print-club/join', banned.token);
    assert.equal((await call(base, 'POST', `/communities/${c.id}/members/${banned.id}/ban`, owner.token, {})).status, 200);
    assert.equal((await call(base, 'POST', '/invites/print-club/join', banned.token)).status, 403);
    // removing it stops new joins
    assert.equal((await call(base, 'PUT', `/communities/${c.id}/vanity`, owner.token, { code: null })).data.vanity, null);
    const late = await reg(base, 'vlate');
    assert.equal((await call(base, 'POST', '/invites/print-club/join', late.token)).status, 404);
    // and the name is free again
    assert.equal((await call(base, 'PUT', `/communities/${c2.id}/vanity`, other.token, { code: 'print-club' })).status, 200);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
