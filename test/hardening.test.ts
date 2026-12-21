import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { fetchPreview, isPrivateIp } from '../src/preview.ts';
import { call, reg } from './helpers.ts';

test('link previews refuse every spelling of a private address', async () => {
  for (const ip of ['::ffff:7f00:1', '::ffff:127.0.0.1', '0:0:0:0:0:ffff:7f00:0001', '::7f00:1', '::ffff:a00:1', '::ffff:c0a8:101', '::', '::1', 'fd00::1', 'fe80::1', 'fe80::1%en0', 'fec0::1', 'ff02::1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:0:1::', '2001:db8::1'])
    assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['2606:4700::1111', '2001:4860:4860::8888', '::ffff:808:808', '8.8.8.8']) assert.equal(isPrivateIp(ip), false, ip);
  for (const u of ['http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/', 'http://[::1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://localhost/']) await assert.rejects(fetchPreview(u), /blocked address/, u);
});

test('auto-moderation and timeouts apply to edits, not only to new messages', async () => {
  const app = await createApp({ rateLimit: false }), b = `http://localhost:${app.port}`;
  try {
    const o = await reg(b, 'edit_owner'), m = await reg(b, 'edit_member');
    const cid = (await call(b, 'POST', '/communities', o.token, { name: 'E', encrypted: false })).data.id;
    await call(b, 'PUT', `/communities/${cid}/automod`, o.token, { words: ['badword'], blockLinks: true });
    const code = (await call(b, 'POST', `/communities/${cid}/invites`, o.token, {})).data.code; await call(b, 'POST', `/invites/${code}/join`, m.token);
    const ch = (await call(b, 'GET', '/communities', m.token)).data.communities[0].channels[0].id;
    const x = (await call(b, 'POST', `/channels/${ch}/messages`, m.token, { content: 'fine' })).data;
    for (const content of ['a BadWord', 'see https://x.example']) assert.equal((await call(b, 'PATCH', `/messages/${x.id}`, m.token, { content })).status, 422);
    assert.equal((await call(b, 'PATCH', `/messages/${x.id}`, m.token, { content: 'still fine' })).status, 200);
    assert.equal((await call(b, 'POST', `/communities/${cid}/members/${m.id}/timeout`, o.token, { minutes: 5 })).status, 200);
    assert.equal((await call(b, 'PATCH', `/messages/${x.id}`, m.token, { content: 'talking anyway' })).status, 403);
  } finally { await app.close(); }
});
