import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, listen, reg } from './helpers.ts';
// @ts-ignore: browser code
import { COMMUNITY_BADGES as DRAWN } from '../public/assets/badges.js';
import { COMMUNITY_BADGES } from '../src/badges.ts';
const setup = async (more: any = {}) => { const dir = mkdtempSync(join(tmpdir(), 'cv-cb-')), dbPath = join(dir, 'c.db'), app = await createApp({ rateLimit: false, dbPath, dataDir: dir, ...more }), base = `http://localhost:${app.port}`;
  const sql = (q: string, ...p: any[]) => { const d = new DatabaseSync(dbPath); d.exec('PRAGMA busy_timeout=5000'); try { return d.prepare(q).all(...p) as any[]; } finally { d.close(); } }; return { app, base, dir, sql, close: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } }; };

test('community badges: asking, what is needed, deciding, showing, and losing them', async () => {
  const t = await setup(); try {
    for (const b of COMMUNITY_BADGES) assert.ok(DRAWN[b]?.[0] && DRAWN[b][6], b);
    const [boss, owner, m1] = await Promise.all(['boss', 'owner_o', 'member_m'].map((n) => reg(t.base, n))) as any[]; t.sql("UPDATE users SET is_admin = 1 WHERE username = 'boss'");
    const c = (await call(t.base, 'POST', '/communities', owner.token, { name: 'Trainspotters', encrypted: false })).data, url = `/communities/${c.id}/badge`, code = (await call(t.base, 'POST', `/communities/${c.id}/invites`, owner.token, {})).data.code; await call(t.base, 'POST', `/invites/${code}/join`, m1.token);
    const ask = (kind: string, more: any = {}) => call(t.base, 'POST', url, owner.token, { kind, about: 'The home of my channel about old trains.', links: ['https://example.com/me'], ...more });
    assert.equal((await call(t.base, 'GET', url, m1.token)).status, 403, 'only the owner'); let v = (await call(t.base, 'GET', url, owner.token)).data; assert.equal(v.badge, null); assert.equal(v.needs.verified.length, 2); assert.equal(v.needs.partner.length, 6); assert.equal((await ask('verified')).status, 403);
    t.sql("UPDATE users SET email = 'o@example.com' WHERE username = 'owner_o'"); t.sql('UPDATE communities SET created_at = created_at - 864000000 WHERE id = ?', c.id);
    assert.equal((await ask('verified', { links: [] })).status, 400); assert.equal((await ask('verified', { links: ['http://example.com'] })).status, 400); assert.equal((await ask('nonsense')).status, 400); assert.equal((await ask('verified')).status, 201); assert.equal((await ask('verified')).status, 409, 'one at a time');
    assert.equal((await call(t.base, 'GET', '/admin/community-badges', owner.token)).status, 404); const q = (await call(t.base, 'GET', '/admin/community-badges', boss.token)).data.requests; assert.deepEqual([q.length, q[0].name, q[0].owner, q[0].members], [1, 'Trainspotters', 'owner_o', 2]);
    const w = listen(t.app.port, m1.token); await w.waitFor((e: any) => e.type === 'ready'); assert.equal((await call(t.base, 'POST', '/admin/community-badges/requests/' + q[0].id, owner.token, { approve: true })).status, 404); assert.equal((await call(t.base, 'POST', '/admin/community-badges/requests/' + q[0].id, boss.token, { approve: true })).status, 200); await w.waitFor((e: any) => e.type === 'layout'); w.ws.close();
    assert.equal((await call(t.base, 'GET', '/communities', m1.token)).data.communities[0].badge, 'verified'); assert.equal((await call(t.base, 'GET', '/invites/' + code)).data.badge, 'verified');
    assert.equal((await call(t.base, 'PATCH', '/communities/' + c.id, owner.token, { name: 'Bank Support' })).status, 409, 'a checked name stays'); assert.equal((await call(t.base, 'PATCH', '/communities/' + c.id, owner.token, { name: 'Trainspotters', description: 'Old trains' })).status, 200);
    // partner: a real, active community
    for (let i = 0; i < 9; i++) { const p = await reg(t.base, 'person_' + i); await call(t.base, 'POST', `/invites/${code}/join`, p.token); if (i < 5) assert.equal((await call(t.base, 'POST', `/channels/${c.channels[0].id}/messages`, p.token, { content: 'hello' })).status, 201); }
    v = (await call(t.base, 'GET', url, owner.token)).data; assert.deepEqual(v.needs.partner, ['Community rules, set under Manage']); t.sql("UPDATE communities SET rules = 'Be kind' WHERE id = ?", c.id); assert.equal((await ask('partner', { links: [] })).status, 201);
    const p = (await call(t.base, 'GET', '/admin/community-badges', boss.token)).data.requests[0]; await call(t.base, 'POST', '/admin/community-badges/requests/' + p.id, boss.token, { approve: false, note: 'Soon!' }); v = (await call(t.base, 'GET', url, owner.token)).data; assert.equal(v.badge, 'verified', 'being declined costs nothing'); assert.equal(v.request.note, 'Soon!'); assert.match(v.needs.partner[0], /apply again/);
    // by hand, first in Discover, given up, taken away, and gone with the owner
    assert.equal((await call(t.base, 'POST', '/admin/community-badges', boss.token, { invite: 'https://x.example/i/' + code, badge: 'partner' })).data.name, 'Trainspotters'); assert.equal((await call(t.base, 'POST', '/admin/community-badges', boss.token, { invite: 'nope', badge: 'partner' })).status, 404); assert.equal((await call(t.base, 'POST', '/admin/community-badges', boss.token, { invite: code, badge: 'gold' })).status, 400);
    await call(t.base, 'PATCH', '/communities/' + c.id, owner.token, { public: true }); assert.equal((await call(t.base, 'GET', '/discover', boss.token)).data.communities[0].badge, 'partner');
    assert.equal((await call(t.base, 'DELETE', url, owner.token)).status, 200); assert.equal((await call(t.base, 'GET', url, owner.token)).data.badge, null); assert.equal((await call(t.base, 'PATCH', '/communities/' + c.id, owner.token, { name: 'Trains' })).status, 200);
    await call(t.base, 'POST', '/admin/community-badges', boss.token, { communityId: c.id, badge: 'verified' }); assert.equal((await call(t.base, 'POST', `/communities/${c.id}/transfer`, owner.token, { userId: m1.id })).status, 200); assert.equal((await call(t.base, 'GET', url, m1.token)).data.badge, null, 'a new owner starts without it');
    t.sql("INSERT OR REPLACE INTO kv (k, v) VALUES ('official', ?)", c.id); assert.equal((await call(t.base, 'GET', '/communities', m1.token)).data.communities[0].badge, 'verified', 'the official one always has it');
  } finally { await t.close(); }
});

