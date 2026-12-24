import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg, PNG } from './helpers.ts';
import { e2eeClient } from './e2ee-helpers.ts';
// @ts-ignore plain JS module shared with the browser
import { encryptFile, decryptFile } from '../client/e2ee.js';

async function setup(opts = {}) {
  const app = await createApp({ rateLimit: false, ...opts });
  return { app, base: `http://localhost:${app.port}` };
}
const msgs = async (base: string, u: any, ch: string) => (await call(base, 'GET', `/channels/${ch}/messages`, u.token)).data.messages;
async function newCommunity(base: string, owner: any, oc: any, name = 'Vault') {
  const c = (await call(base, 'POST', '/communities', owner.token, { name })).data;
  assert.equal(c.e2ee, true); assert.equal(c.ready, false);
  await oc.c.createCommunityGroup(c.id);
  return c;
}
async function joinVia(base: string, owner: any, oc: any, c: any, who: any, wc: any) {
  const code = (await call(base, 'POST', `/communities/${c.id}/invites`, owner.token, {})).data.code;
  assert.equal((await call(base, 'POST', `/invites/${code}/join`, who.token)).status, 200);
  assert.equal((await oc.c.maintainCommunity(c.id)), true, 'an existing member adds the newcomer');
  assert.deepEqual(await wc.c.syncWelcomes(), [c.id]);
  await wc.c.syncCommunity(c.id);
}
const view = async (cl: any, u: any, base: string, c: any, ch: string) => { await cl.c.syncCommunity(c.id); return cl.c.view(c.id, await msgs(base, u, ch), { community: true }); };

test('encrypted community: join, multi-channel chat, edits/reactions/replies, server sees only ciphertext', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'converune-ec-'));
  const { app, base } = await setup({ dbPath: join(dir, 'c.db') });
  const alice = await reg(base, 'alice'), bob = await reg(base, 'bob');
  const A = await e2eeClient(base, alice), B = await e2eeClient(base, bob);
  const c = await newCommunity(base, alice, A);
  const gen = c.channels[0].id;
  const side = (await call(base, 'POST', `/communities/${c.id}/channels`, alice.token, { name: 'side' })).data.id;
  // posting before the group exists for the member is impossible; owner can post once ready
  const m0 = await A.c.sendCommunity(c.id, gen, { t: 'm', text: 'before bob joined' });
  await joinVia(base, alice, A, c, bob, B);
  const MARK = 'quokka-7731-secret-marker';
  const m1 = await A.c.sendCommunity(c.id, gen, { t: 'm', text: MARK });
  const m2 = await B.c.sendCommunity(c.id, gen, { t: 'm', text: 'hi alice', reply: { id: m1.id, author: 'alice', snippet: 'x' } });
  await B.c.sendCommunity(c.id, side, { t: 'm', text: 'in the side channel' });
  await B.c.sendCommunity(c.id, gen, { t: 'react', target: m1.id, emoji: '🎉', on: true });
  await B.c.sendCommunity(c.id, gen, { t: 'edit', target: m2.id, text: 'hi alice (edited)' });
  await A.c.sendCommunity(c.id, gen, { t: 'edit', target: m2.id, text: 'forged' }); // not the author: ignored
  assert.ok(!JSON.stringify(m1).includes(MARK) && m1.ciphertext);
  const va = await view(A, alice, base, c, gen);
  assert.deepEqual(va.map((m: any) => m.content), ['before bob joined', MARK, 'hi alice (edited)']);
  assert.deepEqual(va[1].reactions, [{ emoji: '🎉', users: [bob.id] }]);
  const vb = await view(B, bob, base, c, gen);
  assert.equal(vb.length, 3);
  assert.match(vb[0].content, /can't be read on this device/, 'history from before joining is unreadable, not hidden silently');
  assert.equal(vb[1].content, MARK); assert.equal(vb[2].replyTo.id, m1.id);
  assert.equal((await view(B, bob, base, c, side))[0].content, 'in the side channel');
  // wrong epoch is refused by the server
  assert.equal((await call(base, 'POST', `/channels/${gen}/messages`, alice.token, { ciphertext: 'AAAA', epoch: 99, nonce: 'q' })).status, 409);
  // plaintext, search, webhooks, public listing are refused for encrypted communities
  assert.equal((await call(base, 'POST', `/channels/${gen}/messages`, alice.token, { content: 'plain', nonce: 'p' })).status, 400);
  assert.equal((await call(base, 'GET', `/communities/${c.id}/search?q=hello`, alice.token)).status, 400);
  assert.equal((await call(base, 'POST', `/communities/${c.id}/webhooks`, alice.token, { channelId: gen, name: 'ci' })).status, 400);
  assert.equal((await call(base, 'PATCH', `/communities/${c.id}`, alice.token, { public: true })).status, 400);
  // safety codes agree between members
  const ca = await A.c.memberCodes(c.id), cb = await B.c.memberCodes(c.id);
  assert.equal(ca.get(bob.id), cb.get(bob.id)); assert.equal(ca.get(alice.id), cb.get(alice.id));
  await app.close();
  let hits = 0; for (const f of readdirSync(dir)) if (readFileSync(join(dir, f)).includes(MARK)) hits++;
  assert.equal(hits, 0, 'no plaintext on disk');
  rmSync(dir, { recursive: true, force: true });
});

