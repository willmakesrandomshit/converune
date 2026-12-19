import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createVerify } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { isPrivateIp } from '../src/preview.ts';
import { call, reg, listen, sleep, PNG } from './helpers.ts';

async function setup(extra: Record<string, unknown> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cv-')); const app = await createApp({ dbPath: join(dir, 't.db'), rateLimit: false, ...extra });
  const base = `http://localhost:${app.port}`;
  const owner = await reg(base, 'olivia'), member = await reg(base, 'mike'), other = await reg(base, 'nora'), outsider = await reg(base, 'oscar');
  const comm = (await call(base, 'POST', '/communities', owner.token, { name: 'Feature Hall', encrypted: false })).data;
  const code = (await call(base, 'POST', `/communities/${comm.id}/invites`, owner.token, {})).data.code;
  for (const u of [member, other]) assert.equal((await call(base, 'POST', `/invites/${code}/join`, u.token)).status, 200);
  return { app, base, dir, owner, member, other, outsider, comm, code, ch: comm.channels[0].id as string };
}
const done = async (t: any) => { await t.app.close(); rmSync(t.dir, { recursive: true, force: true }); };
const raw = (base: string, method: string, path: string, token: string, body?: Buffer) => fetch(base + '/api' + path, { method, headers: { authorization: `Bearer ${token}` }, body: body ? new Uint8Array(body) : undefined });

test('rules gate: required rules block posting for new members until accepted; existing members and admins are exempt', async () => {
  const t = await setup();
  try {
    const O = `/communities/${t.comm.id}/onboarding`;
    assert.equal((await call(t.base, 'PUT', O, t.member.token, { rules: 'x' })).status, 403);
    await sleep(5);
    assert.equal((await call(t.base, 'PUT', O, t.owner.token, { rules: 'Be kind.', welcome: 'Welcome!', required: true })).status, 200);
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.member.token, { content: 'before' })).status, 201, 'members who joined before rules were required are exempt');
    const late = await reg(t.base, 'latecomer'); await sleep(5);
    await call(t.base, 'POST', `/invites/${t.code}/join`, late.token);
    const ob = (await call(t.base, 'GET', O, late.token)).data; assert.equal(ob.mustAccept, true); assert.equal(ob.rules, 'Be kind.');
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/messages`, late.token, { content: 'hi' })).status, 403);
    assert.equal((await call(t.base, 'POST', `/communities/${t.comm.id}/accept-rules`, late.token)).status, 200);
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/messages`, late.token, { content: 'hi' })).status, 201);
    assert.equal((await call(t.base, 'GET', O, late.token)).data.mustAccept, false);
  } finally { await done(t); }
});

test('auto-moderation: blocked words, links and mention spam are refused for members only, with an audit entry and no stored message', async () => {
  const t = await setup();
  try {
    const A = `/communities/${t.comm.id}/automod`;
    assert.equal((await call(t.base, 'PUT', A, t.member.token, {})).status, 403);
    assert.equal((await call(t.base, 'PUT', A, t.owner.token, { words: ['Badword'], blockLinks: true, maxMentions: 2 })).status, 200);
    const post = (tok: string, content: string) => call(t.base, 'POST', `/channels/${t.ch}/messages`, tok, { content });
    assert.equal((await post(t.member.token, 'this has a BADWORD in it')).status, 422);
    assert.equal((await post(t.member.token, 'see https://example.com')).status, 422);
    assert.equal((await post(t.member.token, '@a_user @b_user @c_user hello')).status, 422);
    assert.equal((await post(t.member.token, 'perfectly fine')).status, 201);
    assert.equal((await post(t.owner.token, 'badword https://example.com from an admin')).status, 201, 'admins are exempt');
    assert.equal((await call(t.base, 'GET', `/channels/${t.ch}/messages`, t.owner.token)).data.messages.length, 2, 'blocked messages are not stored');
    assert.ok((await call(t.base, 'GET', `/communities/${t.comm.id}/audit`, t.owner.token)).data.entries.some((e: any) => e.action === 'automod.block'));
    assert.deepEqual((await call(t.base, 'GET', A, t.owner.token)).data.words, ['badword']);
  } finally { await done(t); }
});

