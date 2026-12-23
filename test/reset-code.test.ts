import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { resetCode } from '../src/lib.ts';
import { call, PW, reg } from './helpers.ts';

test('an operator can give a locked-out person a code that works once', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-reset-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`;
  const db = new DatabaseSync(dbPath);
  try {
    const u = await reg(base, 'Lost');
    assert.equal(resetCode(db, 'nobody'), null);
    const code = resetCode(db, 'lost')!;
    assert.equal((await call(base, 'GET', '/me', u.token)).status, 200, 'making a code signs nobody out');
    assert.equal((await call(base, 'POST', '/login', null, { username: 'Lost', password: PW })).status, 200, 'and leaves the password alone');
    const use = () => call(base, 'POST', '/recover', null, { username: 'Lost', recoveryCode: code, newPassword: 'a brand new password' });
    const done = await use();
    assert.equal(done.status, 200); assert.notEqual(done.data.recoveryCode, code);
    assert.equal((await use()).status, 401, 'the code works once');
    assert.equal((await call(base, 'POST', '/login', null, { username: 'Lost', password: 'a brand new password' })).status, 200);
    assert.equal((await call(base, 'GET', '/me', u.token)).status, 401, 'old devices are signed out');
    const before = db.prepare("SELECT recovery_hash h FROM users WHERE username='Lost'").get() as any;
    const piped = spawnSync(process.execPath, ['src/cli.ts', 'reset-code', 'Lost'], { env: { ...process.env, DB_PATH: dbPath }, encoding: 'utf8' });
    assert.equal(piped.status, 2); assert.equal(piped.stdout, '', 'the code never goes to a pipe or a log');
    assert.deepEqual(db.prepare("SELECT recovery_hash h FROM users WHERE username='Lost'").get(), before);
  } finally { db.close(); await app.close(); }
});
