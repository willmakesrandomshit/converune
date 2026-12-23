import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, listen, reg, PNG } from './helpers.ts';

test('disappearing messages are really gone, files included, and newer ones stay', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-gone-')), dbPath = join(dir, 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`;
  try {
    const a = await reg(base, 'maya'), b = await reg(base, 'sam'), c = (await call(base, 'POST', '/communities', a.token, { name: 'X', encrypted: false })).data, ch = c.channels[0].id;
    const file = await (await fetch(`${base}/api/channels/${ch}/attachments?name=x.png`, { method: 'POST', headers: { authorization: 'Bearer ' + a.token, 'content-type': 'image/png' }, body: PNG })).json() as any;
    const old = (await call(base, 'POST', `/channels/${ch}/messages`, a.token, { content: 'secret plan', attachmentIds: [file.id] })).data;
    await call(base, 'POST', `/channels/${ch}/messages`, a.token, { content: 'recent' });
    const db = new DatabaseSync(dbPath); db.prepare('UPDATE messages SET created_at = created_at - 7200000 WHERE id = ?').run(old.id);
    const live = listen(app.port, a.token); await live.waitFor((e) => e.type === 'ready');
    for (const bad of [2, -1, '1', null]) assert.equal((await call(base, 'PATCH', `/channels/${ch}`, a.token, { expireHours: bad })).status, 400);
    assert.equal((await call(base, 'PATCH', `/channels/${ch}`, b.token, { expireHours: 1 })).status, 404);
    assert.equal((await call(base, 'PATCH', `/channels/${ch}`, a.token, { expireHours: 1 })).data.expireHours, 1);
    await live.waitFor((e) => e.type === 'channel.expire' && e.channelId === ch); live.ws.close();
    assert.deepEqual((await call(base, 'GET', `/channels/${ch}/messages`, a.token)).data.messages.map((m: any) => m.content), ['recent']);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM messages WHERE content LIKE '%secret%'").get()!.n, 0);
    assert.equal((await fetch(`${base}/api/files/${file.id}`, { headers: { authorization: 'Bearer ' + a.token } })).status, 404); db.close();
    const dm = (await call(base, 'POST', '/dms', a.token, { usernames: ['sam'] })).data;
    assert.equal((await call(base, 'PUT', `/dms/${dm.id}/expiry`, b.token, { hours: 24 })).status, 200);
    assert.equal((await call(base, 'GET', '/dms', a.token)).data.dms[0].expireHours, 24);
    const c2 = await reg(base, 'eve'); assert.equal((await call(base, 'PUT', `/dms/${dm.id}/expiry`, c2.token, { hours: 0 })).status, 404);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('opening the account on another device: one use, nothing without the code', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
  try {
    const a = await reg(base, 'maya'); assert.equal((await call(base, 'POST', '/me/device-links', null)).status, 401);
    const first = (await call(base, 'POST', '/me/device-links', a.token)).data.code, code = (await call(base, 'POST', '/me/device-links', a.token)).data.code;
    assert.equal((await call(base, 'POST', '/device-links/' + first, null)).status, 404, 'a newer code replaces the old one');
    assert.deepEqual((await call(base, 'GET', '/device-links/' + code, null)).data, { username: 'maya' });
    const d = await call(base, 'POST', '/device-links/' + code, null); assert.equal(d.status, 201);
    assert.equal((await call(base, 'GET', '/me', d.data.token)).data.user.id, a.id);
    assert.equal((await call(base, 'POST', '/device-links/' + code, null)).status, 404); assert.equal((await call(base, 'GET', '/device-links/nope', null)).status, 404);
  } finally { await app.close(); }
});

test('reminders come back at their time, only to the person who asked', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
  try {
    const a = await reg(base, 'maya'), b = await reg(base, 'sam'), c = (await call(base, 'POST', '/communities', a.token, { name: 'X', encrypted: false })).data, ch = c.channels[0].id;
    const m = (await call(base, 'POST', `/channels/${ch}/messages`, a.token, { content: 'buy milk' })).data;
    assert.equal((await call(base, 'POST', `/messages/${m.id}/reminder`, b.token, { minutes: 5 })).status, 404);
    for (const minutes of [0, 1.5, '5', 1e9]) assert.equal((await call(base, 'POST', `/messages/${m.id}/reminder`, a.token, { minutes })).status, 400);
    const r = (await call(base, 'POST', `/messages/${m.id}/reminder`, a.token, { minutes: 5 })).data; await call(base, 'POST', `/messages/${m.id}/reminder`, a.token, { minutes: 1 });
    const list = (await call(base, 'GET', '/reminders', a.token)).data.reminders; assert.equal(list.length, 1, 'asking again moves it'); assert.notEqual(list[0].id, r.id); assert.equal(list[0].due, false); assert.equal(list[0].channelId, ch);
    assert.equal((await call(base, 'GET', '/reminders', b.token)).data.reminders.length, 0); await call(base, 'DELETE', '/reminders/' + list[0].id, b.token); assert.equal((await call(base, 'GET', '/reminders', a.token)).data.reminders.length, 1);
    await call(base, 'DELETE', '/reminders/' + list[0].id, a.token); assert.equal((await call(base, 'GET', '/reminders', a.token)).data.reminders.length, 0);
  } finally { await app.close(); }
});
