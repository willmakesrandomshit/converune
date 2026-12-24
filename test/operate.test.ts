// For the people who run a server: settings that are checked before the start, a whole backup and its return, readiness, and what is switched on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { readConfig } from '../src/config.ts';
import { backupSet, restoreSet, verifySet } from '../src/backup-tools.ts';
import { call, reg, PNG } from './helpers.ts';

test('settings: the usual ones pass, mistakes stop the start, and no value is repeated', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); try {
    const good = readConfig({ DATA_DIR: dir, PUBLIC_URL: 'https://chat.example.org', MOVED_FROM: 'https://example.org/chat', TRUST_PROXY: '1', PORT: '8790' }); assert.deepEqual([good.problems, good.advice], [[], []]); assert.equal(good.options.port, 8790); assert.equal(good.options.trustProxy, true); assert.equal(good.options.registration, 'open');
    assert.deepEqual(readConfig({}).problems, []); assert.equal(readConfig({ DATA_DIR: dir, REGISTRATION: 'closed' }).options.registration, 'closed');
    for (const [env, says] of [[{ PORT: 'http' }, /PORT/], [{ PORT: '70000' }, /PORT/], [{ REGISTRATION: 'close' }, /REGISTRATION/], [{ ICE_SERVERS: 'turn:secret-word' }, /ICE_SERVERS/], [{ ICE_SERVERS: '[{}]' }, /ICE_SERVERS/], [{ PUBLIC_URL: 'chat.example.org' }, /PUBLIC_URL/], [{ PASSKEY_ORIGIN: 'https://a.org/x' }, /PASSKEY_ORIGIN/], [{ MOVED_FROM: 'https://a.org/x' }, /MOVED_FROM/], [{ OFFSITE_DIR: '/x' }, /OFFSITE/], [{ OFFSITE_DIR: '/x', OFFSITE_PASSPHRASE: 'secret-word' }, /12 characters/], [{ BASE_PATH: 'chat' }, /BASE_PATH/], [{ UPLOAD_BACKEND: 's3' }, /UPLOAD_BACKEND/]] as const) {
      const r = readConfig({ DATA_DIR: dir, ...env }); assert.equal(r.problems.length, 1, JSON.stringify(env)); assert.match(r.problems[0]!, says); assert.ok(!JSON.stringify([r.problems, r.advice]).includes('secret-word')); }
    assert.match(readConfig({ DATA_DIR: dir, REGISTRATIONS: 'closed' }).advice.join(), /REGISTRATIONS is not a setting/);
    const run = spawnSync(process.execPath, ['src/main.ts'], { env: { PATH: process.env.PATH, DATA_DIR: join(dir, 'new'), REGISTRATION: 'nope' }, encoding: 'utf8', timeout: 20_000 }); assert.equal(run.status, 78); assert.match(run.stderr, /REGISTRATION must be open or closed/); assert.ok(!existsSync(join(dir, 'new')), 'nothing was made');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a whole backup, taken while running, comes back in an empty place with its files; damage is noticed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')), data = join(dir, 'data'), db = join(data, 'converune.db'), set = join(dir, 'set'); mkdirSync(data); let app = await createApp({ dbPath: db, dataDir: data, rateLimit: false });
  try {
    let base = `http://localhost:${app.port}`; const a = await reg(base, 'keeper_k'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Kept', encrypted: false })).data, ch = c.channels[0].id;
    const up = async (b: string) => { const r = await fetch(`${b}/api/channels/${ch}/attachments?name=dot.png`, { method: 'POST', headers: { authorization: `Bearer ${a.token}` }, body: PNG }); assert.equal(r.status, 201); return (await r.json() as any).id as string; };
    const file = await up(base), sent = (await call(base, 'POST', `/channels/${ch}/messages`, a.token, { content: 'look', attachmentIds: [file] })).data, before = Buffer.from(await (await fetch(`${base}/api/files/${file}`, { headers: { authorization: `Bearer ${a.token}` } })).arrayBuffer());
    const made = await backupSet(db, data, set); assert.deepEqual([made.ok, made.users >= 1, made.files, made.alreadyMissing], [true, true, 1, 0]); await assert.rejects(backupSet(db, data, set), /already exists/); await assert.rejects(restoreSet(set, db, data), /in use/);
    await app.close();

    const clean = join(dir, 'elsewhere'), out = execFileSync(process.execPath, ['src/ops.ts', 'restore', set], { env: { PATH: process.env.PATH, DATA_DIR: clean }, encoding: 'utf8' }); assert.match(out, /1 files/); app = await createApp({ dbPath: join(clean, 'converune.db'), dataDir: clean, rateLimit: false }); base = `http://localhost:${app.port}`;
    assert.equal((await call(base, 'GET', `/channels/${ch}/messages`, a.token)).data.messages.find((m: any) => m.id === sent.id).attachments[0].id, file, 'still signed in, message and file'); const again = Buffer.from(await (await fetch(`${base}/api/files/${file}`, { headers: { authorization: `Bearer ${a.token}` } })).arrayBuffer()); assert.deepEqual(again, before);
    const later = await up(base); await app.close(); const r = await restoreSet(set, join(clean, 'converune.db'), clean); assert.equal(r.movedAside.length, 2, 'what was there is kept'); assert.ok(existsSync(join(r.movedAside[1]!, later))); assert.deepEqual(readdirSync(join(clean, 'uploads')), [file]);

    writeFileSync(join(set, 'uploads', file), 'x'); assert.match((await verifySet(set)).problems.join(), /damaged/); await assert.rejects(restoreSet(set, join(dir, 'third', 'converune.db'), join(dir, 'third')), /failed verification/); assert.ok(!existsSync(join(dir, 'third', 'converune.db')));
    rmSync(join(set, 'uploads', file)); assert.match((await verifySet(set)).problems.join(), /is missing/);
  } finally { await (async () => app.close())().catch(() => {}); rmSync(dir, { recursive: true, force: true }); }
});

test('readiness says what is failing, and only admins see what is switched on, without secrets', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')), db = join(dir, 'converune.db'), app = await createApp({ dbPath: db, dataDir: dir, backupDir: join(dir, 'backups'), gifKey: 'sekrit0123456789abcd', rateLimit: false }), base = `http://localhost:${app.port}`;
  try {
    const ready = async () => { const r = await fetch(base + '/readyz'); return [r.status, await r.json()] as const; }; assert.deepEqual(await ready(), [200, { ready: true, failing: [] }]);
    const a = await reg(base, 'boss_b'), b = await reg(base, 'guest_g'); const d = new DatabaseSync(db); d.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(a.id);
    assert.equal((await call(base, 'GET', '/admin/capabilities', b.token)).status, 404); const got = (await call(base, 'GET', '/admin/capabilities', a.token)).data, item = (n: string) => got.items.find((x: any) => x.name === n); assert.equal(item('GIFs').state, 'on'); assert.equal(item('Passkeys').state, 'off'); assert.equal(item('Backups elsewhere').state, 'warn'); assert.ok(!JSON.stringify(got).includes('sekrit') && !JSON.stringify(got).includes(dir));
    d.exec('BEGIN IMMEDIATE'); const [status, body] = await ready(); assert.equal(status, 503); assert.deepEqual((body as any).failing, ['database']); d.exec('ROLLBACK'); d.close(); assert.equal((await ready())[0], 200); assert.equal((await fetch(base + '/healthz')).status, 200);
    rmSync(join(dir, 'uploads'), { recursive: true }); assert.deepEqual(((await ready())[1] as any).failing, ['uploads']);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
