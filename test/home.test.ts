import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { addDays, calendar } from '../src/when.ts';
import { call, reg, listen, sleep } from './helpers.ts';

async function setup() {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`, go = (u: any, m: string, p: string, b?: any) => call(base, m, p, u.token, b);
  const owner = await reg(base, 'olivia'), pete = await reg(base, 'pete'), sam = await reg(base, 'sam');
  const comm = (await go(owner, 'POST', '/communities', { name: 'Hall', encrypted: false })).data, code = (await go(owner, 'POST', `/communities/${comm.id}/invites`, {})).data.code;
  for (const u of [pete, sam]) await go(u, 'POST', `/invites/${code}/join`);
  const say = async (u: any, ch: string, content: string, more = {}) => (await go(u, 'POST', `/channels/${ch}/messages`, { content, ...more })).data;
  return { app, base, go, owner, pete, sam, comm, ch: comm.channels[0].id as string, say, home: async (u: any) => (await go(u, 'GET', '/home')).data };
}

test('home finds what was meant for you, and nothing you may not see', async () => {
  const t = await setup();
  try {
    const mine = await t.say(t.pete, t.ch, 'who has the ladder?'); await t.say(t.sam, t.ch, 'I do', { replyTo: mine.id }); await t.say(t.sam, t.ch, '@pete come over'); await t.say(t.sam, t.ch, '@peter is somebody else'); await t.say(t.pete, t.ch, '@pete talking to myself');
    let h = await t.home(t.pete); assert.deepEqual(h.mentions.map((m: any) => [m.why, m.text, m.isNew]), [['mention', '@pete come over', true], ['reply', 'I do', true]]);
    const closed = (await t.go(t.owner, 'POST', `/communities/${t.comm.id}/channels`, { name: 'staff' })).data.id; await t.go(t.owner, 'PUT', `/channels/${closed}/overrides`, { overrides: [{ roleId: 'everyone', view: -1 }] }); await t.say(t.owner, closed, '@pete must not know');
    assert.ok(!JSON.stringify(await t.home(t.pete)).includes('must not know'));
    await t.go(t.pete, 'POST', '/blocks/' + t.sam.id); assert.equal((await t.home(t.pete)).mentions.length, 0, 'nothing from somebody they blocked');
  } finally { await t.app.close(); }
});

test('saved messages are bookmarks, not copies', async () => {
  const t = await setup();
  try {
    const a = await t.say(t.sam, t.ch, 'the recipe'), b = await t.say(t.sam, t.ch, 'the other one'); assert.equal((await t.go(t.pete, 'POST', '/me/saved', { messageIds: [a.id, b.id, a.id, crypto.randomUUID()] })).data.saved, 2);
    let h = await t.home(t.pete); assert.deepEqual(h.saved.map((s: any) => s.text).sort(), ['the other one', 'the recipe']); assert.equal((await t.home(t.sam)).saved.length, 0);
    await t.go(t.sam, 'DELETE', `/messages/${a.id}`); h = await t.home(t.pete); assert.deepEqual(h.saved.find((s: any) => s.messageId === a.id).available, false); assert.ok(!JSON.stringify(h).includes('the recipe'));
    await t.go(t.owner, 'PUT', `/channels/${t.ch}/overrides`, { overrides: [{ roleId: 'everyone', view: -1 }] }); assert.ok(!JSON.stringify(await t.home(t.pete)).includes('the other one'), 'the channel closed to them');
    assert.equal((await t.go(t.pete, 'POST', '/me/saved', { messageIds: [b.id] })).status, 404); await t.go(t.pete, 'DELETE', `/me/saved/${b.id}`); assert.equal((await t.home(t.pete)).saved.length, 1);
  } finally { await t.app.close(); }
});

test('taking part in a thread follows it, until you say otherwise', async () => {
  const t = await setup();
  try {
    const m = await t.say(t.owner, t.ch, 'trip?'), th = (await t.go(t.owner, 'POST', `/messages/${m.id}/thread`, { name: 'Trip' })).data.id; await t.say(t.pete, th, 'yes'); await t.say(t.sam, th, 'me too');
    assert.equal((await t.home(t.pete)).threads[0].unread, 1); assert.equal((await t.home(t.owner)).threads[0].name, 'Trip');
    await t.go(t.pete, 'DELETE', `/threads/${th}/follow`); await t.say(t.pete, th, 'one more thing'); assert.equal((await t.home(t.pete)).threads.length, 0, 'writing again does not undo it');
    const of = async (u: any) => (await t.go(u, 'GET', '/communities')).data.communities[0].channels.find((c: any) => c.id === th).following; assert.equal(await of(t.pete), false); assert.equal(await of(t.sam), true);
  } finally { await t.app.close(); }
});

test('a forum post gets its answer from the person who asked, and loses it when the answer is deleted', async () => {
  const t = await setup();
  try {
    const forum = (await t.go(t.owner, 'POST', `/communities/${t.comm.id}/channels`, { name: 'help', kind: 'forum' })).data.id, post = (await t.go(t.pete, 'POST', `/channels/${forum}/posts`, { title: 'How?' })).data.id; await t.say(t.pete, post, 'How do I?'); const a = await t.say(t.sam, post, 'Like this');
    assert.equal((await t.go(t.sam, 'PUT', `/threads/${post}/answer`, { messageId: a.id })).status, 403); assert.equal((await t.go(t.pete, 'PUT', `/threads/${post}/answer`, { messageId: a.id })).status, 200);
    const now = async () => (await t.go(t.sam, 'GET', '/communities')).data.communities[0].channels.find((c: any) => c.id === post).answerId; assert.equal(await now(), a.id);
    const other = await t.say(t.sam, t.ch, 'elsewhere'); assert.equal((await t.go(t.pete, 'PUT', `/threads/${post}/answer`, { messageId: other.id })).status, 400); await t.go(t.sam, 'DELETE', `/messages/${a.id}`); assert.equal(await now(), null);
  } finally { await t.app.close(); }
});

test('repeating events stay at the same time of day when the clocks change', () => {
  const at = (s: string) => Date.parse(s), iso = (t: number) => new Date(t).toISOString();
  assert.equal(iso(addDays(at('2027-03-25T19:00:00Z'), 7, 'Europe/London')), '2027-04-01T18:00:00.000Z'); assert.equal(iso(addDays(at('2027-10-28T18:00:00Z'), 7, 'Europe/London')), '2027-11-04T19:00:00.000Z');
  assert.equal(iso(addDays(at('2027-03-11T00:30:00Z'), 7, 'America/New_York')), '2027-03-17T23:30:00.000Z'); assert.equal(iso(addDays(at('2027-03-25T19:00:00Z'), 7, 'UTC')), '2027-04-01T19:00:00.000Z');
  assert.equal(iso(addDays(at('2027-03-27T01:30:00Z'), 1, 'Europe/London')), '2027-03-28T01:30:00.000Z', '01:30 does not exist that night, so it is 02:30'); assert.equal(iso(addDays(at('2027-10-30T00:30:00Z'), 1, 'Europe/London')), '2027-10-31T00:30:00.000Z', '01:30 happens twice: the first');
});

test('events: maybe, a new time, calling one off, and a calendar file', async () => {
  const t = await setup();
  try {
    const start = Date.now() + 2 * 86400_000, made = (await t.go(t.owner, 'POST', `/communities/${t.comm.id}/events`, { title: 'Quiz; night', description: 'Bring, pens', startsAt: start, endsAt: start + 3600_000, count: 3, everyDays: 7, timeZone: 'Europe/London' })).data; assert.equal(made.ids.length, 3);
    assert.equal((await t.go(t.owner, 'POST', `/communities/${t.comm.id}/events`, { title: 'x', startsAt: start, timeZone: 'Mars/Base' })).status, 400);
    assert.deepEqual((await t.go(t.pete, 'PUT', `/events/${made.ids[1]}/rsvp`, { state: 'maybe' })).data, { going: false, mine: 'maybe', count: 0, maybe: 1, waiting: 0, ahead: null, remind: 10 }); await t.go(t.sam, 'PUT', `/events/${made.ids[1]}/rsvp`, { state: 'no' }); assert.equal((await t.go(t.sam, 'PUT', `/events/${made.ids[1]}/rsvp`, { state: 'perhaps' })).status, 400);
    const pete = await listen(t.app.port, t.pete.token) as any, sam = await listen(t.app.port, t.sam.token) as any; await sleep(50);
    assert.equal((await t.go(t.pete, 'PATCH', `/events/${made.ids[0]}`, { title: 'Mine' })).status, 403); const moved = await t.go(t.owner, 'PATCH', `/events/${made.ids[1]}`, { startsAt: start + 8 * 86400_000, scope: 'following' }); assert.equal(moved.data.changed, 2, 'this and the later one');
    const off = await t.go(t.owner, 'POST', `/events/${made.ids[1]}/cancel`, { note: 'No room' }); assert.equal(off.data.cancelled, 1); await sleep(80); const types = (c: any) => (c.events ?? c.msgs ?? c).filter?.((e: any) => String(e.type).startsWith('event.')).map((e: any) => e.type) ?? [];
    assert.deepEqual(types(pete), ['event.changed', 'event.cancelled']); assert.deepEqual(types(sam), [], 'somebody who is not coming is left alone');
    const list = (await t.go(t.pete, 'GET', `/communities/${t.comm.id}/events`)).data.events, gone = list.find((e: any) => e.id === made.ids[1]); assert.equal(gone.cancelled, true); assert.equal(gone.cancelNote, 'No room'); assert.equal((await t.go(t.pete, 'PUT', `/events/${gone.id}/rsvp`, {})).status, 400);
    const ics = await (await fetch(`${t.base}/api/communities/${t.comm.id}/events.ics`, { headers: { authorization: 'Bearer ' + t.pete.token } })).text(); assert.match(ics, /SUMMARY:Quiz\\; night\r\n/); assert.match(ics, /DESCRIPTION:Bring\\, pens/); assert.match(ics, /STATUS:CANCELLED/); assert.equal(ics.match(/BEGIN:VEVENT/g)!.length, 3);
  } finally { await t.app.close(); }
});
test('calendar lines are folded by bytes and never inside a character', () => {
  const c = calendar([{ id: 'a', title: '🎉'.repeat(60), startsAt: 0, changes: 0, updatedAt: 1 }]); for (const l of c.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75, l); assert.ok(c.replace(/\r\n /g, '').includes('🎉'.repeat(60)));
});