test('the call relay stops by itself long before it could cost anything, and comes back next month', async () => {
  const cf = createServer((q, r) => { q.resume(); r.writeHead(201, { 'content-type': 'application/json' }); r.end(JSON.stringify({ iceServers: [{ urls: ['turn:turn.example.com:3478?transport=udp'], username: 'u', credential: 'c' }] })); }); await new Promise<void>((d) => cf.listen(0, '127.0.0.1', d));
  const dir = mkdtempSync(join(tmpdir(), 'cv-cap-')); writeFileSync(join(dir, 'turn.json'), JSON.stringify({ id: 'a'.repeat(32), token: 'fake-turn-token-for-tests' }), { mode: 0o600 });
  const t = await setup({ dataDir: dir, turnBase: `http://127.0.0.1:${(cf.address() as AddressInfo).port}`, turnCapGb: 0.001, turnTick: 100 }); try {
    const a = await reg(t.base, 'maya_m'), b = await reg(t.base, 'otis_o'), c = (await call(t.base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data, ch = (await call(t.base, 'POST', `/communities/${c.id}/channels`, a.token, { name: 'v', kind: 'voice' })).data; await call(t.base, 'POST', `/invites/${(await call(t.base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code}/join`, b.token);
    const relay = async () => (await call(t.base, 'GET', '/voice/ice', a.token)).data.iceServers.some((s: any) => String(s.urls).startsWith('turn:')); assert.equal(await relay(), true);
    const A = listen(t.app.port, a.token), B = listen(t.app.port, b.token); for (const w of [A, B]) { await w.waitFor((e: any) => e.type === 'ready'); w.ws.send(JSON.stringify({ type: 'voice.join', channelId: ch.id })); await w.waitFor((e: any) => e.type === 'voice.peers'); }
    A.ws.send(JSON.stringify({ type: 'voice.media', camera: true, screen: true })); for (let i = 0; i < 80 && await relay(); i++) await new Promise((d) => setTimeout(d, 100)); assert.equal(await relay(), false, 'no more relay once the share is used');
    const row = t.sql("SELECT k, v FROM kv WHERE k LIKE 'turn:%'")[0]; assert.ok(Number(row.v) >= 1e6 && Number(row.v) < 3e6, row.v); t.sql("UPDATE kv SET k = 'turn:2020-01' WHERE k = ?", row.k); A.ws.close(); B.ws.close(); assert.equal(await relay(), true, 'a new month');
  } finally { await t.close(); cf.close(); rmSync(dir, { recursive: true, force: true }); }
});