test('scheduled events: admins create, members RSVP, validation and permissions', async () => {
  const t = await setup();
  try {
    const E = `/communities/${t.comm.id}/events`, soon = Date.now() + 3600_000;
    assert.equal((await call(t.base, 'POST', E, t.member.token, { title: 'x', startsAt: soon })).status, 403);
    assert.equal((await call(t.base, 'POST', E, t.owner.token, { title: 'x', startsAt: Date.now() - 86400_000 * 3 })).status, 400, 'in the past');
    assert.equal((await call(t.base, 'POST', E, t.owner.token, { title: 'x', startsAt: soon, endsAt: soon - 1 })).status, 400);
    assert.equal((await call(t.base, 'POST', E, t.owner.token, { title: 'x', startsAt: soon, channelId: 'nope' })).status, 400);
    const ev = (await call(t.base, 'POST', E, t.owner.token, { title: 'Game night', description: 'Bring snacks', startsAt: soon, channelId: t.ch })).data;
    assert.equal((await call(t.base, 'GET', E, t.outsider.token)).status, 404);
    assert.equal((await call(t.base, 'PUT', `/events/${ev.id}/rsvp`, t.outsider.token)).status, 404);
    await call(t.base, 'PUT', `/events/${ev.id}/rsvp`, t.member.token); await call(t.base, 'PUT', `/events/${ev.id}/rsvp`, t.member.token);
    const list = (await call(t.base, 'GET', E, t.member.token)).data.events; assert.equal(list.length, 1); assert.equal(list[0].count, 1); assert.equal(list[0].going, true);
    assert.equal((await call(t.base, 'GET', E, t.other.token)).data.events[0].going, false);
    assert.equal((await call(t.base, 'DELETE', `/events/${ev.id}`, t.member.token)).status, 403);
    assert.equal((await call(t.base, 'DELETE', `/events/${ev.id}`, t.owner.token)).status, 200);
    assert.deepEqual((await call(t.base, 'GET', E, t.member.token)).data.events, []);
  } finally { await done(t); }
});

test('stickers and soundboard: validated uploads, member-only downloads, sounds relayed only to people in the same voice channel', async () => {
  const t = await setup();
  try {
    const st = `/communities/${t.comm.id}/emojis`;
    assert.equal((await raw(t.base, 'POST', `${st}?name=wow&sticker=1`, t.owner.token, Buffer.concat([PNG, Buffer.alloc(400 * 1024)]))).status, 201, 'stickers may be up to 512 KB');
    assert.equal((await raw(t.base, 'POST', `${st}?name=wow2`, t.owner.token, Buffer.concat([PNG, Buffer.alloc(400 * 1024)]))).status, 413, 'plain emoji still capped at 256 KB');
    assert.equal((await call(t.base, 'GET', st, t.member.token)).data.emojis.find((e: any) => e.name === 'wow').sticker, true);
    const S = `/communities/${t.comm.id}/sounds`, wav = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WAVE'), Buffer.alloc(64)]);
    assert.equal((await raw(t.base, 'POST', `${S}?name=boop`, t.member.token, wav)).status, 403);
    assert.equal((await raw(t.base, 'POST', `${S}?name=boop`, t.owner.token, Buffer.from('<html>'))).status, 415);
    assert.equal((await raw(t.base, 'POST', `${S}?name=boop`, t.owner.token, Buffer.concat([wav, Buffer.alloc(300 * 1024)]))).status, 413);
    const snd = (await (await raw(t.base, 'POST', `${S}?name=boop`, t.owner.token, wav)).json()) as any;
    assert.equal((await raw(t.base, 'GET', `/sounds/${snd.id}`, t.outsider.token)).status, 404);
    assert.equal((await raw(t.base, 'GET', `/sounds/${snd.id}`, t.member.token)).headers.get('content-type'), 'audio/wav');
    const vc = (await call(t.base, 'POST', `/communities/${t.comm.id}/channels`, t.owner.token, { name: 'lounge', kind: 'voice' })).data;
    const w1 = listen(t.app.port, t.owner.token), w2 = listen(t.app.port, t.member.token), w3 = listen(t.app.port, t.other.token); await sleep(150);
    w1.send({ type: 'voice.join', channelId: vc.id }); w2.send({ type: 'voice.join', channelId: vc.id }); await sleep(150);
    w3.send({ type: 'voice.sound', soundId: snd.id }); await sleep(100);
    assert.ok(!w1.events.some((e) => e.type === 'voice.sound'), 'someone not in a voice channel cannot trigger sounds');
    w1.send({ type: 'voice.sound', soundId: snd.id }); await w2.waitFor((e) => e.type === 'voice.sound' && e.soundId === snd.id);
    assert.ok(!w3.events.some((e) => e.type === 'voice.sound'), 'people outside the channel do not receive it');
    w1.send({ type: 'voice.sound', soundId: 'not-a-sound' }); await sleep(100);
    for (const w of [w1, w2, w3]) w.ws.close();
  } finally { await done(t); }
});

