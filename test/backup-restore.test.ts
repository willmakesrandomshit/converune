import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
import { verifyBackup, restoreBackup, encryptFile, decryptFile, offsiteCopy } from '../src/backup-tools.ts';

test('a backup taken by the server verifies, restores into a fresh path, and the restored data is usable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-'));
  const app = await createApp({ dbPath: join(dir, 'live.db'), backupDir: join(dir, 'bk'), rateLimit: false });
  const base = `http://localhost:${app.port}`;
  try {
    const a = await reg(base, 'restorer');
    await call(base, 'POST', '/communities', a.token, { name: 'Keep me', encrypted: false });
    await app.close();
    const file = join(dir, 'bk', readdirSync(join(dir, 'bk')).filter((x) => x.endsWith('.db')).sort().pop()!);
    // the startup backup predates the signup, so take a fresh one from the live file to compare against
    const db = new DatabaseSync(join(dir, 'live.db'));
    const snap = join(dir, 'snap.db'); db.exec(`VACUUM INTO '${snap}'`); db.close();
    const v = verifyBackup(snap);
    assert.equal(v.ok, true, v.problems.join(';'));
    assert.equal(v.users, 1); assert.equal(v.communities, 1);
    assert.equal(verifyBackup(file).ok, true);

    const target = join(dir, 'restored', 'converune.db');
    const r = restoreBackup(snap, target);
    assert.equal(r.movedAside, null);
    const app2 = await createApp({ dbPath: target, rateLimit: false });
    try {
      const me = await call(`http://localhost:${app2.port}`, 'GET', '/me', a.token);
      assert.equal(me.status, 200); assert.equal(me.data.user?.username ?? me.data.username, 'restorer');
    } finally { await app2.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('restore refuses corrupt or non-database files and keeps the previous database aside', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-'));
  try {
    const bad = join(dir, 'bad.db'); writeFileSync(bad, 'this is not sqlite');
    assert.equal(verifyBackup(bad).ok, false);
    assert.equal(verifyBackup(join(dir, 'missing.db')).ok, false);
    const empty = join(dir, 'empty.db'); new DatabaseSync(empty).close();
    assert.match(verifyBackup(empty).problems.join(';'), /missing table/);
    const live = join(dir, 'live.db'); const d = new DatabaseSync(live); d.exec('CREATE TABLE marker(x)'); d.close();
    assert.throws(() => restoreBackup(bad, live), /verification/);
    assert.ok(existsSync(live), 'a failed restore must not touch the live database');

    const good = join(dir, 'good.db'); const g = new DatabaseSync(good);
    g.exec("CREATE TABLE users(id); CREATE TABLE communities(id); CREATE TABLE messages(id); INSERT INTO users VALUES(1)"); g.close();
    const r = restoreBackup(good, live);
    assert.ok(r.movedAside && existsSync(r.movedAside), 'previous database is kept');
    const old = new DatabaseSync(r.movedAside!); assert.ok(old.prepare("SELECT name FROM sqlite_master WHERE name='marker'").get()); old.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('off-site copies are encrypted, round-trip, fail closed on a wrong passphrase or tampering, and are pruned', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-'));
  try {
    const src = join(dir, 'a.db'); const secret = 'SECRET-MARKER-' + 'x'.repeat(5000);
    writeFileSync(src, secret);
    const enc = join(dir, 'a.db.enc'); await encryptFile(src, enc, 'a long enough passphrase');
    assert.equal(readFileSync(enc).includes('SECRET-MARKER'), false, 'plaintext must not appear in the encrypted file');
    const out = join(dir, 'out.db'); await decryptFile(enc, out, 'a long enough passphrase');
    assert.equal(readFileSync(out, 'utf8'), secret);
    await assert.rejects(decryptFile(enc, join(dir, 'x.db'), 'a different passphrase!!'), /decryption failed/);
    assert.equal(existsSync(join(dir, 'x.db')), false);
    const bytes = readFileSync(enc); bytes[100] ^= 1; writeFileSync(join(dir, 't.enc'), bytes);
    await assert.rejects(decryptFile(join(dir, 't.enc'), join(dir, 'y.db'), 'a long enough passphrase'), /decryption failed/);
    await assert.rejects(encryptFile(src, join(dir, 'z.enc'), 'short'), /at least 12/);

    const bk = join(dir, 'bk'), off = join(dir, 'off'); const { mkdirSync } = await import('node:fs'); mkdirSync(bk);
    for (const n of ['converune-2026-01-01.db', 'converune-2026-01-02.db', 'converune-2026-01-03.db']) {
      writeFileSync(join(bk, n), n);
      assert.ok(await offsiteCopy(bk, off, 'a long enough passphrase', 2));
    }
    assert.deepEqual(readdirSync(off).sort(), ['converune-2026-01-02.db.enc', 'converune-2026-01-03.db.enc'], 'only the newest 2 are kept');
    assert.equal(await offsiteCopy(bk, off, 'a long enough passphrase', 2) !== null, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('restore refuses while a server has the database open, even when idle, and loses nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const dbPath = join(dir, 'live.db');
  const app = await createApp({ dbPath, rateLimit: false }); const base = `http://localhost:${app.port}`;
  let closed = false;
  try {
    const a = await reg(base, 'still_here');
    const snap = join(dir, 'snap.db'); const d = new DatabaseSync(dbPath); d.exec(`VACUUM INTO '${snap}'`); d.close();
    assert.throws(() => restoreBackup(snap, dbPath), /in use/);
    assert.equal((await call(base, 'GET', '/me', a.token)).status, 200);
    const later = await reg(base, 'after_refusal');
    await app.close(); closed = true;
    const r = restoreBackup(snap, dbPath);
    const old = new DatabaseSync(r.movedAside!); assert.ok(old.prepare('SELECT 1 FROM users WHERE id = ?').get(later.id), 'the set-aside copy has the newest writes'); old.close();
    assert.equal(r.verified.users, 1);
  } finally { if (!closed) await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
