import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../src/server.ts';

type Ctx = { base: string; port: number; close(): Promise<void> };
const PW = 'correct-horse-battery';

async function call(base: string, method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as any };
}
async function register(base: string, username: string) {
  const r = await call(base, 'POST', '/api/register', undefined, { username, password: PW });
  assert.equal(r.status, 201);
  return { token: r.data.token as string, id: r.data.user.id as string };
}
function listen(port: number, token: string) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const events: any[] = [];
  ws.on('message', (d) => events.push(JSON.parse(d.toString())));
  const ready = new Promise<void>((res) => ws.on('open', () => { ws.send(JSON.stringify({ type: 'auth', token })); res(); }));
  const waitFor = async (pred: (e: any) => boolean, ms = 2000) => {
    const t = Date.now();
    while (Date.now() - t < ms) { const e = events.find(pred); if (e) return e; await new Promise((r) => setTimeout(r, 10)); }
    throw new Error('timeout waiting for event; got ' + JSON.stringify(events));
  };
  return { ws, events, ready, waitFor };
}

test('two accounts: create, join via invite, real-time delivery, permissions', async () => {
  const app = await createApp({ rateLimit: false });
  const base = `http://localhost:${app.port}`;
  try {
    const alice = await register(base, 'alice');
    const bob = await register(base, 'bob');
    const mallory = await register(base, 'mallory');

    const dup = await call(base, 'POST', '/api/register', undefined, { username: 'ALICE', password: PW });
    assert.equal(dup.status, 409, 'usernames are case-insensitive unique');
    const bad = await call(base, 'POST', '/api/login', undefined, { username: 'alice', password: 'wrong-password-x' });
    assert.equal(bad.status, 401);
    const weak = await call(base, 'POST', '/api/register', undefined, { username: 'carol', password: 'short' });
    assert.equal(weak.status, 400);

    const c = (await call(base, 'POST', '/api/communities', alice.token, { name: 'Dev Den', encrypted: false })).data;
    const chId = c.channels[0].id;

    // non-members cannot see or write
    assert.equal((await call(base, 'GET', `/api/channels/${chId}/messages`, bob.token)).status, 404);
    assert.equal((await call(base, 'POST', `/api/channels/${chId}/messages`, bob.token, { content: 'hi' })).status, 404);
    assert.equal((await call(base, 'GET', '/api/me')).status, 401);

    const inv = (await call(base, 'POST', `/api/communities/${c.id}/invites`, alice.token, { maxUses: 1 })).data.code;
    assert.equal((await call(base, 'POST', `/api/communities/${c.id}/invites`, bob.token, {})).status, 404);
    assert.equal((await call(base, 'POST', `/api/invites/${inv}/join`, bob.token)).status, 200);
    assert.equal((await call(base, 'POST', `/api/invites/${inv}/join`, mallory.token)).status, 404, 'maxUses enforced');

    // members cannot do admin things
    assert.equal((await call(base, 'POST', `/api/communities/${c.id}/channels`, bob.token, { name: 'x' })).status, 403);
    assert.equal((await call(base, 'DELETE', `/api/communities/${c.id}/members/${alice.id}`, bob.token)).status, 403);

    const wsA = listen(app.port, alice.token), wsB = listen(app.port, bob.token), wsM = listen(app.port, mallory.token);
    await Promise.all([wsA.ready, wsB.ready, wsM.ready]);
    await Promise.all([wsA.waitFor((e) => e.type === 'ready'), wsB.waitFor((e) => e.type === 'ready'), wsM.waitFor((e) => e.type === 'ready')]);

    const sent = await call(base, 'POST', `/api/channels/${chId}/messages`, alice.token, { content: 'hello bob', nonce: 'n1' });
    assert.equal(sent.status, 201);
    const got = await wsB.waitFor((e) => e.type === 'message.create');
    assert.equal(got.message.content, 'hello bob');
    assert.equal(got.message.author, 'alice');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(wsM.events.filter((e) => e.type === 'message.create').length, 0, 'non-member receives nothing');

    // retry with the same nonce must not duplicate
    const retry = await call(base, 'POST', `/api/channels/${chId}/messages`, alice.token, { content: 'hello bob', nonce: 'n1' });
    assert.equal(retry.data.id, sent.data.id);
    const list = (await call(base, 'GET', `/api/channels/${chId}/messages`, bob.token)).data.messages;
    assert.equal(list.length, 1);

    // edit/delete rules
    assert.equal((await call(base, 'PATCH', `/api/messages/${sent.data.id}`, bob.token, { content: 'hax' })).status, 403);
    assert.equal((await call(base, 'PATCH', `/api/messages/${sent.data.id}`, alice.token, { content: 'hello bob!' })).status, 200);
    await wsB.waitFor((e) => e.type === 'message.update' && e.message.content === 'hello bob!');

    // kick: enforced immediately, live socket stops receiving
    assert.equal((await call(base, 'DELETE', `/api/communities/${c.id}/members/${bob.id}`, alice.token)).status, 200);
    await wsB.waitFor((e) => e.type === 'community.removed');
    const before = wsB.events.length;
    await call(base, 'POST', `/api/channels/${chId}/messages`, alice.token, { content: 'after kick' });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(wsB.events.length, before, 'kicked user gets no further events');
    assert.equal((await call(base, 'GET', `/api/channels/${chId}/messages`, bob.token)).status, 404);

    // ban blocks rejoin even with a fresh invite
    const inv2 = (await call(base, 'POST', `/api/communities/${c.id}/invites`, alice.token, {})).data.code;
    await call(base, 'POST', `/api/invites/${inv2}/join`, bob.token);
    assert.equal((await call(base, 'POST', `/api/communities/${c.id}/members/${bob.id}/ban`, alice.token, { reason: 'test' })).status, 200);
    assert.equal((await call(base, 'POST', `/api/invites/${inv2}/join`, bob.token)).status, 403);
    const audit = (await call(base, 'GET', `/api/communities/${c.id}/audit`, alice.token)).data.entries;
    assert.ok(audit.some((e: any) => e.action === 'member.ban'));

    for (const w of [wsA, wsB, wsM]) w.ws.close();
  } finally { await app.close(); }
});