test('slash commands and buttons: delivered to the connected bot only, bots only may attach buttons', async () => {
  const t = await setup();
  try {
    const bot = (await call(t.base, 'POST', '/bots', t.owner.token, { name: 'helper' })).data;
    await call(t.base, 'POST', `/invites/${t.code}/join`, bot.token);
    assert.equal((await call(t.base, 'POST', `/bots/${bot.id}/commands`, t.member.token, { name: 'roll' })).status, 404, 'only the owner registers commands');
    assert.equal((await call(t.base, 'POST', `/bots/${bot.id}/commands`, t.owner.token, { name: 'Bad Name' })).status, 400);
    assert.equal((await call(t.base, 'POST', `/bots/${bot.id}/commands`, t.owner.token, { name: 'roll', description: 'Roll a die' })).status, 201);
    assert.deepEqual((await call(t.base, 'GET', `/communities/${t.comm.id}/commands`, t.member.token)).data.commands.map((c: any) => [c.name, c.bot]), [['roll', 'helper']]);
    assert.equal((await call(t.base, 'GET', `/communities/${t.comm.id}/commands`, t.outsider.token)).status, 404);
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/commands`, t.member.token, { name: 'roll', args: '2d6' })).status, 503, 'bot offline');
    const wb = listen(t.app.port, bot.token); await sleep(150);
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/commands`, t.outsider.token, { name: 'roll' })).status, 404);
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/commands`, t.member.token, { name: 'nope' })).status, 404);
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/commands`, t.member.token, { name: 'roll', args: '2d6' })).status, 202);
    const ev = await wb.waitFor((e) => e.type === 'interaction'); assert.equal(ev.command, 'roll'); assert.equal(ev.args, '2d6'); assert.equal(ev.user.username, 'mike'); assert.equal(ev.channelId, t.ch);
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.member.token, { content: 'x', components: [{ id: 'a', label: 'A' }] })).status, 403, 'users cannot attach buttons');
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/messages`, bot.token, { content: 'x', components: [{ id: 'bad id', label: 'A' }] })).status, 400);
    const posted = await call(t.base, 'POST', `/channels/${t.ch}/messages`, bot.token, { content: 'Roll again?', components: [{ id: 'again', label: 'Again', style: 'primary' }] });
    assert.equal(posted.status, 201); assert.equal(posted.data.components[0].label, 'Again');
    assert.equal((await call(t.base, 'POST', `/messages/${posted.data.id}/components/nope`, t.member.token)).status, 404);
    assert.equal((await call(t.base, 'POST', `/messages/${posted.data.id}/components/again`, t.outsider.token)).status, 404);
    assert.equal((await call(t.base, 'POST', `/messages/${posted.data.id}/components/again`, t.member.token)).status, 202);
    const click = await wb.waitFor((e) => e.type === 'interaction' && e.kind === 'component'); assert.equal(click.customId, 'again'); assert.equal(click.messageId, posted.data.id);
    wb.ws.close();
  } finally { await done(t); }
});

test('threads and forums: created from messages or posts, inherit private-channel access, cascade on delete', async () => {
  const t = await setup();
  try {
    const m = (await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.member.token, { content: 'let us discuss' })).data;
    assert.equal((await call(t.base, 'POST', `/messages/${m.id}/thread`, t.outsider.token, { name: 'x' })).status, 404);
    const th = await call(t.base, 'POST', `/messages/${m.id}/thread`, t.member.token, { name: 'Discussion' });
    assert.equal(th.status, 201); assert.equal(th.data.kind, 'thread');
    assert.equal((await call(t.base, 'POST', `/messages/${m.id}/thread`, t.other.token, { name: 'again' })).data.id, th.data.id, 'one thread per message');
    assert.equal((await call(t.base, 'POST', `/channels/${th.data.id}/messages`, t.other.token, { content: 'reply in thread' })).status, 201);
    const listed = (await call(t.base, 'GET', `/channels/${t.ch}/messages`, t.owner.token)).data.messages.find((x: any) => x.id === m.id);
    assert.deepEqual(listed.thread, { id: th.data.id, count: 1 });
    const comm = (await call(t.base, 'GET', '/communities', t.owner.token)).data.communities[0];
    assert.equal(comm.channels.find((c: any) => c.id === th.data.id).parentMessageId, m.id);
    // forum
    const forum = (await call(t.base, 'POST', `/communities/${t.comm.id}/channels`, t.owner.token, { name: 'ideas', kind: 'forum' })).data;
    assert.equal((await call(t.base, 'POST', `/channels/${forum.id}/messages`, t.owner.token, { content: 'direct' })).status, 400, 'no direct posting in a forum');
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/posts`, t.member.token, { title: 'x' })).status, 400, 'only forums take posts');
    const post = await call(t.base, 'POST', `/channels/${forum.id}/posts`, t.member.token, { title: 'Dark mode?' }); assert.equal(post.status, 201);
    assert.equal((await call(t.base, 'POST', `/channels/${post.data.id}/messages`, t.member.token, { content: 'please' })).status, 201);
    // access follows the parent
    const staff = (await call(t.base, 'POST', `/communities/${t.comm.id}/roles`, t.owner.token, { name: 'Staff' })).data;
    await call(t.base, 'PUT', `/channels/${forum.id}/overrides`, t.owner.token, { overrides: [{ roleId: 'everyone', view: -1 }, { roleId: staff.id, view: 1 }] });
    assert.equal((await call(t.base, 'GET', `/channels/${post.data.id}/messages`, t.other.token)).status, 404, 'a post in a private forum is private too');
    assert.ok(!(await call(t.base, 'GET', '/communities', t.other.token)).data.communities[0].channels.some((c: any) => c.id === post.data.id));
    assert.equal((await call(t.base, 'GET', `/channels/${post.data.id}/messages`, t.owner.token)).status, 200);
    assert.equal((await call(t.base, 'DELETE', `/channels/${forum.id}`, t.owner.token)).status, 200);
    assert.equal((await call(t.base, 'GET', `/channels/${post.data.id}/messages`, t.owner.token)).status, 404, 'posts are removed with their forum');
  } finally { await done(t); }
});

