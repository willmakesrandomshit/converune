import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, PNG, reg, sleep } from './helpers.ts';

test('Discord bridge: both sides opt in, messages go both ways, and the secret opens nothing else', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'cv-bridge-')), app = await createApp({ rateLimit: false, dataDir }), base = `http://localhost:${app.port}`;
  try {
    const a = await reg(base, 'maya'), b = await reg(base, 'sam'), c = (await call(base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data, ch = c.channels[0].id;
    const inv = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code; await call(base, 'POST', `/invites/${inv}/join`, b.token);
    assert.equal((await call(base, 'POST', `/channels/${ch}/bridge`, a.token)).status, 400, 'off until the operator turns it on');
    execFileSync(process.execPath, [join(import.meta.dirname, '../src/cli.ts'), 'bridge-secret'], { env: { ...process.env, DATA_DIR: dataDir } });
    const file = join(dataDir, 'bridge-secret'), secret = readFileSync(file, 'utf8'); assert.equal(statSync(file).mode & 0o777, 0o600);
    const bot = (m: string, p: string, body?: unknown, h = {}) => call(base, m, '/bridge' + p, secret, body, h);
    assert.equal((await call(base, 'POST', `/channels/${ch}/bridge`, b.token)).status, 403); assert.equal((await call(base, 'GET', '/bridge/events', a.token)).status, 404);
    const enc = (await call(base, 'POST', '/communities', a.token, { name: 'Secret' })).data; assert.equal((await call(base, 'POST', `/channels/${enc.channels[0].id}/bridge`, a.token)).status, 400);
    const code = (await call(base, 'POST', `/channels/${ch}/bridge`, a.token)).data.code;
    assert.equal((await bot('POST', '/link', { code: 'WRONG', channelId: '1234567', guildName: 'G', channelName: 'chat' })).status, 404);
    assert.equal((await bot('POST', '/link', { code: code.toLowerCase(), channelId: '1234567', guildName: 'Old place', channelName: 'chat' })).data.channel, 'general');
    assert.equal((await bot('POST', '/link', { code, channelId: '7654321', guildName: 'G', channelName: 'chat' })).status, 404, 'a code works once');
    assert.deepEqual((await call(base, 'GET', `/channels/${ch}/bridge`, a.token)).data.bridge.guild, 'Old place');

    // from Discord
    const as = `bridge:${secret}:1234567`; let ev = (await bot('GET', '/events')).data;
    const up = await (await fetch(`${base}/api/channels/${ch}/attachments?name=cat.png`, { method: 'POST', headers: { authorization: 'Bearer ' + as, 'content-type': 'image/png' }, body: PNG })).json() as any;
    const first = (await call(base, 'POST', `/channels/${ch}/messages`, as, { content: 'hi from over there', via: 'Kai \u202e', attachmentIds: [up.id] })).data;
    assert.deepEqual(first.via, { app: 'Discord', name: 'Kai' }); assert.equal(first.attachments.length, 1);
    for (let i = 0; i < 12; i++) assert.equal((await call(base, 'POST', `/channels/${ch}/messages`, as, { content: 'same', via: 'Kai' })).status, 201);
    assert.equal((await call(base, 'PATCH', `/messages/${first.id}`, as, { content: 'edited over there' })).status, 200);
    assert.equal((await call(base, 'POST', `/channels/${enc.channels[0].id}/messages`, as, { content: 'x' })).status, 404, 'only its own community');
    assert.equal((await call(base, 'GET', '/me', `bridge:${secret}:999`)).status, 401); assert.equal((await call(base, 'GET', '/me', 'bridge:nope:1234567')).status, 401);
    const faked = (await call(base, 'POST', `/channels/${ch}/messages`, b.token, { content: 'I am from Discord', via: 'Kai' })).data; assert.equal(faked.via, undefined);

    // to Discord
    ev = (await bot('GET', `/events?after=${ev.cursor}&links=${ev.mark}`)).data; assert.deepEqual(ev.messages.map((m: any) => [m.name, m.content]), [['sam', 'I am from Discord']], 'its own messages do not come back');
    const pending = bot('GET', `/events?after=${ev.cursor}&links=${ev.mark}`); await sleep(100);
    const m = (await call(base, 'POST', `/channels/${ch}/messages`, b.token, { content: 'reply', replyTo: first.id })).data; const got = (await pending).data;
    assert.equal(got.messages[0].content, 'reply'); assert.equal(got.messages[0].reply.name, 'Kai');
    await call(base, 'DELETE', `/messages/${m.id}`, b.token); assert.equal((await bot('GET', `/events?after=${got.cursor}`)).data.messages[0].deleted, true);
    const guest = (await call(base, 'POST', '/register', null, { quick: true, name: 'Wren', invite: inv })).data; await call(base, 'POST', `/invites/${inv}/join`, guest.token);
    const cur = (await bot('GET', '/events')).data.cursor; await call(base, 'POST', `/channels/${ch}/messages`, guest.token, { content: 'free stuff https://x.example' });
    assert.equal((await bot('GET', `/events?after=${cur}`)).data.messages[0].held, true);
    await call(base, 'DELETE', `/channels/${ch}/bridge`, a.token); assert.equal((await bot('GET', '/events')).data.links.length, 0); assert.equal((await call(base, 'POST', `/channels/${ch}/messages`, as, { content: 'x' })).status, 401);
  } finally { await app.close(); rmSync(dataDir, { recursive: true, force: true }); }
});
