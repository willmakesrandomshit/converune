import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
import { e2eeClient } from './e2ee-helpers.ts';

async function setup(opts = {}) {
  const app = await createApp({ rateLimit: false, ...opts });
  return { app, base: `http://localhost:${app.port}` };
}
async function newDm(base: string, from: any, fromClient: any, names: string[]) {
  const dm = (await call(base, 'POST', '/dms', from.token, { usernames: names })).data;
  assert.equal(dm.e2ee, true); assert.equal(dm.ready, false);
  await fromClient.c.setupGroup(dm);
  return dm;
}
const msgs = async (base: string, user: any, ch: string) => (await call(base, 'GET', `/channels/${ch}/messages`, user.token)).data.messages;

test('e2ee DM: real MLS group, server stores only ciphertext, plaintext is refused', async () => {
  const { app, base } = await setup();
  const alice = await reg(base, 'alice'), bob = await reg(base, 'bob');
  const A = await e2eeClient(base, alice), B = await e2eeClient(base, bob);
  const dm = await newDm(base, alice, A, ['bob']);
  assert.deepEqual(await B.c.syncWelcomes(), [dm.id]);

  const sent = await A.c.send(dm.id, dm.channelId, { t: 'm', text: 'the secret plan' });
  assert.ok(sent.ciphertext && sent.content === '', 'server row has ciphertext and no content');
  assert.ok(!JSON.stringify(sent).includes('secret plan'));
  const view = await B.c.view(dm.id, await msgs(base, bob, dm.channelId));
  assert.equal(view.length, 1); assert.equal(view[0].content, 'the secret plan');
  // sender can still render own message from the local plaintext cache
  assert.equal((await A.c.view(dm.id, await msgs(base, alice, dm.channelId)))[0].content, 'the secret plan');

  // the server refuses plaintext in DMs, edits/reactions of ciphertext, and uploads
  assert.equal((await call(base, 'POST', `/channels/${dm.channelId}/messages`, alice.token, { content: 'plain', nonce: 'n1' })).status, 400);
  assert.equal((await call(base, 'PATCH', `/messages/${sent.id}`, alice.token, { content: 'edit' })).status, 400);
  assert.equal((await call(base, 'PUT', `/messages/${sent.id}/reactions/${encodeURIComponent('👍')}`, bob.token)).status, 400);
  assert.equal((await call(base, 'POST', `/channels/${dm.channelId}/attachments`, alice.token, {})).status, 400);
  // and ciphertext is refused in community channels
  const c = (await call(base, 'POST', '/communities', alice.token, { name: 'Hall', encrypted: false })).data;
  assert.equal((await call(base, 'POST', `/channels/${c.channels[0].id}/messages`, alice.token, { ciphertext: 'AAAA', nonce: 'n2' })).status, 400);
  // an outsider cannot read the ciphertext either
  const eve = await reg(base, 'eve');
  assert.ok([403, 404].includes((await call(base, 'GET', `/channels/${dm.channelId}/messages`, eve.token)).status));
  await app.close();
});

test('e2ee: SQLite file contains no plaintext (db, wal and shm scanned)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'converune-e2ee-'));
  const { app, base } = await setup({ dbPath: join(dir, 'c.db') });
  const alice = await reg(base, 'alice'), bob = await reg(base, 'bob');
  const A = await e2eeClient(base, alice), B = await e2eeClient(base, bob);
  const dm = await newDm(base, alice, A, ['bob']); await B.c.syncWelcomes();
  const MARK = 'zebra-unicorn-7731-plaintext-marker';
  await A.c.send(dm.id, dm.channelId, { t: 'm', text: MARK, reply: undefined });
  await B.c.send(dm.id, dm.channelId, { t: 'm', text: MARK + '-reply' });
  assert.equal((await B.c.view(dm.id, await msgs(base, bob, dm.channelId))).length, 2);
  // positive control: a plaintext community message IS visible in the file, so the scan can detect plaintext
  const c = (await call(base, 'POST', '/communities', alice.token, { name: 'Hall', encrypted: false })).data;
  await call(base, 'POST', `/channels/${c.channels[0].id}/messages`, alice.token, { content: 'control-plaintext-abc', nonce: 'x1' });
  await app.close();
  const hits = { marker: 0, control: 0 };
  for (const f of readdirSync(dir)) {
    const b = readFileSync(join(dir, f)); // includes -wal and -shm if present
    if (b.includes(MARK)) hits.marker++;
    if (b.includes('control-plaintext-abc')) hits.control++;
  }
  assert.equal(hits.marker, 0, 'DM plaintext must not appear anywhere on disk');
  assert.ok(hits.control > 0, 'scan self-check: community plaintext is found');
  rmSync(dir, { recursive: true, force: true });
});