test('stage channels: moderators start as speakers, others raise a hand and are invited', async () => {
  const t = await setup();
  try {
    const stg = (await call(t.base, 'POST', `/communities/${t.comm.id}/channels`, t.owner.token, { name: 'town-hall', kind: 'stage' })).data;
    const wo = listen(t.app.port, t.owner.token), wm = listen(t.app.port, t.member.token); await sleep(150);
    wo.send({ type: 'voice.join', channelId: stg.id }); wm.send({ type: 'voice.join', channelId: stg.id });
    const st = await wm.waitFor((e) => e.type === 'stage.state' && e.speakers.length === 1 && e.speakers[0] === t.owner.id);
    wm.send({ type: 'stage.speaker', userId: t.member.id, on: true }); await sleep(150);
    assert.ok(!wm.events.some((e) => e.type === 'stage.state' && e.speakers.includes(t.member.id)), 'audience cannot promote themselves');
    wm.send({ type: 'stage.hand', up: true }); await wo.waitFor((e) => e.type === 'stage.state' && e.hands.includes(t.member.id));
    wo.send({ type: 'stage.speaker', userId: t.member.id, on: true });
    const after = await wm.waitFor((e) => e.type === 'stage.state' && e.speakers.includes(t.member.id)); assert.deepEqual(after.hands, []);
    void st; wo.ws.close(); wm.ws.close();
  } finally { await done(t); }
});

