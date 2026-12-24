// The app sends a message again when the answer got lost. The server already has it then, so asking twice must be harmless.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

async function setup() {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
  const owner = await reg(base, 'olivia'), pete = await reg(base, 'pete');
  const comm = (await call(base, 'POST', '/communities', owner.token, { name: 'Hall', encrypted: false })).data;
  const code = (await call(base, 'POST', `/communities/${comm.id}/invites`, owner.token, {})).data.code;
  await call(base, 'POST', `/invites/${code}/join`, pete.token);
  return { app, base, owner, pete, comm, ch: comm.channels[0].id as string };
}
const count = async (t: any) => (await call(t.base, 'GET', `/channels/${t.ch}/messages`, t.owner.token)).data.messages.filter((m: any) => m.authorId === t.pete.id).length;

test('a retry in slowmode gets the message that was already posted', async () => {
  const t = await setup();
  try {
    assert.equal((await call(t.base, 'PATCH', `/channels/${t.ch}`, t.owner.token, { slowmode: 60 })).status, 200);
    const say = () => call(t.base, 'POST', `/channels/${t.ch}/messages`, t.pete.token, { content: 'hello', nonce: 'n-1' });
    const first = await say(), again = await say();
    assert.equal(first.status, 201); assert.equal(again.status, 200, JSON.stringify(again.data)); assert.equal(again.data.id, first.data.id);
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.pete.token, { content: 'more', nonce: 'n-2' })).status, 429, 'slowmode still applies to new messages');
    assert.equal(await count(t), 1);
  } finally { await t.app.close(); }
});

test('retries never count as spam and never time somebody out', async () => {
  const t = await setup();
  try {
    assert.equal((await call(t.base, 'PUT', `/communities/${t.comm.id}/automod`, t.owner.token, { spam: true, timeoutMinutes: 10 })).status, 200);
    for (let i = 0; i < 8; i++) { const r = await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.pete.token, { content: 'on my way', nonce: 'same' }); assert.equal(r.status, i ? 200 : 201, `try ${i}: ${JSON.stringify(r.data)}`); }
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.pete.token, { content: 'here now', nonce: 'next' })).status, 201, 'not timed out');
    assert.equal(await count(t), 2);
  } finally { await t.app.close(); }
});

test('a retry is answered after a timeout, but not once the channel is out of reach, and a nonce means one channel', async () => {
  const t = await setup();
  try {
    const send = (ch: string) => call(t.base, 'POST', `/channels/${ch}/messages`, t.pete.token, { content: 'hi', nonce: 'x' });
    assert.equal((await send(t.ch)).status, 201);
    const other = (await call(t.base, 'POST', `/communities/${t.comm.id}/channels`, t.owner.token, { name: 'other' })).data.id;
    const reused = await send(other); assert.equal(reused.status, 409, 'the same nonce somewhere else must not claim success');
    await call(t.base, 'POST', `/communities/${t.comm.id}/members/${t.pete.id}/timeout`, t.owner.token, { minutes: 5 });
    assert.equal((await send(t.ch)).status, 200, 'it was posted before the timeout');
    await call(t.base, 'PUT', `/channels/${t.ch}/overrides`, t.owner.token, { overrides: [{ roleId: 'everyone', view: -1, send: 0 }] });
    assert.equal((await send(t.ch)).status, 404, 'no peeking into a channel that was closed to you');
  } finally { await t.app.close(); }
});
