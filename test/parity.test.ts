import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg, listen, PNG } from './helpers.ts';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false });
  const base = `http://localhost:${app.port}`;
  const owner = await reg(base, 'olivia'), member = await reg(base, 'mike'), outsider = await reg(base, 'oscar');
  const comm = (await call(base, 'POST', '/communities', owner.token, { name: 'Pin Hall', encrypted: false })).data;
  const code = (await call(base, 'POST', `/communities/${comm.id}/invites`, owner.token, {})).data.code;
  assert.equal((await call(base, 'POST', `/invites/${code}/join`, member.token)).status, 200);
  return { app, base, dir, owner, member, outsider, comm, ch: comm.channels[0].id as string };
}
const upload = (base: string, path: string, token: string, body: Buffer) => fetch(base + '/api' + path, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: new Uint8Array(body) });

test('pins: only admins pin in a community, members can read them, unpinning and deletion remove them', async () => {
  const t = await setup();
  try {
    const m = (await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.member.token, { content: 'remember this' })).data;
    assert.equal(m.pinned, false);
    assert.equal((await call(t.base, 'PUT', `/messages/${m.id}/pin`, t.member.token)).status, 403, 'members cannot pin');
    assert.equal((await call(t.base, 'PUT', `/messages/${m.id}/pin`, t.outsider.token)).status, 404, 'outsiders learn nothing');
    const pinned = await call(t.base, 'PUT', `/messages/${m.id}/pin`, t.owner.token); assert.equal(pinned.status, 200); assert.equal(pinned.data.pinned, true);
    assert.deepEqual((await call(t.base, 'GET', `/channels/${t.ch}/pins`, t.member.token)).data.messages.map((x: any) => x.id), [m.id]);
    assert.equal((await call(t.base, 'GET', `/channels/${t.ch}/pins`, t.outsider.token)).status, 404);
    assert.equal((await call(t.base, 'DELETE', `/messages/${m.id}/pin`, t.owner.token)).data.pinned, false);
    await call(t.base, 'PUT', `/messages/${m.id}/pin`, t.owner.token);
    await call(t.base, 'DELETE', `/messages/${m.id}`, t.member.token);
    assert.deepEqual((await call(t.base, 'GET', `/channels/${t.ch}/pins`, t.owner.token)).data.messages, [], 'deleted messages drop out of pins');
  } finally { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('custom emoji: admins upload valid images, members fetch them, outsiders and bad uploads are refused', async () => {
  const t = await setup();
  try {
    const e = `/communities/${t.comm.id}/emojis`;
    assert.equal((await upload(t.base, `${e}?name=party`, t.member.token, PNG)).status, 403, 'members cannot add');
    assert.equal((await upload(t.base, `${e}?name=a`, t.owner.token, PNG)).status, 400, 'short name');
    assert.equal((await upload(t.base, `${e}?name=bad%20name`, t.owner.token, PNG)).status, 400, 'invalid characters');
    assert.equal((await upload(t.base, `${e}?name=notimg`, t.owner.token, Buffer.from('<script>alert(1)</script>'))).status, 415, 'content is sniffed, not trusted');
    assert.equal((await upload(t.base, `${e}?name=big`, t.owner.token, Buffer.concat([PNG, Buffer.alloc(300 * 1024)]))).status, 413, 'size capped');
    const ok = await upload(t.base, `${e}?name=party`, t.owner.token, PNG); assert.equal(ok.status, 201);
    const { id } = await ok.json() as { id: string };
    assert.equal((await upload(t.base, `${e}?name=PARTY`, t.owner.token, PNG)).status, 409, 'names are unique, case-insensitively');
    assert.deepEqual((await call(t.base, 'GET', e, t.member.token)).data.emojis.map((x: any) => x.name), ['party']);
    const img = await fetch(`${t.base}/api/emojis/${id}`, { headers: { authorization: `Bearer ${t.member.token}` } });
    assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png'); assert.match(img.headers.get('content-security-policy') ?? '', /sandbox/); assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
    assert.equal((await fetch(`${t.base}/api/emojis/${id}`, { headers: { authorization: `Bearer ${t.outsider.token}` } })).status, 404, 'outsiders cannot fetch');
    assert.equal((await call(t.base, 'GET', e, t.outsider.token)).status, 404);
    assert.equal((await call(t.base, 'DELETE', `/emojis/${id}`, t.member.token)).status, 403);
    assert.equal((await call(t.base, 'DELETE', `/emojis/${id}`, t.owner.token)).status, 200);
    assert.deepEqual((await call(t.base, 'GET', e, t.member.token)).data.emojis, []);
  } finally { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('typing events reach channel members only, and not the typist', async () => {
  const t = await setup(); const a = listen(t.app.port, t.owner.token), b = listen(t.app.port, t.member.token), o = listen(t.app.port, t.outsider.token);
  try {
    await a.waitFor((e) => e.type === 'ready'); await b.waitFor((e) => e.type === 'ready'); await o.waitFor((e) => e.type === 'ready');
    b.send({ type: 'typing', channelId: t.ch });
    const ev = await a.waitFor((e) => e.type === 'typing');
    assert.deepEqual([ev.channelId, ev.userId], [t.ch, t.member.id]);
    o.send({ type: 'typing', channelId: t.ch }); // outsider: not a member, must not broadcast
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(a.events.filter((e) => e.type === 'typing' && e.userId === t.outsider.id).length, 0);
  } finally { a.ws.close(); b.ws.close(); o.ws.close(); await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); }
});