test('calls in direct messages: creates one call channel, rings the other person, blocked users cannot call', async () => {
  const t = await setup();
  try {
    const dm = (await call(t.base, 'POST', '/dms', t.owner.token, { usernames: ['mike'] })).data;
    const wm = listen(t.app.port, t.member.token); await sleep(150);
    const c1 = await call(t.base, 'POST', `/dms/${dm.id}/call`, t.owner.token); assert.equal(c1.status, 200);
    const ring = await wm.waitFor((e) => e.type === 'call.ring'); assert.equal(ring.from.username, 'olivia'); assert.equal(ring.channelId, c1.data.channelId);
    assert.equal((await call(t.base, 'POST', `/dms/${dm.id}/call`, t.member.token)).data.channelId, c1.data.channelId, 'same channel for both');
    assert.equal((await call(t.base, 'POST', `/dms/${dm.id}/call`, t.outsider.token)).status, 404);
    assert.equal((await call(t.base, 'POST', `/dms/${t.comm.id}/call`, t.owner.token)).status, 400, 'not for communities');
    const listed = (await call(t.base, 'GET', '/dms', t.owner.token)).data.dms[0]; assert.notEqual(listed.channelId, c1.data.channelId, 'the text channel is still the DM channel');
    wm.send({ type: 'voice.join', channelId: c1.data.channelId }); await wm.waitFor((e) => e.type === 'voice.peers');
    await call(t.base, 'POST', `/blocks/${t.member.id}`, t.owner.token);
    assert.equal((await call(t.base, 'POST', `/dms/${dm.id}/call`, t.owner.token)).status, 403);
    wm.ws.close();
  } finally { await done(t); }
});

test('link previews: private and unsafe targets are refused; a public-looking page is summarised', async () => {
  assert.equal(isPrivateIp('127.0.0.1'), true); assert.equal(isPrivateIp('10.1.2.3'), true); assert.equal(isPrivateIp('192.168.0.9'), true); assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('172.20.0.1'), true); assert.equal(isPrivateIp('100.64.0.1'), true); assert.equal(isPrivateIp('::1'), true); assert.equal(isPrivateIp('fd00::1'), true);
  assert.equal(isPrivateIp('::ffff:127.0.0.1'), true); assert.equal(isPrivateIp('8.8.8.8'), false); assert.equal(isPrivateIp('2606:4700::1111'), false);
  const t = await setup();
  try {
    const prev = (u: string) => call(t.base, 'GET', `/preview?url=${encodeURIComponent(u)}`, t.member.token);
    for (const u of ['http://127.0.0.1/', 'http://localhost/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://10.0.0.1/', 'file:///etc/passwd', 'ftp://example.com/', 'http://user:pw@example.com/', 'http://example.com:8080/', 'nonsense'])
      assert.equal((await prev(u)).status, 422, u);
    assert.equal((await call(t.base, 'GET', '/preview?url=http://example.com', null)).status, 401, 'login required');
  } finally { await done(t); }
  const page = createServer((req, res) => {
    if (req.url === '/redir') { res.writeHead(302, { location: '/page' }); return void res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html><head><title>Fallback</title><meta property="og:title" content="Hello &amp; welcome"><meta name="description" content="A small page."><meta property="og:site_name" content="Example"></head></html>');
  });
  await new Promise<void>((r) => page.listen(0, '127.0.0.1', r));
  const t2 = await setup({ allowPrivateFetch: true });
  try {
    const port = (page.address() as any).port;
    const r = await call(t2.base, 'GET', `/preview?url=${encodeURIComponent(`http://127.0.0.1:${port}/redir`)}`, t2.member.token);
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.title, 'Hello & welcome'); assert.equal(r.data.description, 'A small page.'); assert.equal(r.data.site, 'Example');
  } finally { await done(t2); page.close(); }
});