test('messages survive restart; offline client resyncs without loss or duplicates', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hl-'));
  const dbPath = join(dir, 'test.db');
  try {
    let app = await createApp({ dbPath, rateLimit: false });
    let base = `http://localhost:${app.port}`;
    const a = await register(base, 'alice');
    const c = (await call(base, 'POST', '/api/communities', a.token, { name: 'Persist', encrypted: false })).data;
    const chId = c.channels[0].id;
    const m1 = (await call(base, 'POST', `/api/channels/${chId}/messages`, a.token, { content: 'one' })).data;
    const syncPoint = m1.rev;
    await call(base, 'POST', `/api/channels/${chId}/messages`, a.token, { content: 'two' });
    await call(base, 'PATCH', `/api/messages/${m1.id}`, a.token, { content: 'one (edited)' });
    await app.close();

    app = await createApp({ dbPath, rateLimit: false });
    base = `http://localhost:${app.port}`;
    const login = await call(base, 'POST', '/api/login', undefined, { username: 'alice', password: PW });
    assert.equal(login.status, 200);
    const all = (await call(base, 'GET', `/api/channels/${chId}/messages`, login.data.token)).data.messages;
    assert.deepEqual(all.map((m: any) => m.content), ['one (edited)', 'two']);
    // a client that last saw rev=syncPoint gets exactly the changes since then, each once
    const delta = (await call(base, 'GET', `/api/channels/${chId}/messages?since=${syncPoint}`, login.data.token)).data.messages;
    assert.deepEqual(delta.map((m: any) => m.content).sort(), ['one (edited)', 'two']);
    assert.equal(new Set(delta.map((m: any) => m.id)).size, delta.length);
    await app.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('rate limiting throttles auth attempts', async () => {
  const app = await createApp();
  try {
    const base = `http://localhost:${app.port}`;
    let last = 0;
    for (let i = 0; i < 25; i++) last = (await call(base, 'POST', '/api/login', undefined, { username: 'x', password: 'y' })).status;
    assert.equal(last, 429);
  } finally { await app.close(); }
});

test('static client is served with a restrictive CSP', async () => {
  const app = await createApp();
  try {
    const res = await fetch(`http://localhost:${app.port}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-security-policy') ?? '', /script-src 'self'/);
    assert.equal((await fetch(`http://localhost:${app.port}/..%2f..%2fpackage.json`)).status, 404);
  } finally { await app.close(); }
});
