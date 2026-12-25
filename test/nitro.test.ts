import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg, PNG } from './helpers.ts';

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'cv-nitro-')), dbPath = join(dir, 'c.db'), app = await createApp({ rateLimit: false, dbPath, dataDir: dir }), base = `http://localhost:${app.port}`;
  const sql = (q: string, ...p: any[]) => { const d = new DatabaseSync(dbPath); try { return d.prepare(q).all(...p) as any[]; } finally { d.close(); } };
  const raw = async (method: string, path: string, token: string, body?: Buffer) => { const r = await fetch(base + '/api' + path, { method, headers: { authorization: 'Bearer ' + token }, body: body as any }); return { status: r.status, data: Buffer.from(await r.arrayBuffer()) }; };
  const rune = async (who: any, name: string) => (await call(base, 'POST', '/communities', who.token, { name, encrypted: false })).data;
  const join_ = (cid: string, uid: string) => sql("INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?, ?, 'member', 1)", cid, uid);
  return { base, sql, raw, rune, join: join_, close: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('an emoji can be taken to another rune, and only the people there gain sight of it', async () => {
  const t = await setup(); const { base } = t;
  try {
    const a = await reg(base, 'alder'), b = await reg(base, 'birch'), c = await reg(base, 'cedar');
    const home = await t.rune(a, 'Home'), away = await t.rune(a, 'Away'); t.join(away.id, b.id);
    const id = JSON.parse((await t.raw('POST', `/communities/${home.id}/emojis?name=wave`, a.token, PNG)).data.toString()).id, chan = away.channels[0].id;
    assert.equal((await t.raw('GET', `/emojis/${id}`, b.token)).status, 404);
    await call(base, 'POST', `/channels/${chan}/borrow`, b.token, { ids: [id] }); assert.equal((await t.raw('GET', `/emojis/${id}`, b.token)).status, 404, 'somebody outside its rune cannot bring it');
    assert.equal((await call(base, 'POST', `/channels/${chan}/borrow`, a.token, { ids: [id] })).status, 200);
    assert.equal((await t.raw('GET', `/emojis/${id}`, b.token)).status, 200); assert.equal((await t.raw('GET', `/emojis/${id}`, c.token)).status, 404);
    assert.deepEqual((await call(base, 'GET', '/me/emojis', a.token)).data.emojis.map((e: any) => e.name), ['wave']); assert.deepEqual((await call(base, 'GET', '/me/emojis', b.token)).data.emojis, []);
    const msg = (await call(base, 'POST', `/channels/${chan}/messages`, b.token, { content: 'hi' })).data;
    const token = encodeURIComponent(`<:wave:${id}>`);
    const r = (await call(base, 'PUT', `/messages/${msg.id}/reactions/${token}?super=1`, a.token)).data; assert.deepEqual(r.reactions, [{ emoji: `<:wave:${id}>`, users: [a.id], super: true }]);
    const reply = (await call(base, 'POST', `/channels/${chan}/messages`, a.token, { content: `<:wave:${id}> there` })).data, again = (await call(base, 'POST', `/channels/${chan}/messages`, b.token, { content: 'yes', replyTo: reply.id })).data;
    assert.equal(again.replyTo.snippet, ':wave: there');
  } finally { await t.close(); }
});

test('profile colours, a picture for one rune, a join sound and moving pictures', async () => {
  const t = await setup(); const { base } = t;
  try {
    const a = await reg(base, 'alder'), b = await reg(base, 'birch'), c = await reg(base, 'cedar'), d = await t.rune(a, 'Den'); t.join(d.id, b.id);
    assert.equal((await call(base, 'PUT', '/me/colors', a.token, { colors: ['red', '#000000'] })).status, 400);
    await call(base, 'PUT', '/me/colors', a.token, { colors: ['#112233', '#445566'] }); assert.deepEqual((await call(base, 'GET', '/users/alder', b.token)).data.colors, ['#112233', '#445566']);
    await call(base, 'PUT', '/me/colors', a.token, { colors: null }); assert.equal((await call(base, 'GET', '/users/alder', b.token)).data.colors, null);
    const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(2 * 1024 * 1024)]);
    assert.equal((await t.raw('PUT', '/me/image?kind=avatar', a.token, gif)).status, 200, 'a moving picture gets more room');
    assert.equal((await t.raw('PUT', '/me/image?kind=avatar', a.token, Buffer.concat([PNG, Buffer.alloc(600 * 1024)]))).status, 413);
    assert.equal((await t.raw('PUT', `/communities/${d.id}/me/image`, a.token, PNG)).status, 200);
    assert.ok((await call(base, 'GET', `/communities/${d.id}/members`, b.token)).data.members.find((m: any) => m.username === 'alder').runeAvatar);
    assert.deepEqual((await t.raw('GET', `/users/${a.id}/image?kind=avatar&community=${d.id}`, b.token)).data, PNG);
    assert.equal((await t.raw('GET', `/users/${a.id}/image?kind=avatar`, b.token)).data.length, gif.length);
    const snd = JSON.parse((await t.raw('POST', `/communities/${d.id}/sounds?name=ding`, a.token, Buffer.concat([Buffer.from('OggS'), Buffer.alloc(100)]))).data.toString()).id;
    assert.equal((await call(base, 'PUT', '/me/join-sound', c.token, { soundId: snd })).status, 404);
    assert.equal((await call(base, 'PUT', '/me/join-sound', b.token, { soundId: snd })).status, 200); assert.equal((await call(base, 'GET', '/me', b.token)).data.user.joinSound, snd);
  } finally { await t.close(); }
});

test('a big file has time to arrive from a slow phone: Node would cut it off after five minutes', async () => {
  const app = await createApp({ rateLimit: false });
  try { assert.equal(app.server.requestTimeout, 20 * 60_000); } finally { await app.close(); }
});