test('push: payload-free pushes to offline subscribers carry a verifiable VAPID signature; online users and the author get none', async () => {
  const hits: { headers: Record<string, any>; len: number }[] = [];
  const sink = createServer((req, res) => { let n = 0; req.on('data', (d) => { n += d.length; }); req.on('end', () => { hits.push({ headers: req.headers, len: n }); res.writeHead(201); res.end(); }); });
  await new Promise<void>((r) => sink.listen(0, '127.0.0.1', r)); const endpoint = `http://127.0.0.1:${(sink.address() as any).port}/push/abc`;
  const t = await setup({ allowPrivateFetch: true });
  try {
    const key = (await call(t.base, 'GET', '/push/key', t.member.token)).data.publicKey; assert.match(key, /^[A-Za-z0-9_-]{87}$/);
    assert.equal((await call(t.base, 'POST', '/push/subscribe', t.member.token, { endpoint: 'not a url' })).status, 400);
    assert.equal((await call(t.base, 'POST', '/push/subscribe', t.member.token, { endpoint })).status, 201);
    const dm = (await call(t.base, 'POST', '/dms', t.owner.token, { usernames: ['mike'] })).data;
    const wm = listen(t.app.port, t.member.token); await sleep(150);
    // encrypted DM messages need MLS; use a community channel instead and rely on the 5 minute community throttle for the first push
    wm.ws.close(); await sleep(200);
    assert.equal((await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.owner.token, { content: 'hello offline friend' })).status, 201);
    await sleep(300);
    assert.equal(hits.length, 1, 'one push to the offline subscriber');
    assert.equal(hits[0].len, 0, 'the push has no body at all');
    const h = hits[0].headers.authorization as string; const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h)!;
    assert.equal(k, key);
    const [hd, bd, sg] = jwt.split('.'); const payload = JSON.parse(Buffer.from(bd, 'base64url').toString());
    assert.equal(payload.aud, new URL(endpoint).origin); assert.ok(payload.exp > Date.now() / 1000);
    const { publicKeyObject } = await import('../src/push.ts');
    assert.equal(createVerify('sha256').update(`${hd}.${bd}`).verify({ key: publicKeyObject({ privateJwk: {}, publicKey: key }), dsaEncoding: 'ieee-p1363' }, Buffer.from(sg, 'base64url')), true, 'signature verifies against the advertised key');
    await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.owner.token, { content: 'second' }); await sleep(200);
    assert.equal(hits.length, 1, 'throttled');
    void dm;
    assert.equal((await call(t.base, 'DELETE', `/push/subscribe?endpoint=${encodeURIComponent(endpoint)}`, t.member.token)).status, 200);
  } finally { await done(t); sink.close(); }
});

test('reactions accept keycap emoji (used by polls) but still refuse plain digits and text', async () => {
  const t = await setup();
  try {
    const m = (await call(t.base, 'POST', `/channels/${t.ch}/messages`, t.owner.token, { content: 'poll' })).data;
    const r = (e: string) => call(t.base, 'PUT', `/messages/${m.id}/reactions/${encodeURIComponent(e)}`, t.member.token);
    assert.equal((await r('1️⃣')).status, 200); assert.equal((await r('🔟')).status, 200);
    assert.equal((await r('1')).status, 400); assert.equal((await r('yes')).status, 400);
  } finally { await done(t); }
});

test('tagged forum archives, recurring event RSVPs, timed polls and final results', async () => {
  const t = await setup();
  try {
    const prefix = '/communities/'+t.comm.id;
    const post = async (path:string,body:unknown) => (await call(t.base,'POST',path,t.owner.token,body)).data;
    const forum = await post(prefix+'/channels',{kind:'forum',name:'questions'});
    const thread = await post('/channels/'+forum.id+'/posts',{title:'Coffee',tags:['Food','food','help']});
    assert.deepEqual(thread.tags,['food','help']);
    const archive = (token:string,archived:boolean) => call(t.base,'PATCH','/threads/'+thread.id,token,{archived});
    assert.equal((await archive(t.member.token,true)).status,403);
    assert.equal((await archive(t.owner.token,true)).status,200);
    const path = '/channels/'+thread.id+'/messages';
    assert.equal((await call(t.base,'POST',path,t.owner.token,{content:'oops'})).status,403);
    await archive(t.owner.token,false);
    const content = '📊 Tea?\n1️⃣ Yes\n2️⃣ No';
    const poll = await post(path,{content,poll:{hours:1}});
    const act = '/messages/'+poll.id;
    const vote = (emoji:string) => call(t.base,'PUT',act+'/reactions/'+encodeURIComponent(emoji),t.member.token);
    assert.equal((await vote('1️⃣')).status,200);
    const changed = await vote('2️⃣');
    assert.deepEqual(changed.data.reactions.map((r:any)=>r.emoji),['2️⃣']);
    assert.equal((await call(t.base,'POST',act+'/close-poll',t.member.token,{})).status,403);
    await post(act+'/close-poll',{});
    assert.equal((await vote('1️⃣')).status,409);
    assert.equal((await call(t.base,'PATCH',act,t.owner.token,{content:'changed'})).status,409);
    const series = await post(prefix+'/events',{title:'Practice',startsAt:Date.now()+300000,count:3,everyDays:7});
    assert.equal(series.ids.length,3);
    await call(t.base,'PUT','/events/'+series.ids[0]+'/rsvp',t.member.token);
    const reminders = await call(t.base,'GET','/me/reminders',t.member.token);
    assert.equal(reminders.data.events[0].title,'Practice');
    assert.deepEqual((await call(t.base,'GET','/me/reminders',t.other.token)).data.events,[]);
  } finally { await done(t); }
});

