import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

async function setup() {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, go = (u: any, m: string, p: string, b?: any) => call(base, m, p, u.token, b);
  const owner = await reg(base, 'olivia'), pete = await reg(base, 'pete'), sam = await reg(base, 'sam'), stranger = await reg(base, 'oscar');
  const comm = (await go(owner, 'POST', '/communities', { name: 'Hall', encrypted: false })).data, code = (await go(owner, 'POST', `/communities/${comm.id}/invites`, {})).data.code;
  for (const u of [pete, sam]) await go(u, 'POST', `/invites/${code}/join`);
  const open = comm.channels[0].id as string, hidden = (await go(owner, 'POST', `/communities/${comm.id}/channels`, { name: 'staff' })).data.id as string;
  await go(owner, 'PUT', `/channels/${hidden}/overrides`, { overrides: [{ roleId: 'everyone', view: -1 }, { roleId: 'user:' + pete.id, view: 1 }] });
  const say = async (u: any, ch: string, content: string) => (await go(u, 'POST', `/channels/${ch}/messages`, { content })).data.id as string;
  return { app, go, owner, pete, sam, stranger, comm, open, hidden, say };
}

test('a guide starts as a draft, is published by a manager, and keeps its history', async () => {
  const t = await setup();
  try {
    const m = await t.say(t.sam, t.open, 'Hold the button for five seconds'), g = (await t.go(t.pete, 'POST', `/channels/${t.open}/guides`, { title: 'Resetting', body: 'How to reset it', tags: ['Help'], quotes: [{ messageId: m }] })).data;
    assert.equal(g.published, false); assert.equal(g.quotes[0].author, 'sam'); assert.equal(g.quotes[0].text, 'Hold the button for five seconds'); assert.equal(g.quotes[0].channelId, t.open);
    assert.equal((await t.go(t.sam, 'GET', `/guides/${g.id}`)).status, 404, 'a draft is for its keepers'); assert.equal((await t.go(t.sam, 'GET', `/communities/${t.comm.id}/guides`)).data.guides.length, 0);
    assert.equal((await t.go(t.pete, 'PATCH', `/guides/${g.id}`, { published: true })).status, 403); assert.equal((await t.go(t.owner, 'PATCH', `/guides/${g.id}`, { published: true })).status, 200);
    const list = (await t.go(t.sam, 'GET', `/communities/${t.comm.id}/guides?q=reset`)).data; assert.equal(list.guides[0].title, 'Resetting'); assert.deepEqual(list.tags, ['help']);
    assert.equal((await t.go(t.sam, 'PATCH', `/guides/${g.id}`, { title: 'Mine now' })).status, 403); assert.equal((await t.go(t.sam, 'GET', `/guides/${g.id}/versions`)).status, 403);
    const e = await t.go(t.pete, 'PATCH', `/guides/${g.id}`, { body: 'Better words', note: 'clearer', version: 1 }); assert.equal(e.data.version, 2);
    assert.equal((await t.go(t.owner, 'PATCH', `/guides/${g.id}`, { body: 'Late', version: 1 })).status, 409, 'nobody overwrites a change they have not seen');
    const v = (await t.go(t.pete, 'GET', `/guides/${g.id}/versions`)).data.versions; assert.deepEqual(v.map((x: any) => [x.n, x.note]), [[2, 'clearer'], [1, null]]); assert.equal((await t.go(t.pete, 'GET', `/guides/${g.id}/versions/1`)).data.body, 'How to reset it');
    assert.equal((await t.go(t.stranger, 'GET', `/guides/${g.id}`)).status, 404); assert.equal((await t.go(t.stranger, 'GET', `/communities/${t.comm.id}/guides`)).status, 404);
  } finally { await t.app.close(); }
});