test('encrypted community: a kicked member cannot read later messages, and rejoining works', async () => {
  const { app, base } = await setup();
  const alice = await reg(base, 'alice'), bob = await reg(base, 'bob'), carol = await reg(base, 'carol');
  const A = await e2eeClient(base, alice), B = await e2eeClient(base, bob), C = await e2eeClient(base, carol);
  const c = await newCommunity(base, alice, A); const gen = c.channels[0].id;
  await joinVia(base, alice, A, c, bob, B); await joinVia(base, alice, A, c, carol, C);
  await A.c.sendCommunity(c.id, gen, { t: 'm', text: 'all three can read this' });
  assert.equal((await view(C, carol, base, c, gen)).at(-1).content, 'all three can read this');
  // owner kicks bob; remaining members remove his keys
  assert.equal((await call(base, 'DELETE', `/communities/${c.id}/members/${bob.id}`, alice.token)).status, 200);
  assert.equal((await call(base, 'GET', `/communities/${c.id}/mls`, bob.token)).status, 404, 'server stops serving bob');
  assert.equal((await call(base, 'GET', `/channels/${gen}/messages`, bob.token)).status, 404);
  assert.equal(await C.c.maintainCommunity(c.id), true, 'any remaining member can remove him');
  const m = await A.c.sendCommunity(c.id, gen, { t: 'm', text: 'bob must not read this' });
  assert.equal((await view(C, carol, base, c, gen)).at(-1).content, 'bob must not read this');
  // even with the raw ciphertext, bob's old group state cannot decrypt (he was removed from the group)
  await assert.rejects(async () => { const st = await B.c._load(c.id); const { processMessage } = await import('ts-mls'); const { decode, mlsMessageDecoder, base64ToBytes } = await import('ts-mls'); const x = await processMessage({ context: B.c.ctx, state: st, message: decode(mlsMessageDecoder, base64ToBytes(m.ciphertext))! as any }); if (x.kind !== 'applicationMessage') throw new Error('not app message'); });
  // bob rejoins with an invite: old leaves are removed and he is added back, reading only new messages
  const code = (await call(base, 'POST', `/communities/${c.id}/invites`, alice.token, {})).data.code;
  await call(base, 'POST', `/invites/${code}/join`, bob.token);
  assert.equal(await A.c.maintainCommunity(c.id), true);
  await B.c.syncWelcomes(); await B.c.syncCommunity(c.id);
  await C.c.sendCommunity(c.id, gen, { t: 'm', text: 'welcome back' });
  assert.equal((await view(B, bob, base, c, gen)).at(-1).content, 'welcome back');
  // a member who leaves is removed too
  await call(base, 'POST', `/communities/${c.id}/leave`, carol.token);
  assert.equal(await A.c.maintainCommunity(c.id), true);
  await B.c.syncCommunity(c.id);
  await A.c.sendCommunity(c.id, gen, { t: 'm', text: 'after carol left' });
  assert.equal((await view(B, bob, base, c, gen)).at(-1).content, 'after carol left');
  await app.close();
});

