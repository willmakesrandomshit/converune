import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, listen, reg, sleep } from './helpers.ts';
// @ts-ignore: browser code, plain JavaScript
import { squeeze, unsqueeze } from '../public/assets/relay.js';

test('squeezed speech comes back close to what was said', () => {
  const pcm = Float32Array.from({ length: 640 }, (_, i) => Math.sin(i / 9) * [.9, .1, .01][i % 3]), b = squeeze(pcm, true), back = unsqueeze(b);
  assert.equal(b.length, 641); assert.equal(b[0], 1); assert.equal(squeeze(pcm, false)[0], 0); pcm.forEach((v, i) => assert.ok(Math.abs(v - back[i]) < .001 + Math.abs(v) * .05, `${v} ${back[i]}`)); assert.deepEqual([...unsqueeze(squeeze(new Float32Array([0, 1, -1]), false))].map((x) => Math.round(x * 10) / 10), [0, 1, -1]);
});
const bytes = (id: string) => Buffer.from(id.replaceAll('-', ''), 'hex'), piece = (to: string, n = 100) => Buffer.concat([bytes(to), Buffer.alloc(n, 7)]);
async function setup(extra: any = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cv-voice-')), dbPath = join(dir, 'c.db'), app = await createApp({ rateLimit: false, dbPath, dataDir: dir, voiceGrace: 600, ...extra }), base = `http://localhost:${app.port}`;
  const [a, b, c] = [await reg(base, 'maya'), await reg(base, 'otis'), await reg(base, 'wren')], comm = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data, code = (await call(base, 'POST', `/communities/${comm.id}/invites`, a.token, {})).data.code;
  for (const u of [b, c]) await call(base, 'POST', `/invites/${code}/join`, u.token);
  const ch = (await call(base, 'POST', `/communities/${comm.id}/channels`, a.token, { name: 'lounge', kind: 'voice' })).data.id;
  const sock = async (u: any) => { const w = listen(app.port, u.token), got: Buffer[] = []; w.ws.removeAllListeners('message'); w.ws.on('message', (d, bin) => { if (bin) got.push(d as Buffer); else w.events.push(JSON.parse(d.toString())); }); await w.waitFor((e) => e.type === 'ready'); return Object.assign(w, { got }); };
  return { app, base, dbPath, dir, a, b, c, comm, ch, sock, close: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('speech is passed only between people in the same call, and says who it is really from', async () => {
  const t = await setup();
  try {
    const A = await t.sock(t.a), B = await t.sock(t.b), C = await t.sock(t.c);
    A.send({ type: 'voice.join', channelId: t.ch }); B.send({ type: 'voice.join', channelId: t.ch }); await B.waitFor((e) => e.type === 'voice.peers');
    A.ws.send(piece(t.b.id)); C.ws.send(piece(t.b.id)); A.ws.send(piece(t.c.id)); A.ws.send(piece(t.a.id)); A.ws.send(piece(t.b.id, 5)); A.ws.send(piece(t.b.id, 3000)); await sleep(200);
    assert.equal(B.got.length, 1); assert.deepEqual(B.got[0].subarray(0, 16), bytes(t.a.id)); assert.equal(C.got.length, 0); assert.equal(A.got.length, 0); assert.equal(C.closed(), 0, 'an ignored piece is not an error');
    A.send({ type: 'ping' }); await A.waitFor((e) => e.type === 'pong');
  } finally { await t.close(); }
});

test('a dropped connection keeps its place for a moment; signing out, leaving or another device does not', async () => {
  const t = await setup(), users = async () => { const c = (await call(t.base, 'GET', '/communities', t.a.token)).data.communities.find((x: any) => x.id === t.comm.id); return c.channels.find((x: any) => x.id === t.ch).voiceUsers ?? []; };
  try {
    const A = await t.sock(t.a); A.send({ type: 'voice.join', channelId: t.ch }); let B = await t.sock(t.b); B.send({ type: 'voice.join', channelId: t.ch }); await B.waitFor((e) => e.type === 'voice.peers'); B.send({ type: 'voice.media', muted: true }); await sleep(100);
    const states = () => A.events.filter((e) => e.type === 'voice.state').length, n = states();
    B.ws.terminate(); await sleep(150); assert.equal((await users()).length, 2); assert.equal(states(), n, 'nobody is told');
    B = await t.sock(t.b); B.send({ type: 'voice.join', channelId: t.ch, resume: true }); assert.deepEqual((await B.waitFor((e) => e.type === 'voice.peers')).peers, [t.a.id]); A.ws.send(piece(t.b.id)); await sleep(800); assert.equal(B.got.length, 1); assert.equal((await users()).length, 2, 'the old timer is gone');
    assert.deepEqual(A.events.filter((e) => e.type === 'voice.state').at(-1).media[t.b.id].muted, true, 'still muted');
    B.ws.terminate(); await A.waitFor((e) => e.type === 'voice.state' && !e.users.includes(t.b.id) && A.events.indexOf(e) > n, 3000).catch(() => {}); await sleep(800); assert.deepEqual(await users(), [t.a.id], 'gone for good after the wait');
    B = await t.sock(t.b); B.send({ type: 'voice.join', channelId: t.ch }); await B.waitFor((e) => e.type === 'voice.peers'); B.ws.terminate(); await sleep(100); await call(t.base, 'POST', '/logout', t.b.token); await sleep(100); assert.deepEqual(await users(), [t.a.id], 'signed out means out at once');
    const other = (await call(t.base, 'POST', '/login', null, { username: 'maya', password: 'correct-horse-battery' })).data; A.ws.terminate(); await sleep(100); const A2 = await t.sock(other); A2.send({ type: 'voice.join', channelId: t.ch, resume: true }); await A2.waitFor((e) => e.type === 'voice.peers'); assert.deepEqual(await users(), [t.a.id]);
  } finally { await t.close(); }
});

test('Cloudflare relay: checked before it is saved, never read back, and only short-lived sign-ins reach browsers', async () => {
  const id = 'a'.repeat(32), token = 'fake-turn-token-for-tests', asked: any[] = [];
  const cf = createServer(async (q, r) => { let b = ''; for await (const x of q) b += x; asked.push([q.url, JSON.parse(b)]); const ok = q.headers.authorization === 'Bearer ' + token; r.writeHead(ok ? 201 : 401, { 'content-type': 'application/json' }); r.end(ok ? JSON.stringify({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }, { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp', 'javascript:x'], username: 'u1', credential: 'c1' }] }) : '{}'); });
  await new Promise<void>((d) => cf.listen(0, '127.0.0.1', d)); const t = await setup({ turnBase: `http://127.0.0.1:${(cf.address() as AddressInfo).port}` });
  try {
    const d = new DatabaseSync(t.dbPath); d.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(t.a.id); d.close();
    assert.equal((await call(t.base, 'GET', '/voice/ice', t.b.token)).data.iceServers.length, 1); assert.equal((await call(t.base, 'GET', '/voice/ice')).status, 401); assert.equal((await call(t.base, 'PUT', '/admin/turn', t.b.token, { id, token })).status, 404);
    assert.equal((await call(t.base, 'PUT', '/admin/turn', t.a.token, { id: 'nope', token })).status, 400); assert.equal((await call(t.base, 'PUT', '/admin/turn', t.a.token, { id, token: token + '-wrong' })).status, 422); assert.deepEqual((await call(t.base, 'GET', '/admin/turn', t.a.token)).data, { set: false, usedGb: 0, capGb: 500 });
    assert.equal((await call(t.base, 'PUT', '/admin/turn', t.a.token, { id, token })).status, 200); assert.equal(statSync(join(t.dir, 'turn.json')).mode & 0o777, 0o600); assert.ok(readFileSync(join(t.dir, 'turn.json'), 'utf8').includes(token));
    const got = (await call(t.base, 'GET', '/voice/ice', t.b.token)).data.iceServers; assert.deepEqual(got[1], { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'u1', credential: 'c1' }); assert.ok(!JSON.stringify(got).includes(token)); assert.ok(asked.at(-1)[1].ttl <= 6 * 3600);
    cf.closeAllConnections(); cf.close(); assert.equal((await call(t.base, 'GET', '/voice/ice', t.b.token)).data.iceServers.length, 1, 'calls still start when Cloudflare does not answer');
    assert.equal((await call(t.base, 'DELETE', '/admin/turn', t.a.token)).status, 200); assert.deepEqual((await call(t.base, 'GET', '/admin/turn', t.a.token)).data, { set: false, usedGb: 0, capGb: 500 });
  } finally { cf.close(); await t.close(); }
});
