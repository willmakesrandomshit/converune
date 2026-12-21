import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

test('admin console: page is served with a strict CSP, the API is admin-only, search is escaped, suspend works and signs the user out', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const dbPath = join(dir, 't.db');
  const app = await createApp({ dbPath, rateLimit: false }); const base = `http://localhost:${app.port}`;
  try {
    const boss = await reg(base, 'bossperson'), alice = await reg(base, 'alice_x'), bob = await reg(base, 'bob_y');
    const d = new DatabaseSync(dbPath); d.prepare('UPDATE users SET is_admin = 1 WHERE username = ?').run('bossperson'); d.close();

    const page = await fetch(base + '/admin');
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Converune admin/); assert.doesNotMatch(html, /%BASE%/);
    assert.match(page.headers.get('content-security-policy') ?? '', /script-src 'self'/);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, 'no inline scripts under the CSP');

    assert.equal((await call(base, 'GET', '/admin/users', alice.token)).status, 404, 'non-admins see nothing');
    assert.equal((await call(base, 'GET', '/admin/stats', null)).status, 401);

    const all = await call(base, 'GET', '/admin/users', boss.token);
    assert.equal(all.status, 200); assert.equal(all.data.users.length, 3);
    const q = await call(base, 'GET', '/admin/users?q=alice', boss.token);
    assert.deepEqual(q.data.users.map((u: any) => u.username), ['alice_x']);
    assert.equal((await call(base, 'GET', '/admin/users?q=%25', boss.token)).data.users.length, 0, 'a % is matched literally, not as a wildcard');
    assert.equal((await call(base, 'GET', '/admin/users?q=a_i', boss.token)).data.users.length, 0, 'a _ is matched literally, not as a one-character wildcard ("ali")');
    assert.deepEqual((await call(base, 'GET', '/admin/users?q=_', boss.token)).data.users.map((u: any) => u.username).sort(), ['alice_x', 'bob_y'], 'a literal underscore finds names that contain one');

    assert.equal((await call(base, 'POST', '/admin/users/alice_x/suspend', boss.token, { suspended: true })).status, 200);
    assert.equal((await call(base, 'GET', '/me', alice.token)).status, 401, 'suspension ends the session');
    assert.equal((await call(base, 'GET', '/admin/users?q=alice', boss.token)).data.users[0].suspended, true);
    assert.equal((await call(base, 'POST', '/admin/users/bossperson/suspend', boss.token, { suspended: true })).status, 404, 'admins cannot be suspended');
    await call(base, 'POST', '/admin/users/alice_x/suspend', boss.token, { suspended: false });
    assert.equal((await call(base, 'GET', '/admin/users?q=alice', boss.token)).data.users[0].suspended, false);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