test('encrypted community: concurrent senders recover from stale epochs; commit rules enforced', async () => {
  const { app, base } = await setup();
  const alice = await reg(base, 'alice'), bob = await reg(base, 'bob'), carol = await reg(base, 'carol');
  const A = await e2eeClient(base, alice), B = await e2eeClient(base, bob), C = await e2eeClient(base, carol);
  const c = await newCommunity(base, alice, A); const gen = c.channels[0].id;
  await joinVia(base, alice, A, c, bob, B);
  // carol is waiting; bob is still at the old epoch when alice commits, then bob sends anyway
  const code = (await call(base, 'POST', `/communities/${c.id}/invites`, alice.token, {})).data.code;
  await call(base, 'POST', `/invites/${code}/join`, carol.token);
  assert.equal(await A.c.maintainCommunity(c.id), true);
  const sent = await B.c.sendCommunity(c.id, gen, { t: 'm', text: 'sent from a stale epoch' });
  await C.c.syncWelcomes();
  assert.equal(sent.epoch, 2);
  // two members race to add the same waiting person: exactly one commit wins and nothing breaks
  const dave = await reg(base, 'dave'); const D = await e2eeClient(base, dave);
  const c2 = await call(base, 'POST', `/invites/${code}/join`, dave.token); assert.equal(c2.status, 200);
  const [r1, r2] = await Promise.all([A.c.maintainCommunity(c.id), B.c.maintainCommunity(c.id)]);
  assert.ok(r1 || r2);
  await D.c.syncWelcomes(); await D.c.syncCommunity(c.id);
  await D.c.sendCommunity(c.id, gen, { t: 'm', text: 'dave here' });
  assert.equal((await view(A, alice, base, c, gen)).at(-1).content, 'dave here');
  assert.equal((await view(C, carol, base, c, gen)).at(-1).content, 'dave here');
  // server rules: cannot commit as a stranger, with a stale base epoch, or add someone who is not waiting
  const eve = await reg(base, 'eve');
  assert.equal((await call(base, 'POST', `/communities/${c.id}/mls/commit`, eve.token, { baseEpoch: 1, commit: 'AAAA', addedUsers: [eve.id] })).status, 404);
  assert.equal((await call(base, 'POST', `/communities/${c.id}/mls/commit`, alice.token, { baseEpoch: 0, commit: 'AAAA', removedUsers: [bob.id] })).status, 409);
  const ep = (await call(base, 'GET', `/communities/${c.id}/mls`, alice.token)).data.epoch;
  assert.equal((await call(base, 'POST', `/communities/${c.id}/mls/commit`, alice.token, { baseEpoch: ep, commit: 'AAAA', addedUsers: [eve.id], welcome: 'AAAA', devices: [] })).status, 400);
  await app.close();
});

test('encrypted images: client-side AES-GCM, server holds an opaque blob, members decrypt, outsiders cannot fetch', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'converune-img-'));
  const { app, base } = await setup({ dbPath: join(dir, 'c.db') });
  const alice = await reg(base, 'alice'), bob = await reg(base, 'bob'), eve = await reg(base, 'eve');
  const A = await e2eeClient(base, alice), B = await e2eeClient(base, bob);
  const c = await newCommunity(base, alice, A); const gen = c.channels[0].id;
  await joinVia(base, alice, A, c, bob, B);
  const { blob, key } = await encryptFile(new Uint8Array(PNG));
  assert.ok(!Buffer.from(blob).includes(Buffer.from(PNG).subarray(0, 8)), 'PNG signature is not visible in the stored bytes');
  const up = await fetch(`${base}/api/channels/${gen}/attachments`, { method: 'POST', headers: { authorization: 'Bearer ' + alice.token }, body: blob });
  assert.equal(up.status, 201); const att = await up.json();
  assert.equal(att.mime, 'application/octet-stream'); assert.equal(att.name, 'encrypted');
  await A.c.sendCommunity(c.id, gen, { t: 'm', text: 'a picture', files: [{ id: att.id, key, type: 'image/png', name: 'pixel.png', size: PNG.length }] }, [att.id]);
  const v = await view(B, bob, base, c, gen);
  const f = v.at(-1).attachments[0]; assert.equal(f.key, key); assert.equal(f.name, 'pixel.png');
  const dl = new Uint8Array(await (await fetch(`${base}/api/files/${f.id}`, { headers: { authorization: 'Bearer ' + bob.token } })).arrayBuffer());
  assert.deepEqual(Buffer.from(await decryptFile(dl, f.key)), Buffer.from(PNG));
  assert.equal((await fetch(`${base}/api/files/${f.id}`, { headers: { authorization: 'Bearer ' + eve.token } })).status, 404, 'non-members cannot download');
  // encrypted DMs take images too
  const dm = (await call(base, 'POST', '/dms', alice.token, { usernames: ['bob'] })).data; await A.c.setupGroup(dm); await B.c.syncWelcomes();
  const e2 = await encryptFile(new Uint8Array(PNG));
  const up2 = await (await fetch(`${base}/api/channels/${dm.channelId}/attachments`, { method: 'POST', headers: { authorization: 'Bearer ' + alice.token }, body: e2.blob })).json();
  await A.c.send(dm.id, dm.channelId, { t: 'm', text: 'dm pic', files: [{ id: up2.id, key: e2.key, type: 'image/png', name: 'p.png', size: 1 }] }, [up2.id]);
  assert.equal((await B.c.view(dm.id, await msgs(base, bob, dm.channelId))).at(-1).attachments[0].id, up2.id);
  // an unencrypted upload with a non-image payload is still refused in plaintext communities
  const pc = (await call(base, 'POST', '/communities', alice.token, { name: 'Plain', encrypted: false })).data;
  assert.equal((await fetch(`${base}/api/channels/${pc.channels[0].id}/attachments`, { method: 'POST', headers: { authorization: 'Bearer ' + alice.token }, body: blob })).status, 415);
  await app.close();
  let hits = 0; for (const fl of readdirSync(dir, { recursive: true }) as string[]) { try { if (readFileSync(join(dir, fl)).includes(Buffer.from(PNG).subarray(0, 16))) hits++; } catch { /* directory */ } }
  assert.equal(hits, 0, 'raw image bytes never hit disk');
  rmSync(dir, { recursive: true, force: true });
});

