import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore plain JS module shared with the browser
import { ROUND_MS, WORDS, roundText, parseRound, isGuess, judge, hintFor, pack, unpack, seal, unseal, newKey } from '../public/assets/draw-rules.js';
import { createApp } from '../src/server.ts';
import { call, reg, listen, sleep } from './helpers.ts';

const k = newKey();
test('draw and guess: a round can be read back, and ordinary messages are not rounds', () => {
  const r = { k, n: [3, 5], sc: { mia_m: 50 } };
  assert.deepEqual(parseRound(roundText(r)), r);
  const done = { ...r, a: 'ice cream', by: 'leo_l', d: pack([[0, 1, 10, 10, 20, 20]]) };
  assert.deepEqual(parseRound(roundText(done)), done);
  for (const t of ['hello', '🎨 Guess my drawing', '🎨 Guess my drawing\nnot json', '🎨 Guess my drawing\n{"k":1}', '🎨 Guess my drawing\n{"k":"short","n":[3],"sc":{}}', `🎨 Guess my drawing\n{"k":"${k}","n":[3],"sc":{"a":"<img>"}}`]) assert.equal(parseRound(t), null, t);
});

test('draw and guess: guesses forgive case, spacing and punctuation but not other words', () => {
  for (const g of ['Ice Cream', ' ice cream! ', 'icecream', 'ICE-CREAM']) assert.ok(isGuess(g, 'ice cream'), g);
  for (const g of ['ice', 'ice creams', 'is it ice cream', '']) assert.ok(!isGuess(g, 'ice cream'), g);
});

test('draw and guess: the first right answer in time wins, never the artist', () => {
  const start = { id: 'r', seq: 5, authorId: 'mia', createdAt: 1000 };
  const m = (seq: number, authorId: string, content: string, at = 2000, extra = {}) => ({ id: 'm' + seq, seq, authorId, author: authorId, content, createdAt: at, ...extra });
  const all = [m(4, 'old', 'cat', 900), m(6, 'mia', 'cat'), m(7, 'x', 'dog'), m(8, 'y', 'cat', 2000, { deleted: true }), m(9, 'leo', 'Cat!', 11_000), m(10, 'eve', 'cat', 12_000)];
  assert.deepEqual(judge(start, 'cat', all), { by: 'leo', points: 90 });
  assert.equal(judge(start, 'cat', [m(6, 'leo', 'cat', 1001 + ROUND_MS)]), null);
});

test('draw and guess: hints show the shape, then a few letters, never the whole word', () => {
  assert.equal(hintFor('ice cream', 0), '___ _____');
  for (const w of WORDS) assert.ok(hintFor(w, ROUND_MS).includes('_'), w);
  assert.ok(hintFor('elephant', ROUND_MS * 0.8).replace(/_/g, '').length >= 1);
});

test('draw and guess: the kept drawing fits in a message however much was drawn', () => {
  const busy = Array.from({ length: 200 }, (_, s) => [s % 8, s % 4, ...Array.from({ length: 800 }, (_, i) => (i * 7 + s) % 700)]);
  const d = pack(busy); assert.ok(d.length <= 3000, String(d.length)); assert.ok(unpack(d).length > 0);
  assert.deepEqual(unpack(pack([[1, 2, 0, 0, 450, 350]])), [[1, 2, 0, 0, 450, 350]]);
  for (const bad of ['', 'zz', '9.9.a', '0.0.1', 'x'.repeat(10)]) assert.ok(Array.isArray(unpack(bad)));
});

test('draw and guess: live strokes can only be read with the round key and for that round', async () => {
  const box = await seal(k, 'round-1', { p: [1, 2] });
  assert.match(box, /^[\w-]+$/); assert.deepEqual(await unseal(k, 'round-1', box), { p: [1, 2] });
  assert.equal(await unseal(k, 'round-2', box), null); assert.equal(await unseal(newKey(), 'round-1', box), null); assert.equal(await unseal(k, 'round-1', 'rubbish'), null);
});

test('draw and guess: the server passes on only the artist\'s strokes, to people in the chat', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
  try {
    const [a, z, o] = [await reg(base, 'mia_m'), await reg(base, 'leo_l'), await reg(base, 'eve_e')];
    const c = (await call(base, 'POST', '/communities', a.token, { name: 'Gang', encrypted: false })).data, ch = c.channels[0].id, code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
    await call(base, 'POST', `/invites/${code}/join`, z.token);
    const round = (await call(base, 'POST', `/channels/${ch}/messages`, a.token, { content: roundText({ k: newKey(), n: [3], sc: {} }) })).data;
    // an unencrypted rune, so that the message can be posted without a device
    const [A, Z, O] = [listen(app.port, a.token), listen(app.port, z.token), listen(app.port, o.token)];
    for (const x of [A, Z, O]) await x.waitFor((e) => e.type === 'ready');
    const live = (who: typeof A, data: string, messageId = round.id) => who.send({ type: 'game.live', channelId: ch, messageId, data });
    live(Z, 'forged'); live(O, ''); live(A, 'bad data!'); live(A, 'x'.repeat(25_000)); live(A, 'stray', 'nope'); await sleep(100);
    live(A, 'strokes'); const got = await Z.waitFor((e) => e.type === 'game.live'); assert.deepEqual([got.data, got.userId, got.messageId], ['strokes', a.id, round.id]);
    live(Z, ''); assert.equal((await A.waitFor((e) => e.type === 'game.live' && e.userId === z.id)).data, '');
    await sleep(100);
    assert.deepEqual(Z.events.filter((e) => e.type === 'game.live').map((e) => e.data), ['strokes', '']);
    assert.equal(O.events.filter((e) => e.type === 'game.live').length, 0, 'not a member: hears nothing');
    for (const x of [A, Z, O]) x.ws.close();
  } finally { await app.close(); }
});
