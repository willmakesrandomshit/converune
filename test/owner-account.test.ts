import { test } from 'node:test'; import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

test('the owner account is named by the person running the server, never by a username', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-owner-')), opts = { dbPath: join(dir, 't.db'), dataDir: dir, rateLimit: false };
  try {
    let app = await createApp(opts), base = `http://localhost:${app.port}`;
    const boss = await reg(base, 'boss'), wil = await reg(base, 'wil');
    const rune = (await call(base, 'POST', '/communities', boss.token, { name: 'Lobby', encrypted: false })).data;
    const invite = (await call(base, 'POST', `/communities/${rune.id}/invites`, boss.token, {})).data.code;
    await call(base, 'POST', `/invites/${invite}/join`, wil.token);
    const rename = () => call(base, 'PATCH', `/communities/${rune.id}`, wil.token, { name: 'Renamed' });
    assert.equal((await rename()).status, 403, 'a username alone gives nothing');
    const id = (await call(base, 'GET', '/me', wil.token)).data.user.id;
    await app.close(); writeFileSync(join(dir, 'owner-account'), id + '\n');
    app = await createApp(opts); base = `http://localhost:${app.port}`;
    assert.equal((await rename()).status, 200, 'the named account ranks as owner');
    await app.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
