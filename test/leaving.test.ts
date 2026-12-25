import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg, PW } from './helpers.ts';
test('a private chat goes when the last person in it deletes their account, and not before', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-gone-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`; try {
    const a = await reg(base, 'mara'), b = await reg(base, 'otis'), dm = await call(base, 'POST', '/dms', a.token, { usernames: ['otis'] }); assert.ok(dm.status < 300, JSON.stringify(dm.data));
    const left = () => { const d = new DatabaseSync(dbPath, { readOnly: true }); try { return Number((d.prepare("SELECT COUNT(*) AS n FROM communities WHERE kind = 'dm'").get() as any).n); } finally { d.close(); } };
    assert.equal(left(), 1); await call(base, 'DELETE', '/me', a.token, { password: PW }); assert.equal(left(), 1); assert.equal((await call(base, 'DELETE', '/me', b.token, { password: PW })).status, 200); assert.equal(left(), 0);
  } finally { await app.close(); }
});
