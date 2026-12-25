import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg, listen, sleep } from './helpers.ts';

/** A socket that only carries pictures. */
function pictures(port: number, token: string, channelId: string) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`), got: Buffer[] = [], said: any[] = []; let code = 0;
  ws.on('message', (d, binary) => { if (binary) got.push(d as Buffer); else said.push(JSON.parse(d.toString())); });
  ws.on('close', (c) => { code = c; });
  ws.on('open', () => ws.send(JSON.stringify({ type: 'pictures', token, channelId })));
  return { ws, got, said, closed: () => code };
}
const to = (id: string, body = 'sealed-bytes-the-server-cannot-read') => Buffer.concat([Buffer.from(id.replaceAll('-', ''), 'hex'), Buffer.alloc(8, 1), Buffer.from(body.padEnd(40, '.'))]);
const until = async (f: () => unknown) => { for (let i = 0; i < 200; i++) { if (f()) return; await sleep(10); } throw new Error('timed out'); };

async function room(opts: object = {}, kind = 'voice') {
  const app = await createApp({ rateLimit: false, ...opts }), base = `http://localhost:${app.port}`;
  const a = await reg(base, 'maya'), b = await reg(base, 'otis'), out = await reg(base, 'nosy');
  const c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data;
  const ch = (await call(base, 'POST', `/communities/${c.id}/channels`, a.token, { name: 'Lounge', kind })).data;
  const code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
  for (const u of [b, out]) await call(base, 'POST', `/invites/${code}/join`, u.token);
  const join = async (u: any) => { const l = listen(app.port, u.token); await l.waitFor((e) => e.type === 'ready'); l.send({ type: 'voice.join', channelId: ch.id }); await l.waitFor((e) => e.type === 'voice.peers'); return l; };
  return { app, a, b, out, ch, join };
}

test('pictures go only to the person named, in the same call, with the sender written in by the server', async () => {
  const r = await room();
  try {
    const A = await r.join(r.a); await r.join(r.b);
    const pa = pictures(r.app.port, r.a.token, r.ch.id), pb = pictures(r.app.port, r.b.token, r.ch.id);
    await until(() => pa.said.length && pb.said.length); assert.equal(pa.said[0].type, 'pictures.ready');
    pa.ws.send(to(r.b.id)); await until(() => pb.got.length === 1);
    assert.equal(pb.got[0].subarray(0, 16).toString('hex'), r.a.id.replaceAll('-', ''));
    assert.deepEqual(pb.got[0].subarray(16), to(r.b.id).subarray(16));
    assert.equal(pa.got.length, 0);
    // once out of the call, nothing more gets through, in either direction
    A.send({ type: 'voice.leave' }); await A.waitFor((e) => e.type === 'voice.left');
    pa.ws.send(to(r.b.id)); pb.ws.send(to(r.a.id)); await sleep(150);
    assert.equal(pb.got.length, 1); assert.equal(pa.got.length, 0);
  } finally { await r.app.close(); }
});

test('someone who is not in the call cannot open a picture socket, and a bad sign-in cannot either', async () => {
  const r = await room();
  try {
    await r.join(r.a);
    const nosy = pictures(r.app.port, r.out.token, r.ch.id), bad = pictures(r.app.port, 'nonsense', r.ch.id);
    await until(() => nosy.closed() && bad.closed());
    assert.equal(nosy.closed(), 4403); assert.equal(bad.closed(), 4401);
  } finally { await r.app.close(); }
});

test('oversized pieces are dropped, and the month has a data limit', async () => {
  const r = await room({ pictureCapGb: 0.000002 }); // 2000 bytes
  try {
    await r.join(r.a); await r.join(r.b);
    const pa = pictures(r.app.port, r.a.token, r.ch.id), pb = pictures(r.app.port, r.b.token, r.ch.id);
    await until(() => pa.said.length && pb.said.length);
    pa.ws.send(to(r.b.id, 'x'.repeat(62_000))); await sleep(100); assert.equal(pb.got.length, 0);
    for (let i = 0; i < 10; i++) pa.ws.send(to(r.b.id, 'y'.repeat(500)));
    await until(() => pa.said.some((m) => m.type === 'pictures.full'));
    assert.ok(pb.got.length >= 1 && pb.got.length < 5, String(pb.got.length));
    assert.equal(pa.said.filter((m) => m.type === 'pictures.full').length, 1);
  } finally { await r.app.close(); }
});

test('on a stage only speakers send pictures', async () => {
  const r = await room({}, 'stage');
  try {
    await r.join(r.a); await r.join(r.b);
    const pa = pictures(r.app.port, r.a.token, r.ch.id), pb = pictures(r.app.port, r.b.token, r.ch.id);
    await until(() => pa.said.length && pb.said.length);
    pb.ws.send(to(r.a.id)); await sleep(150); assert.equal(pa.got.length, 0);
    pa.ws.send(to(r.b.id)); await until(() => pb.got.length === 1);
  } finally { await r.app.close(); }
});

test('under-18s, and people who have not said their age, exchange pictures with friends only', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-teen-')), 'c.db');
  const r = await room({ dbPath });
  try {
    await r.join(r.a); await r.join(r.b);
    const db = new DatabaseSync(dbPath); db.prepare('UPDATE users SET minor_until = ? WHERE id = ?').run(Date.now() + 1e11, r.b.id); db.close();
    const pa = pictures(r.app.port, r.a.token, r.ch.id), pb = pictures(r.app.port, r.b.token, r.ch.id);
    await until(() => pa.said.length && pb.said.length);
    pa.ws.send(to(r.b.id)); pb.ws.send(to(r.a.id)); await sleep(150);
    assert.equal(pa.got.length + pb.got.length, 0, 'strangers: neither way');
    await call(`http://localhost:${r.app.port}`, 'POST', '/friends', r.a.token, { username: 'otis' });
    await call(`http://localhost:${r.app.port}`, 'POST', '/friends', r.b.token, { username: 'maya' });
    await sleep(5100); // what was decided about two people is remembered for five seconds
    pa.ws.send(to(r.b.id)); await until(() => pb.got.length === 1);
  } finally { await r.app.close(); }
});
