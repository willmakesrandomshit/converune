import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/server.ts';
import { readWants, worthTelling } from '../src/push.ts';
import { call, listen, reg, sleep } from './helpers.ts';

test('what is worth a buzz: mutes, levels, quiet hours across midnight, and large runes', () => {
  const ch = randomUUID(), rune = randomUUID(), at = (o: any = {}) => ({ channel: ch, rune, dm: false, mention: false, crowd: false, ...o }), w = (o: any = {}) => readWants(o), noon = Date.UTC(2026, 0, 1, 12);
  assert.equal(worthTelling(w(), at(), noon), true); assert.equal(worthTelling(w(null), at(), noon), true); assert.equal(worthTelling(w(), at({ crowd: true }), noon), false, 'chatter in a crowd'); assert.equal(worthTelling(w(), at({ crowd: true, mention: true }), noon), true); assert.equal(worthTelling(w({ channels: { [ch]: 'all' } }), at({ crowd: true }), noon), true, 'asked for');
  for (const m of [ch, rune]) assert.equal(worthTelling(w({ muted: [m] }), at({ mention: true }), noon), false); assert.equal(worthTelling(w({ level: 'none', channels: { [ch]: 'all' } }), at({ dm: true }), noon), false);
  assert.equal(worthTelling(w({ level: 'mentions' }), at(), noon), false); assert.equal(worthTelling(w({ level: 'mentions' }), at({ mention: true }), noon), true); assert.equal(worthTelling(w({ level: 'mentions' }), at({ dm: true }), noon), true); assert.equal(worthTelling(w({ channels: { [ch]: 'none' } }), at({ mention: true }), noon), false);
  const night = w({ quiet: [22 * 60, 7 * 60, 120] }); assert.equal(worthTelling(night, at({ dm: true }), Date.UTC(2026, 0, 1, 21)), false, '23:00 there'); assert.equal(worthTelling(night, at({ dm: true }), Date.UTC(2026, 0, 1, 4, 59)), false); assert.equal(worthTelling(night, at({ dm: true }), Date.UTC(2026, 0, 1, 5)), true, '07:00 there');
  assert.deepEqual(readWants({ level: 'x', channels: { nope: 'none' }, muted: ['nope', 5], quiet: ['a'] }), { level: 'all', channels: {}, muted: [], snoozed: {}, quiet: null });
  const nap = w({ snoozed: { [ch]: noon, nope: 5, [rune]: 'x' } }); assert.deepEqual(nap.snoozed, { [ch]: noon }); assert.equal(worthTelling(nap, at({ dm: true }), noon - 1), false, 'snoozed'); assert.equal(worthTelling(nap, at({ dm: true }), noon), true, 'awake again');
});

test('push: kept for a day, a pocketed phone counts as away, chatter never swallows a mention, mutes hold with the app closed, and calls ring', async () => {
  const hits: any[] = [], svc = createServer((q, r) => { q.resume(); hits.push([q.url, q.headers]); r.writeHead(201); r.end(); }); await new Promise<void>((d) => svc.listen(0, '127.0.0.1', d)); const at = (p: string) => `http://127.0.0.1:${(svc.address() as AddressInfo).port}/${p}`;
  const app = await createApp({ rateLimit: false, allowPrivateFetch: true }), base = `http://localhost:${app.port}`; try {
    const a = await reg(base, 'mia_m'), b = await reg(base, 'leo_l'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Gang', encrypted: false })).data, ch = c.channels[0].id, code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code; await call(base, 'POST', `/invites/${code}/join`, b.token);
    const sub = (wants?: any) => call(base, 'POST', '/push/subscribe', b.token, { endpoint: at('leo'), wants }), say = async (content: string, more: any = {}) => { const r = await call(base, 'POST', `/channels/${ch}/messages`, a.token, { content, ...more }); assert.equal(r.status, 201); await sleep(120); return r.data; }; assert.equal((await sub()).status, 201);
    await say('hello'); assert.equal(hits.length, 1); assert.equal(hits[0][1].ttl, '86400'); assert.equal(hits[0][1].urgency, 'normal'); await say('more chatter'); assert.equal(hits.length, 1, 'chatter: once in five minutes');
    await say('@leo_l look'); assert.equal(hits.length, 2, 'a mention comes through all the same'); assert.equal(hits[1][1].urgency, 'high');
    const w = listen(app.port, b.token); await w.waitFor((e: any) => e.type === 'ready');
    const mine = (await call(base, 'POST', `/channels/${ch}/messages`, b.token, { content: 'my words' })).data; await sleep(15_100); await say('answer', { replyTo: mine.id }); assert.equal(hits.length, 2, 'looking at it: no push'); assert.equal((await call(base, 'GET', '/communities', b.token)).data.communities[0].channels[0].mentions, 2, 'an answer to you counts as meant for you');
    w.ws.send(JSON.stringify({ type: 'away', on: true })); await sleep(80); await say('and again', { replyTo: mine.id }); assert.equal(hits.length, 3, 'connected, but in a pocket');
    const dm = (await call(base, 'POST', '/dms', a.token, { usernames: ['leo_l'] })).data, before = hits.length; assert.ok((await call(base, 'POST', `/dms/${dm.id}/call`, a.token, {})).status < 300); await sleep(150); assert.equal(hits.length, before + 1, 'a call rings a phone in a pocket');
    assert.equal((await sub({ muted: [c.id] })).status, 201); await sleep(15_100); await say('@leo_l muted'); assert.equal(hits.length, 4, 'muted holds with the app closed'); w.ws.close();
  } finally { await app.close(); svc.close(); }
});
