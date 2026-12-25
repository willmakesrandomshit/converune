import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { DatabaseSync } from 'node:sqlite';
// @ts-ignore plain JS module shared with the browser
import { similar, plain, words } from '../public/assets/forum.js';
test('forum: a title finds posts that ask the same, whatever the small words', () => {
  const posts = [{ id: 1, title: 'What is eating my kale?', answered: true }, { id: 2, title: 'Best tomato for a north wall' }, { id: 3, title: 'Tomatoes going yellow', tags: ['disease'] }];
  assert.deepEqual(similar('something eats the kale', posts).map((p: any) => p.id), [1]); assert.deepEqual(similar('yellow tomatoes?', posts).map((p: any) => p.id).slice(0, 1), [3]); assert.deepEqual(similar('what is the', posts), []); assert.deepEqual(similar('wheelbarrow to share', posts), []); assert.ok(words('Überraschung für Zoë').includes('zoe')); assert.equal(plain('# Hi **you**\n- see [this](https://x.y) ```code``` end'), 'Hi you see this end');
});
test('forum: the list tells who asked, how it begins, replies and activity, only to people who may open it', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`; try {
    const [o, a, z] = [await reg(base, 'mara'), await reg(base, 'asker'), await reg(base, 'zed')], go = (u: any, m: string, p: string, b?: any) => call(base, m, p, u.token, b), c = (await go(o, 'POST', '/communities', { name: 'Den', encrypted: false })).data, code = (await go(o, 'POST', `/communities/${c.id}/invites`, {})).data.code; await go(a, 'POST', `/invites/${code}/join`);
    const f = (await go(o, 'POST', `/communities/${c.id}/channels`, { name: 'help', kind: 'forum' })).data.id, post = async (u: any, title: string) => (await go(u, 'POST', `/channels/${f}/posts`, { title })).data.id, say = async (u: any, ch: string, content: string) => (await go(u, 'POST', `/channels/${ch}/messages`, { content, nonce: crypto.randomUUID() })).data.id, list = async (u = a) => (await go(u, 'GET', `/channels/${f}/posts`)).data.posts;
    const one = await post(a, 'How do I start?'), first = await say(a, one, 'I am **stuck** here'), two = await post(o, 'Rules'); await say(o, one, 'Try the guide'); const answer = await say(o, one, 'Or ask me');
    let p = (await list()).find((x: any) => x.id === one); assert.deepEqual([p.startedBy.name, p.text, p.replies, p.lastBy.name, p.pinned, p.first], ['asker', 'I am **stuck** here', 2, 'mara', false, first]); assert.deepEqual((await list()).find((x: any) => x.id === two).replies, 0);
    assert.equal((await go(a, 'PUT', `/threads/${one}/answer`, { messageId: answer })).status, 200); assert.equal((await go(a, 'PUT', `/threads/${two}/answer`, { messageId: null })).status, 403);
    await go(a, 'DELETE', `/messages/${first}`); p = (await list()).find((x: any) => x.id === one); assert.deepEqual([p.text, p.replies, p.startedBy.name], [null, 2, 'asker'], 'nobody else\'s words stand in for a deleted beginning');
    assert.equal((await go(a, 'PUT', `/threads/${two}/pin`)).status, 403); assert.equal((await go(o, 'PUT', `/threads/${two}/pin`)).data.pinned, true); assert.equal((await list()).find((x: any) => x.id === two).pinned, true);
    for (let i = 0; i < 4; i++) assert.equal((await go(o, 'PUT', `/threads/${await post(o, 'p' + i)}/pin`)).status, 200); assert.equal((await go(o, 'PUT', `/threads/${one}/pin`)).status, 400); await go(o, 'DELETE', `/threads/${two}/pin`); assert.equal((await go(o, 'PUT', `/threads/${one}/pin`)).status, 200);
    assert.equal((await go(z, 'GET', `/channels/${f}/posts`)).status, 404); assert.equal((await go(a, 'GET', `/channels/${c.channels[0].id}/posts`)).status, 400); assert.equal((await go(o, 'PUT', `/threads/${c.channels[0].id}/pin`)).status, 400);
  } finally { await app.close(); }
});
test('forum: in an encrypted rune the server says only that the beginning is locked', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`; try { const o = await reg(base, 'mara'), c = (await call(base, 'POST', '/communities', o.token, { name: 'Den' })).data, f = (await call(base, 'POST', `/communities/${c.id}/channels`, o.token, { name: 'help', kind: 'forum' })).data.id; const t = (await call(base, 'POST', `/channels/${f}/posts`, o.token, { title: 'Hello' })).data.id;
    const p = (await call(base, 'GET', `/channels/${f}/posts`, o.token)).data.posts[0]; assert.deepEqual([p.id, p.text, p.replies], [t, null, 0]); } finally { await app.close(); }
});
test('forum: thousands of posts: the rune lists the newest, any other can still be found and opened', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'cv-posts-')), 'c.db'), app = await createApp({ rateLimit: false, dbPath }), base = `http://localhost:${app.port}`; try {
    const o = await reg(base, 'mara'), z = await reg(base, 'zed'), go = (u: any, m: string, p: string, b?: any) => call(base, m, p, u.token, b), c = (await go(o, 'POST', '/communities', { name: 'Den', encrypted: false })).data, f = (await go(o, 'POST', `/communities/${c.id}/channels`, { name: 'help', kind: 'forum' })).data.id;
    const old = (await go(o, 'POST', `/channels/${f}/posts`, { title: 'The lost trowel 100%', tags: ['tools'] })).data.id; await go(o, 'POST', `/channels/${old}/messages`, { content: 'It was behind the greenhouse', nonce: crypto.randomUUID() });
    const db = new DatabaseSync(dbPath); db.exec('PRAGMA busy_timeout = 5000; BEGIN'); const add = db.prepare("INSERT INTO channels (id, community_id, name, created_at, kind, position, parent_channel_id, created_by) VALUES (?,?,?,?,'thread',1000000,?,?)"); for (let i = 0; i < 2000; i++) add.run(crypto.randomUUID(), c.id, 'post ' + i, Date.now() + 1000 + i, f, o.id); db.exec('COMMIT'); db.close();
    const t = performance.now(), rune = (await go(o, 'GET', '/communities')).data.communities.find((x: any) => x.id === c.id), took = performance.now() - t; assert.equal(rune.channels.filter((x: any) => x.kind === 'thread').length, 200); assert.ok(rune.channels.some((x: any) => x.id === f)); assert.ok(took < 1500, `the list took ${took} ms`);
    const list = (await go(o, 'GET', `/channels/${f}/posts`)).data; assert.deepEqual([list.posts.length, list.total], [300, 2001]); assert.ok(!list.posts.some((x: any) => x.id === old));
    for (const q of ['trowel', 'LOST tool', 'greenhouse', '100%']) assert.deepEqual((await go(o, 'GET', `/channels/${f}/posts?q=${encodeURIComponent(q)}`)).data.posts.map((x: any) => x.id), [old], q); assert.equal((await go(o, 'GET', `/channels/${f}/posts?q=trowel%20spade`)).data.posts.length, 0);
    const one = (await go(o, 'GET', `/threads/${old}`)).data; assert.deepEqual([one.communityId, one.thread.id, one.thread.name, one.thread.parentChannelId], [c.id, old, 'The lost trowel 100%', f]); assert.equal((await go(z, 'GET', `/threads/${old}`)).status, 404); assert.equal((await go(o, 'GET', `/threads/${f}`)).status, 400);
    await go(o, 'POST', `/channels/${old}/messages`, { content: 'found it', nonce: crypto.randomUUID() });
  } finally { await app.close(); }
});