test('community devices: link, read across devices, remove, peer-approved replacement',async () => {
  const {app,base} = await setup();
  try {
    const a = await reg(base,'april'), b = await reg(base,'blake');
    const A = await e2eeClient(base,a), B = await e2eeClient(base,b);
    const c = await newCommunity(base,a,A), channel = c.channels[0].id;
    await joinVia(base,a,A,c,b,B);
    const linked = await e2eeClient(base,b);
    await B.c.changeDevice(c.id,true,'link',linked.c.deviceId,b.name);
    assert.deepEqual(await linked.c.syncWelcomes(),[c.id]);
    await A.c.syncCommunity(c.id);
    await linked.c.sendCommunity(c.id,channel,{t:'m',text:'new browser'});
    assert.equal((await view(B,b,base,c,channel)).at(-1).content,'new browser');
    await B.c.changeDevice(c.id,true,'remove',linked.c.deviceId);
    await A.c.syncCommunity(c.id);
    assert.deepEqual(await B.c.linkedDevices(c.id),[B.c.deviceId]);
    await A.c.sendCommunity(c.id,channel,{t:'m',text:'after removal'});
    await assert.rejects(linked.c.syncCommunity(c.id));
    const replacement = await e2eeClient(base,b);
    const path = '/e2ee/'+c.id+'/recovery', device = replacement.c.deviceId;
    await assert.rejects(A.c.changeDevice(c.id,true,'recover',device,b.name,b.id),/active request/);
    await replacement.api('POST',path,{device});
    assert.equal((await A.api('GET',path)).requests.length,1);
    await A.c.changeDevice(c.id,true,'recover',device,b.name,b.id);
    assert.deepEqual(await replacement.c.syncWelcomes(),[c.id]);
    await A.c.sendCommunity(c.id,channel,{t:'m',text:'after recovery'});
    const rows = await view(replacement,b,base,c,channel);
    assert.equal(rows.at(-1).content,'after recovery');
    assert.ok(!rows.some((m:any) => m.content === 'after removal'));
    await assert.rejects(B.c.syncCommunity(c.id));
    const ownerNew = await e2eeClient(base,a);
    await ownerNew.api('POST',path,{device:ownerNew.c.deviceId,reviewer:b.name});
    assert.equal((await replacement.api('GET',path)).requests.length,1);
    await replacement.c.changeDevice(c.id,true,'recover',ownerNew.c.deviceId,a.name,a.id);
    await ownerNew.c.syncWelcomes();
    assert.equal(await ownerNew.c.fingerprint(c.id),await replacement.c.fingerprint(c.id));
  } finally { await app.close(); }
});

test('MLS delivery log withholds private channel ciphertext and advances the sync cursor',async () => {
  const {app,base} = await setup();
  try {
    const a = await reg(base,'apple'), b = await reg(base,'berry');
    const A = await e2eeClient(base,a), B = await e2eeClient(base,b);
    const c = await newCommunity(base,a,A);
    await joinVia(base,a,A,c,b,B);
    const hidden = await A.api('POST','/communities/'+c.id+'/channels',{name:'staff'});
    // Sealed with the keys of the rune, then hidden: such messages stay in the shared log. What is sent afterwards has keys of its own (test/rooms.test.ts).
    const secret = await A.c.sendCommunity(c.id,hidden.id,{t:'m',text:'staff only'});
    await A.api('PUT','/channels/'+hidden.id+'/overrides',{overrides:[{roleId:'everyone',view:-1}]});
    const later = await A.c.sendCommunity(c.id,hidden.id,{t:'m',text:'staff only, own keys'});
    const log = await B.api('GET','/communities/'+c.id+'/mls/log?epoch='+secret.epoch);
    assert.equal(log.cursor,secret.seq);
    assert.deepEqual(log.messages,[]);
    assert.ok(!JSON.stringify(log).includes(secret.ciphertext));
    assert.ok(!JSON.stringify(log).includes(later.id));
    await B.c.syncCommunity(c.id);
    assert.equal(await B.store.get('pt:'+secret.id),undefined);
    const visible = await A.c.sendCommunity(c.id,c.channels[0].id,{t:'m',text:'public'});
    await B.c.syncCommunity(c.id);
    assert.equal((await B.store.get('pt:'+visible.id)).text,'public');
  } finally {await app.close();}
});