test('e2ee group chat: replies, edits, reactions fold correctly; both devices converge; safety numbers match', async () => {
  const { app, base } = await setup();
  const [a, b, c] = [await reg(base, 'alice'), await reg(base, 'bob'), await reg(base, 'carol')];
  const A = await e2eeClient(base, a), B = await e2eeClient(base, b), C = await e2eeClient(base, c);
  const dm = await newDm(base, a, A, ['bob', 'carol']);
  assert.equal(dm.kind, 'group');
  await B.c.syncWelcomes(); await C.c.syncWelcomes();
  const m1 = await A.c.send(dm.id, dm.channelId, { t: 'm', text: 'hello group' });
  const m2 = await B.c.send(dm.id, dm.channelId, { t: 'm', text: 'hi alice', reply: { id: m1.id, author: 'alice', snippet: 'hello group' } });
  await C.c.send(dm.id, dm.channelId, { t: 'react', target: m1.id, emoji: '🎉', on: true });
  await B.c.send(dm.id, dm.channelId, { t: 'edit', target: m2.id, text: 'hi alice (edited)' });
  await A.c.send(dm.id, dm.channelId, { t: 'edit', target: m2.id, text: 'forged edit by non-author' }); // must be ignored
  for (const [user, cl] of [[a, A], [b, B], [c, C]] as const) {
    const v = await cl.c.view(dm.id, await msgs(base, user, dm.channelId));
    assert.equal(v.length, 2, 'event rows do not display as messages');
    assert.equal(v[0].content, 'hello group');
    assert.deepEqual(v[0].reactions, [{ emoji: '🎉', users: [c.id] }]);
    assert.equal(v[1].content, 'hi alice (edited)', 'only the author can edit');
    assert.equal(v[1].replyTo.id, m1.id);
  }
  const fps = await Promise.all([A, B, C].map((x) => x.c.fingerprint(dm.id)));
  assert.equal(new Set(fps).size, 1, 'all members compute the same safety number');
  await app.close();
});

test('e2ee: tampered ciphertext is rejected; a new device cannot read old history', async () => {
  const { app, base } = await setup();
  const alice = await reg(base, 'alice'), bob = await reg(base, 'bob');
  const A = await e2eeClient(base, alice), B = await e2eeClient(base, bob);
  const dm = await newDm(base, alice, A, ['bob']); await B.c.syncWelcomes();
  await A.c.send(dm.id, dm.channelId, { t: 'm', text: 'first' });
  const raw = await msgs(base, bob, dm.channelId);
  const bytes = Buffer.from(raw[0].ciphertext, 'base64'); bytes[bytes.length - 3] ^= 0xff;
  const tampered = { ...raw[0], id: 'tampered-id', ciphertext: bytes.toString('base64') };
  const v = await B.c.view(dm.id, [tampered]);
  assert.ok(v[0].lost, 'tampered message is not shown as readable text');
  assert.ok(!v[0].content.includes('first'));
  // genuine message still decrypts afterwards (tampering did not corrupt group state)
  assert.equal((await B.c.view(dm.id, raw))[0].content, 'first');
  // a second device for bob (fresh storage) was never added to the group, so it cannot read history
  const B2 = await e2eeClient(base, bob);
  assert.equal(await B2.c.hasGroup(dm.id), false);
  assert.deepEqual(await B2.c.syncWelcomes(), []);
  await assert.rejects(() => B2.c.fingerprint(dm.id));
  await app.close();
});