test('a guide never shows more than its reader may see, and opening something up is a decision', async () => {
  const t = await setup();
  try {
    const m = await t.say(t.owner, t.hidden, 'the spare key is under the mat');
    const g = (await t.go(t.pete, 'POST', `/channels/${t.open}/guides`, { title: 'Keys', body: 'Ask us', quotes: [{ messageId: m }] })).data; await t.go(t.owner, 'PATCH', `/guides/${g.id}`, { published: true });
    const seen = (await t.go(t.sam, 'GET', `/guides/${g.id}`)).data; assert.deepEqual(seen.quotes, [{ messageId: m, shared: false, state: 'hidden' }]); assert.ok(!JSON.stringify(seen).includes('mat'));
    assert.equal((await t.go(t.pete, 'PATCH', `/guides/${g.id}`, { quotes: [{ messageId: m, shared: true }], confirm: true })).status, 403, 'a keeper cannot open a closed channel');
    const ask = await t.go(t.owner, 'PATCH', `/guides/${g.id}`, { quotes: [{ messageId: m, shared: true }] }); assert.equal(ask.status, 409); assert.deepEqual([ask.data.confirm, ask.data.channels], ['shared', ['staff']]);
    assert.equal((await t.go(t.owner, 'PATCH', `/guides/${g.id}`, { quotes: [{ messageId: m, shared: true }], confirm: true })).status, 200);
    const now = (await t.go(t.sam, 'GET', `/guides/${g.id}`)).data.quotes[0]; assert.equal(now.text, 'the spare key is under the mat'); assert.equal(now.channelId, undefined, 'the channel stays unnamed');
    await t.go(t.owner, 'DELETE', `/messages/${m}`); assert.equal((await t.go(t.sam, 'GET', `/guides/${g.id}`)).data.quotes[0].state, 'gone', 'deleting the message takes it out of the guide');
    assert.equal((await t.go(t.sam, 'POST', `/channels/${t.hidden}/guides`, { title: 'x', body: '' })).status, 404); const m2 = await t.say(t.owner, t.hidden, 'more'); assert.equal((await t.go(t.sam, 'POST', `/channels/${t.open}/guides`, { title: 'x', body: '', quotes: [{ messageId: m2 }] })).status, 400, 'quoting what you cannot read');
    const inside = (await t.go(t.pete, 'POST', `/channels/${t.hidden}/guides`, { title: 'Staff only', body: '' })).data; await t.go(t.owner, 'PATCH', `/guides/${inside.id}`, { published: true }); assert.equal((await t.go(t.sam, 'GET', `/guides/${inside.id}`)).status, 404); assert.equal((await t.go(t.sam, 'GET', `/communities/${t.comm.id}/guides`)).data.guides.length, 1);
    assert.equal((await t.go(t.owner, 'PATCH', `/guides/${inside.id}`, { channelId: t.open })).data.confirm, 'moved'); assert.equal((await t.go(t.owner, 'PUT', `/guides/${inside.id}/keepers`, { usernames: ['sam'] })).status, 400, 'a keeper has to be able to open it');
  } finally { await t.app.close(); }
});

test('guides: no plain text for encrypted runes, moderation applies, and leaving takes nothing along', async () => {
  const t = await setup();
  try {
    const enc = (await t.go(t.owner, 'POST', '/communities', { name: 'Sealed', encrypted: true })).data, no = await t.go(t.owner, 'POST', `/channels/${enc.channels[0].id}/guides`, { title: 'x', body: 'secret' }); assert.equal(no.status, 409); assert.equal(no.data.encrypted, true);
    await t.go(t.owner, 'PUT', `/communities/${t.comm.id}/automod`, { words: ['swordfish'] }); assert.equal((await t.go(t.pete, 'POST', `/channels/${t.open}/guides`, { title: 'Swordfish', body: '' })).status, 422);
    const g = (await t.go(t.pete, 'POST', `/channels/${t.open}/guides`, { title: 'Fine', body: 'ok' })).data; await t.go(t.owner, 'POST', `/communities/${t.comm.id}/members/${t.pete.id}/timeout`, { minutes: 5 }); assert.equal((await t.go(t.pete, 'PATCH', `/guides/${g.id}`, { body: 'still here' })).status, 403, 'timed out here too');
    await t.go(t.pete, 'POST', `/communities/${t.comm.id}/leave`); assert.equal((await t.go(t.pete, 'GET', `/guides/${g.id}`)).status, 404); assert.equal((await t.go(t.owner, 'GET', `/guides/${g.id}`)).data.keepers.length, 0); assert.equal((await t.go(t.owner, 'DELETE', `/guides/${g.id}`)).status, 200);
  } finally { await t.app.close(); }
});
