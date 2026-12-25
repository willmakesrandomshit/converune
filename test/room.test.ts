import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { network } from '../src/lib.ts';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
test('one home counts as one network, whatever address it uses', () => {
  assert.equal(network('203.0.113.9'), '203.0.113.9'); assert.equal(network('::ffff:203.0.113.9'), '203.0.113.9'); assert.equal(network('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64'); assert.equal(network('2001:DB8:1:2::1'), '2001:db8:1:2::/64'); assert.equal(network('2001:0db8:0001:0002::9'), '2001:db8:1:2::/64'); assert.equal(network('2001:db8::1'), '2001:db8:0:0::/64'); assert.notEqual(network('2001:db8:1:3::1'), network('2001:db8:1:2::1')); assert.equal(network('::1'), '0:0:0:0::/64');
});
test('a class of friends can join together', async () => {
  const app = await createApp({}), base = `http://localhost:${app.port}`; try { let ok = 0, last = 0; for (let i = 0; i < 61; i++) { last = (await call(base, 'POST', '/register', null, { quick: true, another: true, name: 'Pupil' })).status; if (last === 201) ok++; } assert.deepEqual([ok, last], [60, 429]); } finally { await app.close(); }
});
test('people see what their files take up, can make room, and files that were never sent go after a month', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-room-')), o = { rateLimit: false, dbPath: join(dir, 'c.db'), dataDir: dir }; let app = await createApp(o), base = `http://localhost:${app.port}`;
  const change = async (sql: string) => { await app.close(); const d = new DatabaseSync(o.dbPath); d.exec(sql); d.close(); app = await createApp(o); base = `http://localhost:${app.port}`; };
  try {
    const a = await reg(base, 'mia_m'), z = await reg(base, 'leo_l'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Gang', encrypted: false })).data, ch = c.channels[0].id; await call(base, 'POST', `/invites/${(await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code}/join`, z.token);
    const up = async (t: string, n: number) => { const r = await fetch(`${base}/api/channels/${ch}/attachments?name=notes.txt`, { method: 'POST', headers: { authorization: 'Bearer ' + t }, body: 'x'.repeat(n) }); return { status: r.status, data: await r.json() as any }; }, files = async (t: string) => (await call(base, 'GET', '/me/files', t)).data;
    const big = (await up(a.token, 5000)).data.id, small = (await up(a.token, 100)).data.id, never = (await up(a.token, 700)).data.id; const m = (await call(base, 'POST', `/channels/${ch}/messages`, a.token, { content: 'big', attachmentIds: [big] })).data; await call(base, 'POST', `/channels/${ch}/messages`, a.token, { content: 'small', attachmentIds: [small] });
    let f = await files(a.token); assert.equal(f.used, 5800); assert.deepEqual(f.files.map((x: any) => x.size), [5000, 100]); assert.equal(f.files[0].messageId, m.id); assert.deepEqual((await files(z.token)).files, [], 'only your own');
    await change(`UPDATE attachments SET size = 1073737000 WHERE id = '${big}'`); const full = await up(a.token, 5000); assert.equal(full.status, 413); assert.equal(full.data.full, true); assert.equal((await up(z.token, 5000)).status, 201, 'others are not affected');
    assert.equal((await call(base, 'DELETE', `/messages/${m.id}`, a.token)).status, 200); assert.equal((await up(a.token, 5000)).status, 201); assert.ok(existsSync(join(dir, 'uploads', never)));
    await change(`UPDATE attachments SET created_at = created_at - ${29 * 86400_000}`); assert.ok(existsSync(join(dir, 'uploads', never)), 'four weeks are not too long'); await change(`UPDATE attachments SET created_at = created_at - ${2 * 86400_000}`); f = await files(a.token); assert.deepEqual([f.used, f.files.length], [100, 1], 'what was sent stays'); await new Promise((r) => setTimeout(r, 200)); assert.ok(!existsSync(join(dir, 'uploads', never))); assert.ok(existsSync(join(dir, 'uploads', small)));
  } finally { await app.close(); }
});