test('bot field types, menu values, private reply ownership and single use',async () => {
  const t = await setup();
  try {
    const bot = (await call(t.base,'POST','/bots',t.owner.token,{name:'florist'})).data;
    await call(t.base,'POST','/invites/'+t.code+'/join',bot.token);
    const commands = '/bots/'+bot.id+'/commands';
    const send = (body:unknown) => call(t.base,'POST','/channels/'+t.ch+'/commands',t.member.token,body);
    await call(t.base,'POST',commands,t.owner.token,{name:'order',options:[{name:'quantity',type:'integer',required:true}]});
    assert.equal((await call(t.base,'GET',commands,t.owner.token)).data.commands[0].options[0].name,'quantity');
    const botSocket = listen(t.app.port,bot.token), client = listen(t.app.port,t.member.token);
    await Promise.all([botSocket,client].map(s=>s.waitFor(e=>e.type==='ready')));
    assert.equal((await send({name:'order',options:{quantity:'none'}})).status,400);
    const response = await send({name:'order',options:{quantity:4}});
    assert.equal((await botSocket.waitFor(e=>e.type==='interaction')).options.quantity,4);
    const reply = (who:string) => call(t.base,'POST','/interactions/'+response.data.id+'/reply',who,{content:'Your total'});
    assert.equal((await reply(t.owner.token)).status,404);
    assert.equal((await reply(bot.token)).status,200);
    assert.equal((await client.waitFor(e=>e.type==='interaction.reply')).content,'Your total');
    assert.equal((await reply(bot.token)).status,404);
    const menu = (await call(t.base,'POST','/channels/'+t.ch+'/messages',bot.token,{content:'Choose',components:[{id:'color',label:'Color',choices:['Pink','Red']}]})).data;
    const choose = (value:string)=>call(t.base,'POST','/messages/'+menu.id+'/components/color',t.member.token,{value});
    assert.equal((await choose('Green')).status,400);
    assert.equal((await choose('Red')).status,202);
    assert.equal((await botSocket.waitFor(e=>e.kind==='component')).value,'Red');
    assert.equal((await call(t.base,'DELETE',commands+'/order',t.owner.token)).status,200);
    botSocket.ws.close(); client.ws.close();
  } finally { await done(t); }
});

test('command grants allow a private response without giving a bot channel membership',async () => {
  const t = await setup();
  try {
    const bot = (await call(t.base,'POST','/bots',t.outsider.token,{name:'clockwork'})).data;
    await call(t.base,'POST','/bots/'+bot.id+'/commands',t.outsider.token,{name:'tick'});
    const path = '/channels/'+t.ch, body = {username:'clockwork'};
    assert.equal((await call(t.base,'POST',path+'/apps',t.member.token,body)).status,403);
    assert.equal((await call(t.base,'POST',path+'/apps',t.owner.token,body)).status,200);
    assert.equal((await call(t.base,'GET',path+'/messages',bot.token)).status,404);
    const ws = listen(t.app.port,bot.token);
    await ws.waitFor(e => e.type === 'ready');
    const invoke = async () => (await call(t.base,'POST',path+'/commands',t.member.token,{name:'tick'})).data.id;
    const reply = async (id:string) => (await call(t.base,'POST','/interactions/'+id+'/reply',bot.token,{content:'tock'})).status;
    assert.equal(await reply(await invoke()),200);
    const pending = await invoke();
    assert.equal((await call(t.base,'DELETE',path+'/apps',t.owner.token,body)).status,200);
    assert.equal(await reply(pending),404);
    assert.equal((await call(t.base,'POST',path+'/commands',t.member.token,{name:'tick'})).status,404);
    ws.ws.close();
  } finally { await done(t); }
});
