import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
// @ts-ignore plain JS module shared with the browser
import { linksIn, matcher, keeps } from '../public/assets/library.js';
test('library: links lose the punctuation around them, and searches read the same words as the server', () => {
  assert.deepEqual(linksIn('See https://a.example/x, (https://en.example/Rune_(letter)) and https://a.example/x. http://'), ['https://a.example/x', 'https://en.example/Rune_(letter)']);
  const m = { id: '1', author: 'Mara', channelId: 'c', content: 'Hello @otis https://a.example', attachments: [{ mime: 'application/pdf', name: 'a.pdf' }], createdAt: Date.parse('2026-06-02'), pinned: true }, hit = (q: string) => matcher(q, () => 'general')(m);
  for (const q of ['hello', 'from:@mara', 'in:#general hello', 'has:file', 'has:link', 'mentions:otis', 'pinned:true', 'after:2026-06-01 before:2026-06-03', 'https://a.example']) assert.equal(hit(q), true, q); for (const q of ['hello bye', 'from:otis', 'in:other', 'has:image', 'pinned:false', 'before:2026-06-01']) assert.equal(hit(q), false, q);
  assert.deepEqual(['pictures', 'files', 'links', 'pinned'].map((k) => keeps(k, m)), [false, true, true, true]);
});
test('library: open runes answer by kind and page, never from channels somebody cannot open', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`; try {
    const [o, a, z] = [await reg(base, 'mara'), await reg(base, 'otis'), await reg(base, 'zed')], go = async (u: any, m: string, p: string, b?: any) => call(base, m, p, u.token, b), c = (await go(o, 'POST', '/communities', { name: 'Den', encrypted: false })).data, g = c.channels[0].id; await go(a, 'POST', `/invites/${(await go(o, 'POST', `/communities/${c.id}/invites`, {})).data.code}/join`);
    const staff = (await go(o, 'POST', `/communities/${c.id}/channels`, { name: 'staff' })).data.id; assert.ok((await go(o, 'PUT', `/channels/${staff}/overrides`, { overrides: [{ roleId: 'everyone', view: -1 }] })).status < 300);
    const say = async (u: any, ch: string, content: string) => (await go(u, 'POST', `/channels/${ch}/messages`, { content, nonce: crypto.randomUUID() })).data.id, get = async (u: any, kind: string, before = '') => (await go(u, 'GET', `/communities/${c.id}/library?kind=${kind}&before=${before}`)).data;
    await say(o, staff, 'secret https://staff.example'); const first = await say(o, g, 'https://a.example'); await say(o, g, 'no link'); for (let i = 0; i < 61; i++) await say(a, g, `https://b.example/${i}`);
    let p = await get(a, 'links'); assert.equal(p.messages.length, 60); p = await get(a, 'links', p.next); assert.deepEqual([p.messages.length, p.next, p.messages.at(-1).id], [2, null, first]); assert.ok((await get(o, 'links', String((await get(o, 'links')).next))).messages.some((m: any) => /staff/.test(m.content)));
    await go(a, 'POST', '/blocks', { username: 'mara' }); assert.equal((await go(z, 'GET', `/communities/${c.id}/library?kind=links`)).status, 404); assert.equal((await go(a, 'GET', `/communities/${c.id}/library?kind=toString`)).status, 400); assert.equal((await go(a, 'GET', `/communities/${c.id}/ledger`)).status, 400); assert.deepEqual((await get(a, 'files')).messages, []);
  } finally { await app.close(); }
});
test('library: an encrypted rune gives a list without words, only of what somebody may open, and then only what changed', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`; try {
    const o = await reg(base, 'mara'), z = await reg(base, 'zed'), c = (await call(base, 'POST', '/communities', o.token, { name: 'Den' })).data; assert.equal((await call(base, 'GET', `/communities/${c.id}/library?kind=links`, o.token)).status, 400); assert.equal((await call(base, 'GET', `/communities/${c.id}/ledger`, z.token)).status, 404);
    const d = (await call(base, 'GET', `/communities/${c.id}/ledger`, o.token)).data; assert.deepEqual([d.messages, d.more, d.pinned, typeof d.rev], [[], false, [], 'number']);
  } finally { await app.close(); }
});