test('e2ee: key package identity must match the account it was served for', async () => {
  const { app, base } = await setup();
  const alice = await reg(base, 'alice'), bob = await reg(base, 'bob'), mallory = await reg(base, 'mallory');
  const A = await e2eeClient(base, alice);
  await e2eeClient(base, bob);
  // mallory uploads key packages whose credentials claim to be bob
  await e2eeClient(base, { token: mallory.token, id: bob.id });
  const dm = (await call(base, 'POST', '/dms', alice.token, { usernames: ['mallory'] })).data;
  await assert.rejects(() => A.c.setupGroup(dm), /identity does not match/);
  // and a user who never opened the client cannot be messaged yet
  const carol = await reg(base, 'carol');
  const dm2 = (await call(base, 'POST', '/dms', alice.token, { usernames: ['carol'] })).data;
  await assert.rejects(() => A.c.setupGroup(dm2), /not set up encryption/);
  void carol;
  await app.close();
});

test('e2ee: setup rules, idempotent sends, blocking, account deletion wipes ciphertext', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'converune-e2ee-'));
  const { app, base } = await setup({ dbPath: join(dir, 'c.db') });
  const alice = await reg(base, 'alice'), bob = await reg(base, 'bob');
  const A = await e2eeClient(base, alice), B = await e2eeClient(base, bob);
  const dm = (await call(base, 'POST', '/dms', alice.token, { usernames: ['bob'] })).data;
  // posting before encryption is set up is refused; only the creator can set it up; no double setup
  assert.equal((await call(base, 'POST', `/channels/${dm.channelId}/messages`, alice.token, { ciphertext: 'AAAA', nonce: 'z' })).status, 409);
  assert.equal((await call(base, 'POST', `/dms/${dm.id}/mls`, bob.token, { welcome: 'AAAA', devices: [B.c.deviceId] })).status, 403);
  await A.c.setupGroup(dm);
  await assert.rejects(() => A.c.setupGroup(dm), /already set up|409|encryption/);
  await B.c.syncWelcomes();
  // the same nonce never duplicates a message
  const r1 = await call(base, 'POST', `/channels/${dm.channelId}/messages`, alice.token, { ciphertext: Buffer.from('opaque').toString('base64'), nonce: 'same' });
  const r2 = await call(base, 'POST', `/channels/${dm.channelId}/messages`, alice.token, { ciphertext: Buffer.from('opaque').toString('base64'), nonce: 'same' });
  assert.equal(r1.status, 201); assert.equal(r2.status, 200); assert.equal(r1.data.id, r2.data.id);
  // blocking stops new encrypted messages
  await call(base, 'POST', `/blocks/${alice.id}`, bob.token);
  assert.equal((await call(base, 'POST', `/channels/${dm.channelId}/messages`, alice.token, { ciphertext: Buffer.from('x').toString('base64'), nonce: 'blk' })).status, 403);
  // deleting alice wipes her ciphertext and device material
  const sent = await B.c.send(dm.id, dm.channelId, { t: 'm', text: 'x' }).catch(() => null); void sent;
  assert.equal((await call(base, 'DELETE', '/me', alice.token, { password: 'correct-horse-battery' })).status, 200);
  await app.close();
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(dir, 'c.db'));
  assert.equal((db.prepare('SELECT COUNT(*) n FROM messages WHERE author_id = ? AND length(ciphertext) > 0').get(alice.id) as any).n, 0);
  assert.equal((db.prepare('SELECT COUNT(*) n FROM devices WHERE user_id = ?').get(alice.id) as any).n, 0);
  assert.equal((db.prepare('SELECT COUNT(*) n FROM key_packages WHERE user_id = ?').get(alice.id) as any).n, 0, 'key packages cascade-deleted');
  db.close(); rmSync(dir, { recursive: true, force: true });
});

