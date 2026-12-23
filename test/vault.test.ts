import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, PW, reg } from './helpers.ts';
import { e2eeClient } from './e2ee-helpers.ts';
// @ts-ignore plain JS modules shared with the browser
import { Vault, splitPassword } from '../public/assets/vault.js';
// @ts-ignore
import { memoryStore, sanitizePayload } from '../client/e2ee.js';

const start = async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-vault-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath });
  return { app, dbPath, base: `http://localhost:${app.port}` };
};
const vaultFor = (base: string, u: { token: string; id: string }) => new Vault({
  userId: u.id, store: memoryStore(),
  api: async (m: string, p: string, b?: unknown) => { const r = await call(base, m, p, u.token, b); if (r.status >= 400) throw Object.assign(new Error(r.data.error), { status: r.status }); return r.data; },
}) as any;

test('the server never needs the password itself; accounts from before are moved over once', async () => {
  const s = await start();
  try {
    const { auth } = await splitPassword('Maya', PW), login = (username: string, password: string) => call(s.base, 'POST', '/login', null, { username, password });
    assert.match(auth, /^d1:[\w-]{43}$/);
    assert.equal((await call(s.base, 'POST', '/register', null, { username: 'Maya', password: auth })).status, 201);
    assert.equal((await login('Maya', auth)).status, 200);
    assert.equal((await login('Maya', PW)).status, 200, 'API clients may send the password');
    assert.equal((await login('Maya', 'wrong-password-1')).status, 401);
    assert.equal((await login('Maya', (await splitPassword('someone', PW)).auth)).status, 401);
    const db = new DatabaseSync(s.dbPath), salt = randomBytes(16);
    db.prepare("UPDATE users SET pw_hash = ? WHERE username = 'Maya'").run(`scrypt$${salt.toString('base64')}$${scryptSync(PW, salt, 64).toString('base64')}`);
    const first = await login('Maya', auth);
    assert.equal(first.status, 401); assert.equal(first.data.legacy, true);
    assert.equal((await login('Maya', PW)).status, 200);
    assert.match(db.prepare("SELECT pw_hash AS h FROM users WHERE username = 'Maya'").get()!.h as string, /^scrypt2\$/);
    db.close();
    assert.equal((await login('Maya', auth)).status, 200);
  } finally { await s.app.close(); }
});

test('saved messages open with the password on a new device, and with nothing else', async () => {
  const s = await start();
  try {
    const a = await reg(s.base, 'maya'), b = await reg(s.base, 'sam'), A = await e2eeClient(s.base, a), B = await e2eeClient(s.base, b);
    const dm = (await call(s.base, 'POST', '/dms', a.token, { usernames: ['sam'] })).data;
    await A.c.setupGroup(dm); await B.c.syncWelcomes();
    const m = await A.c.send(dm.id, dm.channelId, { t: 'm', text: 'the lighthouse at nine' }), other = await A.c.send(dm.id, dm.channelId, { t: 'm', text: 'never mind' });
    const { key } = await splitPassword('maya', PW), one = vaultFor(s.base, a);
    assert.equal(await one.open({ password: key, recovery: a.recovery }), true);
    await one.fill([['pt:' + m.id, { t: 'm', text: 'the lighthouse at nine', _mine: true }], ['pt:' + other.id, { t: 'm', text: 'never mind' }], ['pt:made-up', { t: 'm', text: 'x' }]]);
    for (const f of [s.dbPath, s.dbPath + '-wal']) assert.equal(readFileSync(f).includes('lighthouse'), false, 'nothing readable on disk');

    const fresh = vaultFor(s.base, a);
    assert.equal(await fresh.open({ password: (await splitPassword('maya', 'another-password')).key }), false);
    assert.equal(await fresh.fetch([m.id], sanitizePayload), 0);
    assert.equal(await fresh.open({ password: key }), true);
    assert.equal(await fresh.fetch([m.id, 'made-up'], sanitizePayload), 1);
    assert.equal((await fresh.store.get('pt:' + m.id)).text, 'the lighthouse at nine');

    const byCode = vaultFor(s.base, a); assert.equal(await byCode.open({ recovery: a.recovery }), true);
    const scanned = vaultFor(s.base, a); await scanned.accept(one.share()); assert.ok(scanned.key);
    const next = (await splitPassword('maya', 'a-new-password')).key;
    await byCode.relock({ password: next });
    assert.equal(await vaultFor(s.base, a).open({ password: next }), true);
    assert.equal(await vaultFor(s.base, a).open({ password: key }), false);

    // rows swapped on the server are noticed, and other people have nothing
    const db = new DatabaseSync(s.dbPath);
    db.prepare('UPDATE vault_items SET data = (SELECT data FROM vault_items WHERE message_id = ?) WHERE message_id = ?').run(other.id, m.id);
    db.close();
    const wary = vaultFor(s.base, a); await wary.open({ password: next });
    assert.equal(await wary.fetch([m.id], sanitizePayload), 0);
    const sam = vaultFor(s.base, b); await sam.open({ password: (await splitPassword('sam', PW)).key });
    assert.equal(await sam.fetch([m.id, other.id], sanitizePayload), 0);
  } finally { await s.app.close(); }
});

test('an old conversation whose first device is gone starts again by itself, for everybody', async () => {
  const s = await start();
  try {
    const a = await reg(s.base, 'maya'), b = await reg(s.base, 'sam'), A = await e2eeClient(s.base, a), B = await e2eeClient(s.base, b);
    const dm = (await call(s.base, 'POST', '/dms', a.token, { usernames: ['sam'] })).data;
    await A.c.setupGroup(dm); await B.c.syncWelcomes();
    const old = await A.c.send(dm.id, dm.channelId, { t: 'm', text: 'old' }); await B.c.decrypt(dm.id, old);
    const db = new DatabaseSync(s.dbPath);
    db.prepare('UPDATE mls_info SET epoch = -1').run(); // as it was before devices could let themselves in
    db.close();
    const phone = await e2eeClient(s.base, a), tablet = await e2eeClient(s.base, a);
    assert.deepEqual(await Promise.all([phone.c.joinSelf(dm.id), tablet.c.joinSelf(dm.id)]), [true, true]);
    const hi = await phone.c.send(dm.id, dm.channelId, { t: 'm', text: 'hello again' });
    for (const c of [A, B, tablet]) { await c.c.syncWelcomes(); await c.c.syncDm(dm.id); assert.equal((await c.c.decrypt(dm.id, hi)).text, 'hello again'); }
    const re = await B.c.send(dm.id, dm.channelId, { t: 'm', text: 'welcome back' });
    for (const c of [A, phone, tablet]) { await c.c.syncDm(dm.id); assert.equal((await c.c.decrypt(dm.id, re)).text, 'welcome back'); }
    assert.equal((await B.store.get('pt:' + old.id)).text, 'old', 'nobody loses what they could read');
    const eve = await reg(s.base, 'eve'), E = await e2eeClient(s.base, eve);
    assert.equal(await E.c.joinSelf(dm.id), false);
  } finally { await s.app.close(); }
});
