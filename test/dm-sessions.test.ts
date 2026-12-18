import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createApp } from '../src/server.ts';
import { e2eeClient } from './e2ee-helpers.ts';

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
  return { token: r.data.token as string, id: r.data.user.id as string };
}
function listen(port: number, token: string) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const events: any[] = []; let closeCode = 0;
  ws.on('message', (d) => events.push(JSON.parse(d.toString())));
  ws.on('close', (c) => { closeCode = c; });
  ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token })));
  const waitFor = async (pred: (e: any) => boolean, ms = 2000) => {
    const t = Date.now();
    while (Date.now() - t < ms) { const e = events.find(pred); if (e) return e; await new Promise((r) => setTimeout(r, 10)); }
    throw new Error('timeout; got ' + JSON.stringify(events));
  };
  return { ws, events, waitFor, closed: () => closeCode };
}

test('DMs and group chats: privacy, idempotence, blocking, no admin powers', async () => {
  const app = await createApp({ rateLimit: false });
  const base = `http://localhost:${app.port}`;
  try {
    const [a, b, c, d] = await Promise.all(['alice', 'bob', 'carol', 'dave'].map((n) => register(base, n)));
    const wsB = listen(app.port, b.token);
    await wsB.waitFor((e) => e.type === 'ready');
    const [A, B, C] = await Promise.all([a, b, c].map((u) => e2eeClient(base, u)));

    const dm = await call(base, 'POST', '/api/dms', a.token, { usernames: ['bob'] });
    assert.equal(dm.status, 201);
    assert.equal(dm.data.kind, 'dm');
    await wsB.waitFor((e) => e.type === 'dm.create', 2000); // recipient learns of the DM live
    const again = await call(base, 'POST', '/api/dms', b.token, { usernames: ['ALICE'] });
    assert.equal(again.status, 200);
    assert.equal(again.data.id, dm.data.id, '1:1 DM is reused, from either side');

    await A.c.setupGroup(dm.data); await B.c.syncWelcomes();
    await A.c.send(dm.data.id, dm.data.channelId, { t: 'm', text: 'secret' });
    await wsB.waitFor((e) => e.type === 'message.create' && !!e.message.ciphertext && e.message.content === '');
    assert.equal((await call(base, 'GET', `/api/channels/${dm.data.channelId}/messages`, c.token)).status, 404, 'third party cannot read a DM');
    assert.equal((await call(base, 'GET', '/api/communities', a.token)).data.communities.length, 0, 'DMs are not listed as communities');
    assert.equal((await call(base, 'GET', '/api/dms', b.token)).data.dms.length, 1);

    // group chat: owner has no admin powers (no invites, channels, kicks)
    const g = await call(base, 'POST', '/api/dms', a.token, { usernames: ['bob', 'carol'] });
    assert.equal(g.data.kind, 'group');
    assert.equal(g.data.members.length, 3);
    for (const [m, p] of [['POST', `/api/communities/${g.data.id}/invites`], ['POST', `/api/communities/${g.data.id}/channels`], ['DELETE', `/api/communities/${g.data.id}/members/${b.id}`]] as const)
      assert.equal((await call(base, m, p, a.token, { name: 'x' })).status, 400, `${m} ${p}`);
    await A.c.setupGroup(g.data); await B.c.syncWelcomes(); await C.c.syncWelcomes();
    const gm = await B.c.send(g.data.id, g.data.channelId, { t: 'm', text: 'x' });
    assert.equal((await call(base, 'DELETE', `/api/messages/${gm.id}`, a.token)).status, 403, 'group owner cannot delete others’ messages');

    // blocking
    assert.equal((await call(base, 'POST', `/api/blocks/${a.id}`, d.token)).status, 200);
    assert.equal((await call(base, 'POST', '/api/dms', a.token, { usernames: ['dave'] })).status, 403, 'blocked in either direction');
    assert.equal((await call(base, 'POST', `/api/blocks/${a.id}`, b.token)).status, 200);
    assert.equal((await call(base, 'POST', `/api/channels/${dm.data.channelId}/messages`, a.token, { ciphertext: 'AAAA', nonce: 'blk1' })).status, 403, 'existing DM is muted by a block');
    await call(base, 'DELETE', `/api/blocks/${a.id}`, b.token);
    assert.ok((await A.c.send(dm.data.id, dm.data.channelId, { t: 'm', text: 'back' })).id, 'sending works again after unblock');

    assert.equal((await call(base, 'POST', '/api/dms', a.token, { usernames: ['nobody_here'] })).status, 404);
    assert.equal((await call(base, 'POST', '/api/dms', a.token, { usernames: ['alice'] })).status, 400);
    wsB.ws.close();
  } finally { await app.close(); }
});

test('sessions: list, revoke remote session closes its live socket; logout closes socket', async () => {
  const app = await createApp({ rateLimit: false });
  const base = `http://localhost:${app.port}`;
  try {
    const first = await register(base, 'alice');
    const second = (await call(base, 'POST', '/api/login', undefined, { username: 'alice', password: PW })).data.token as string;
    const w1 = listen(app.port, first.token), w2 = listen(app.port, second);
    await w1.waitFor((e) => e.type === 'ready'); await w2.waitFor((e) => e.type === 'ready');

    const list = (await call(base, 'GET', '/api/sessions', second)).data.sessions;
    assert.equal(list.length, 2);
    assert.equal(list.filter((s: any) => s.current).length, 1);
    assert.equal('token_hash' in list[0], false, 'token hash is never exposed');

    const other = list.find((s: any) => !s.current);
    assert.equal((await call(base, 'DELETE', `/api/sessions/${other.id}`, second)).status, 200);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(w1.closed(), 4401, 'revoked session socket is closed');
    assert.equal((await call(base, 'GET', '/api/me', first.token)).status, 401);

    const bob = await register(base, 'bob');
    const bobSession = (await call(base, 'GET', '/api/sessions', bob.token)).data.sessions[0];
    assert.equal((await call(base, 'DELETE', `/api/sessions/${bobSession.id}`, second)).status, 404, 'cannot revoke another user’s session');

    await call(base, 'POST', '/api/logout', second);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(w2.closed(), 4401, 'logout closes live socket');
  } finally { await app.close(); }
});