test('DM changes: verified device, private history, stale sends, group friend and sender on two devices', async () => {
  const {app,base} = await setup();
  try {
    const [a,b,c,d] = await Promise.all(['alice','bob','carol','dave'].map(name => reg(base,name)));
    const [A,B,C,D] = await Promise.all([a,b,c,d].map(u => e2eeClient(base,u)));
    const dm = await newDm(base,a,A,['bob','carol']);
    await B.c.syncWelcomes(); await C.c.syncWelcomes();
    const old = await B.c.send(dm.id,dm.channelId,{t:'m',text:'before'});
    const other = await e2eeClient(base,b);
    await B.c.addToDm(dm.id,'bob',other.c.deviceId);
    assert.deepEqual(await other.c.syncWelcomes(),[dm.id]);
    assert.equal((await other.c.decrypt(dm.id,old)).t,'lost');
    await assert.rejects(A.c.send(dm.id,dm.channelId,{t:'m',text:'stale'}),/membership/);
    await A.c.syncDm(dm.id);
    assert.equal((await A.c.decrypt(dm.id,old)).text,'before');
    const mid = await other.c.send(dm.id,dm.channelId,{t:'m',text:'linked'});
    assert.equal((await B.c.decrypt(dm.id,mid)).text,'linked');
    await assert.rejects(A.c.addToDm(dm.id,'dave'),/friend/);
    await A.api('POST','/friends',{username:'dave'});
    await D.api('POST','/friends',{username:'alice'});
    await A.c.addToDm(dm.id,'dave');
    assert.deepEqual(await D.c.syncWelcomes(),[dm.id]);
    assert.equal((await D.c.decrypt(dm.id,mid)).t,'lost');
    const latest = await D.c.send(dm.id,dm.channelId,{t:'m',text:'joined'});
    for (const client of [A,B,other,C]) {
      await client.c.syncDm(dm.id);
      assert.equal((await client.c.decrypt(dm.id,latest)).text,'joined');
      assert.equal(await client.c.fingerprint(dm.id),await D.c.fingerprint(dm.id));
    }
  } finally {await app.close();}
});

test('DM replacement requires an active request, expires on cancellation and excludes previous devices',async () => {
  const {app,base} = await setup();
  try {
    const a = await reg(base,'alpha'), b = await reg(base,'bravo');
    const A = await e2eeClient(base,a), B = await e2eeClient(base,b);
    const dm = await newDm(base,a,A,[b.name]);
    await B.c.syncWelcomes();
    const old = await A.c.send(dm.id,dm.channelId,{t:'m',text:'history'});
    const other = await e2eeClient(base,b);
    const device = other.c.deviceId, path = '/e2ee/'+dm.id+'/recovery';
    await other.api('POST',path,{device});
    await other.api('DELETE',path);
    const replace = () => A.c.changeDevice(dm.id,false,'recover',device,b.name,b.id);
    await assert.rejects(replace(),/active request/);
    await other.api('POST',path,{device});
    await replace();
    assert.deepEqual(await other.c.syncWelcomes(),[dm.id]);
    assert.equal((await other.c.decrypt(dm.id,old)).t,'lost');
    const m = await A.c.send(dm.id,dm.channelId,{t:'m',text:'recovered'});
    assert.equal((await other.c.decrypt(dm.id,m)).text,'recovered');
    assert.equal((await B.c.decrypt(dm.id,m)).t,'lost');
    await assert.rejects(B.c.send(dm.id,dm.channelId,{t:'m',text:'obsolete'}),/membership/);
    const third = await e2eeClient(base,b);
    await other.c.changeDevice(dm.id,false,'link',third.c.deviceId,b.name);
    await third.c.syncWelcomes();
    await other.c.changeDevice(dm.id,false,'remove',third.c.deviceId);
    await A.c.syncDm(dm.id);
    assert.equal(await A.c.fingerprint(dm.id),await other.c.fingerprint(dm.id));
  } finally {await app.close();}
});
