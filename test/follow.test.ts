import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';

test('following an announcement channel copies new posts into the follower channel; encrypted communities are refused', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false });
  const base = `http://localhost:${app.port}`;
  try {
    const pub = await reg(base, 'publisher'), fan = await reg(base, 'fanadmin'), reader = await reg(base, 'reader');
    // the publisher's community, with an announcement channel
    const news = (await call(base, 'POST', '/communities', pub.token, { name: 'News', privacy: 'open', encrypted: false })).data;
    const ann = (await call(base, 'POST', `/communities/${news.id}/channels`, pub.token, { name: 'updates', kind: 'announce' })).data;
    const general = news.channels[0];
    const { code } = (await call(base, 'POST', `/communities/${news.id}/invites`, pub.token, {})).data;
    await call(base, 'POST', `/invites/${code}/join`, fan.token);
    // the follower's own community
    const home = (await call(base, 'POST', '/communities', fan.token, { name: 'Home', privacy: 'open', encrypted: false })).data;
    const feed = home.channels[0];
    const { code: hc } = (await call(base, 'POST', `/communities/${home.id}/invites`, fan.token, {})).data;
    await call(base, 'POST', `/invites/${hc}/join`, reader.token);

    assert.equal((await call(base, 'POST', `/channels/${general.id}/follow`, fan.token, { targetChannelId: feed.id })).status, 404, 'only announcement channels can be followed');
    assert.equal((await call(base, 'POST', `/channels/${ann.id}/follow`, reader.token, { targetChannelId: feed.id })).status, 404, 'must be able to see the source');
    await call(base, 'POST', `/invites/${code}/join`, reader.token);
    assert.equal((await call(base, 'POST', `/channels/${ann.id}/follow`, reader.token, { targetChannelId: feed.id })).status, 403, 'needs manage channels in the target community');
    const enc = (await call(base, 'POST', '/communities', fan.token, { name: 'Vault', encrypted: true })).data;
    assert.equal((await call(base, 'POST', `/channels/${ann.id}/follow`, fan.token, { targetChannelId: enc.channels[0].id })).status, 400, 'never into an encrypted community');

    const f = await call(base, 'POST', `/channels/${ann.id}/follow`, fan.token, { targetChannelId: feed.id });
    assert.equal(f.status, 201);
    const list = (await call(base, 'GET', `/channels/${feed.id}/following`, fan.token)).data.following;
    assert.deepEqual(list.map((x: any) => `${x.community}#${x.channel}`), ['News#updates']);

    assert.equal((await call(base, 'POST', `/channels/${ann.id}/messages`, pub.token, { content: 'Version 2 is out', nonce: 'n1' })).status, 201);
    const got = (await call(base, 'GET', `/channels/${feed.id}/messages`, reader.token)).data;
    const copy = (got.messages ?? got).find((m: any) => m.content === 'Version 2 is out');
    assert.ok(copy, 'copied into the follower channel and readable by its members');
    assert.deepEqual({ community: copy.crosspost.community, channel: copy.crosspost.channel }, { community: 'News', channel: 'updates' });

    assert.equal((await call(base, 'DELETE', `/channels/${ann.id}/follow/${feed.id}`, fan.token)).status, 200);
    await call(base, 'POST', `/channels/${ann.id}/messages`, pub.token, { content: 'Version 3 is out', nonce: 'n2' });
    const after = (await call(base, 'GET', `/channels/${feed.id}/messages`, reader.token)).data;
    assert.ok(!(after.messages ?? after).some((m: any) => m.content === 'Version 3 is out'), 'unfollowing stops copies');
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
