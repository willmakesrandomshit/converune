import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { totpAt } from '../src/lib.ts';
import { PNG, PW, call, listen, reg, sleep } from './helpers.ts';

async function setup(opts = {}) {
  const app = await createApp({ rateLimit: false, ...opts });
  return { app, base: `http://localhost:${app.port}` };
}
async function community(base: string, owner: { token: string }, members: { token: string }[] = []) {
  const c = (await call(base, 'POST', '/communities', owner.token, { name: 'Test Hall', encrypted: false })).data;
  for (const m of members) {
    const code = (await call(base, 'POST', `/communities/${c.id}/invites`, owner.token, {})).data.code;
    assert.equal((await call(base, 'POST', `/invites/${code}/join`, m.token)).status, 200);
  }
  return { id: c.id as string, ch: c.channels[0].id as string };
}

test('replies, reactions, edit/delete, search', async () => {
  const { app, base } = await setup();
  try {
    const a = await reg(base, 'alice'), b = await reg(base, 'bob');
    const c = await community(base, a, [b]);
    const wsB = listen(app.port, b.token); await wsB.waitFor((e) => e.type === 'ready');
    const m1 = (await call(base, 'POST', `/channels/${c.ch}/messages`, a.token, { content: 'the quick brown fox 100%_sure' })).data;
    const m2 = (await call(base, 'POST', `/channels/${c.ch}/messages`, b.token, { content: 'replying', replyTo: m1.id })).data;
    assert.equal(m2.replyTo.id, m1.id);
    assert.equal(m2.replyTo.author, 'alice');
    assert.equal((await call(base, 'POST', `/channels/${c.ch}/messages`, b.token, { content: 'x', replyTo: 'nope' })).status, 400);

    const r = await call(base, 'PUT', `/messages/${m1.id}/reactions/${encodeURIComponent('🔥')}`, b.token);
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.reactions, [{ emoji: '🔥', users: [b.id] }]);
    await wsB.waitFor((e) => e.type === 'message.update' && e.message.reactions.length === 1);
    await call(base, 'PUT', `/messages/${m1.id}/reactions/${encodeURIComponent('🔥')}`, a.token);
    assert.equal((await call(base, 'GET', `/channels/${c.ch}/messages`, a.token)).data.messages[0].reactions[0].users.length, 2);
    assert.equal((await call(base, 'PUT', `/messages/${m1.id}/reactions/${encodeURIComponent('abc')}`, b.token)).status, 400, 'only emoji');
    await call(base, 'DELETE', `/messages/${m1.id}/reactions/${encodeURIComponent('🔥')}`, b.token);
    assert.equal((await call(base, 'GET', `/channels/${c.ch}/messages`, a.token)).data.messages[0].reactions[0].users.length, 1);
    const outsider = await reg(base, 'eve');
    assert.equal((await call(base, 'PUT', `/messages/${m1.id}/reactions/${encodeURIComponent('🔥')}`, outsider.token)).status, 404);

    // search is literal (LIKE wildcards escaped) and member-only
    assert.equal((await call(base, 'GET', `/communities/${c.id}/search?q=${encodeURIComponent('brown fox')}`, b.token)).data.results.length, 1);
    assert.equal((await call(base, 'GET', `/communities/${c.id}/search?q=${encodeURIComponent('100%_sure')}`, b.token)).data.results.length, 1);
    assert.equal((await call(base, 'GET', `/communities/${c.id}/search?q=${encodeURIComponent('1%0')}`, b.token)).data.results.length, 0, '% is not a wildcard');
    assert.equal((await call(base, 'GET', `/communities/${c.id}/search?q=fox`, outsider.token)).status, 404);

    // deleting clears content, reactions; edit/delete rules
    assert.equal((await call(base, 'DELETE', `/messages/${m1.id}`, b.token)).status, 403);
    const del = await call(base, 'DELETE', `/messages/${m1.id}`, a.token);
    assert.equal(del.data.deleted, true);
    assert.equal(del.data.content, '');
    assert.equal((await call(base, 'GET', `/communities/${c.id}/search?q=fox`, b.token)).data.results.length, 0, 'deleted messages are not searchable');
    wsB.ws.close();
  } finally { await app.close(); }
});

test('unread counts and mentions; reading clears them', async () => {
  const { app, base } = await setup();
  try {
    const a = await reg(base, 'alice'), b = await reg(base, 'bob');
    const c = await community(base, a, [b]);
    await call(base, 'POST', `/channels/${c.ch}/messages`, a.token, { content: 'hello everyone' });
    await call(base, 'POST', `/channels/${c.ch}/messages`, a.token, { content: 'hey @bob look' });
    const chans = (await call(base, 'GET', '/communities', b.token)).data.communities[0].channels;
    assert.equal(chans[0].unread, 2); assert.equal(chans[0].mentions, 1);
    assert.equal((await call(base, 'GET', '/communities', a.token)).data.communities[0].channels[0].unread, 0, 'own messages are not unread');
    await call(base, 'POST', `/channels/${c.ch}/read`, b.token, {});
    assert.equal((await call(base, 'GET', '/communities', b.token)).data.communities[0].channels[0].unread, 0);
  } finally { await app.close(); }
});

test('presence and status are delivered to people who share a community', async () => {
  const { app, base } = await setup();
  try {
    const a = await reg(base, 'alice'), b = await reg(base, 'bob'), e = await reg(base, 'eve');
    const c = await community(base, a, [b]);
    const wsA = listen(app.port, a.token); await wsA.waitFor((x) => x.type === 'ready');
    const wsE = listen(app.port, e.token); await wsE.waitFor((x) => x.type === 'ready');
    const wsB = listen(app.port, b.token);
    await wsA.waitFor((x) => x.type === 'presence' && x.userId === b.id && x.online);
    const members = (await call(base, 'GET', `/communities/${c.id}/members`, a.token)).data.members;
    assert.equal(members.find((m: any) => m.username === 'bob').online, true);
    await call(base, 'PUT', '/me/status', b.token, { status: 'deep in code' });
    await wsA.waitFor((x) => x.type === 'presence' && x.status === 'deep in code');
    wsB.ws.close();
    await wsA.waitFor((x) => x.type === 'presence' && x.userId === b.id && x.online === false);
    assert.equal(wsE.events.filter((x) => x.type === 'presence').length, 0, 'strangers get no presence');
    wsA.ws.close(); wsE.ws.close();
  } finally { await app.close(); }
});

test('image uploads: magic-byte validation, membership on download, attach to message', async () => {
  const { app, base } = await setup();
  try {
    const a = await reg(base, 'alice'), e = await reg(base, 'eve');
    const c = await community(base, a);
    const up = (token: string, body: Buffer, ct = 'image/png') => fetch(`${base}/api/channels/${c.ch}/attachments?name=pic.png`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': ct }, body: new Uint8Array(body) });
    assert.equal((await up(a.token, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'image/png')).status, 415, 'SVG disguised as PNG is rejected');
    assert.equal((await up(a.token, Buffer.from('MZ\x90\x00 not an image'), 'image/png')).status, 415);
    assert.equal((await up(e.token, PNG)).status, 404, 'non-members cannot upload');
    const ok = await up(a.token, PNG);
    assert.equal(ok.status, 201);
    const att = await ok.json() as any;
    assert.equal(att.mime, 'image/png');
    const msg = (await call(base, 'POST', `/channels/${c.ch}/messages`, a.token, { attachmentIds: [att.id] })).data;
    assert.equal(msg.attachments.length, 1);
    assert.equal((await call(base, 'POST', `/channels/${c.ch}/messages`, a.token, { attachmentIds: [att.id] })).status, 400, 'attachment cannot be reused');
    const dl = await fetch(`${base}/api/files/${att.id}`, { headers: { authorization: `Bearer ${a.token}` } });
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get('content-type'), 'image/png');
    assert.match(dl.headers.get('content-security-policy') ?? '', /sandbox/);
    assert.equal(Buffer.from(await dl.arrayBuffer()).equals(PNG), true);
    assert.equal((await fetch(`${base}/api/files/${att.id}`, { headers: { authorization: `Bearer ${e.token}` } })).status, 404, 'download requires membership');
    assert.equal((await fetch(`${base}/api/files/${att.id}`)).status, 401);
    await call(base, 'DELETE', `/messages/${msg.id}`, a.token);
    assert.equal((await fetch(`${base}/api/files/${att.id}`, { headers: { authorization: `Bearer ${a.token}` } })).status, 404, 'deleting the message removes the file');
  } finally { await app.close(); }
});

test('account security: recovery code, TOTP 2FA with replay protection, password change, reserved names', async () => {
  const { app, base } = await setup();
  try {
    assert.equal((await call(base, 'POST', '/register', null, { username: 'Admin', password: PW })).status, 400, 'reserved');
    const a = await reg(base, 'alice');
    assert.match(a.recovery, /^[0-9a-f]{5}(-[0-9a-f]{5}){3}$/);

    // 2FA
    const setup2 = (await call(base, 'POST', '/me/totp/setup', a.token)).data;
    assert.match(setup2.uri, /^otpauth:\/\/totp\/Converune:alice\?secret=/);
    assert.equal((await call(base, 'POST', '/me/totp/enable', a.token, { code: '000000' })).status, 400);
    const step = Math.floor(Date.now() / 30000);
    assert.equal((await call(base, 'POST', '/me/totp/enable', a.token, { code: totpAt(setup2.secret, step) })).status, 200);
    const noCode = await call(base, 'POST', '/login', null, { username: 'alice', password: PW });
    assert.equal(noCode.status, 401); assert.equal(noCode.data.totp, true);
    const same = await call(base, 'POST', '/login', null, { username: 'alice', password: PW, totp: totpAt(setup2.secret, step) });
    assert.equal(same.status, 401, 'a code that was already used cannot be replayed');
    const ok = await call(base, 'POST', '/login', null, { username: 'alice', password: PW, totp: totpAt(setup2.secret, step + 1) });
    assert.equal(ok.status, 200);

    // recovery resets password and 2FA, revokes sessions, rotates the code
    assert.equal((await call(base, 'POST', '/recover', null, { username: 'alice', recoveryCode: 'aaaaa-bbbbb-ccccc-ddddd', newPassword: 'new-password-123' })).status, 401);
    const rec = await call(base, 'POST', '/recover', null, { username: 'alice', recoveryCode: a.recovery.toUpperCase(), newPassword: 'new-password-123' });
    assert.equal(rec.status, 200);
    assert.notEqual(rec.data.recoveryCode, a.recovery);
    assert.equal((await call(base, 'GET', '/me', a.token)).status, 401, 'old sessions revoked');
    assert.equal((await call(base, 'POST', '/login', null, { username: 'alice', password: 'new-password-123' })).status, 200, '2FA was reset by recovery');
    assert.equal((await call(base, 'POST', '/recover', null, { username: 'alice', recoveryCode: a.recovery, newPassword: 'another-password-1' })).status, 401, 'old recovery code is dead');

    // password change
    const t = rec.data.token;
    assert.equal((await call(base, 'POST', '/me/password', t, { password: 'wrong-wrong-wrong', newPassword: 'zzzzzzzzzzzz' })).status, 401);
    assert.equal((await call(base, 'POST', '/me/password', t, { password: 'new-password-123', newPassword: 'third-password-3' })).status, 200);
  } finally { await app.close(); }
});

test('per-account lockout after repeated failures (rate limiting enabled)', async () => {
  const { app, base } = await setup({ rateLimit: true, registerPerHour: 100 });
  try {
    await reg(base, 'victim');
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await call(base, 'POST', '/login', null, { username: 'victim', password: 'wrong-password-' + i })).status;
    assert.equal(last, 429);
    assert.equal((await call(base, 'POST', '/login', null, { username: 'victim', password: PW })).status, 429, 'even the right password is refused during lockout');
  } finally { await app.close(); }
});

test('proxy awareness: forwarded IP is trusted only from loopback and only when enabled', async () => {
  const strict = await setup({ rateLimit: true, trustProxy: true, registerPerHour: 2 });
  try {
    const hit = (ip: string, n: string) => call(strict.base, 'POST', '/register', null, { username: n, password: PW }, { 'cf-connecting-ip': ip });
    assert.equal((await hit('203.0.113.7', 'user_one')).status, 201);
    assert.equal((await hit('203.0.113.7', 'user_two')).status, 201);
    assert.equal((await hit('203.0.113.7', 'user_three')).status, 429, 'same real client is limited');
    assert.equal((await hit('198.51.100.9', 'user_four')).status, 201, 'a different real client is not');
  } finally { await strict.app.close(); }
  const naive = await setup({ rateLimit: true, trustProxy: false, registerPerHour: 2 });
  try {
    const hit = (ip: string, n: string) => call(naive.base, 'POST', '/register', null, { username: n, password: PW }, { 'cf-connecting-ip': ip });
    assert.equal((await hit('1.1.1.1', 'user_one')).status, 201);
    assert.equal((await hit('2.2.2.2', 'user_two')).status, 201);
    assert.equal((await hit('3.3.3.3', 'user_three')).status, 429, 'spoofed headers are ignored when proxy trust is off');
  } finally { await naive.app.close(); }
  const closed = await setup({ registration: 'closed' });
  try { assert.equal((await call(closed.base, 'POST', '/register', null, { username: 'someone', password: PW })).status, 403); } finally { await closed.app.close(); }
});

test('data export and account deletion', async () => {
  const { app, base } = await setup();
  try {
    const a = await reg(base, 'alice'), b = await reg(base, 'bob');
    const c = await community(base, a, [b]);
    await call(base, 'POST', `/channels/${c.ch}/messages`, b.token, { content: 'bob was here' });
    const wsA = listen(app.port, a.token); await wsA.waitFor((e) => e.type === 'ready');

    const exp = await call(base, 'GET', '/me/export', b.token);
    assert.equal(exp.status, 200);
    assert.equal(exp.data.format, 'converune-user-export-v1');
    assert.equal(exp.data.messages[0].content, 'bob was here');
    assert.equal(JSON.stringify(exp.data).includes('pw_hash'), false);

    assert.equal((await call(base, 'DELETE', '/me', a.token, { password: PW })).status, 409, 'owners with members must transfer first');
    assert.equal((await call(base, 'DELETE', '/me', b.token, { password: 'wrong-password-123' })).status, 401);
    assert.equal((await call(base, 'DELETE', '/me', b.token, { password: PW })).status, 200);
    await wsA.waitFor((e) => e.type === 'message.delete');
    assert.equal((await call(base, 'GET', '/me', b.token)).status, 401);
    assert.equal((await call(base, 'POST', '/login', null, { username: 'bob', password: PW })).status, 401);
    const msgs = (await call(base, 'GET', `/channels/${c.ch}/messages`, a.token)).data.messages;
    assert.equal(msgs[0].content, '', 'content wiped');
    assert.match(msgs[0].author, /^deleted_/);
    assert.equal((await call(base, 'POST', '/register', null, { username: 'bob', password: PW })).status, 201, 'username is freed');

    // ownership transfer then delete
    const b2 = (await call(base, 'POST', '/login', null, { username: 'bob', password: PW })).data;
    const code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
    await call(base, 'POST', `/invites/${code}/join`, b2.token);
    assert.equal((await call(base, 'POST', `/communities/${c.id}/transfer`, a.token, { userId: b2.user.id })).status, 200);
    assert.equal((await call(base, 'DELETE', '/me', a.token, { password: PW })).status, 200);
    wsA.ws.close();
  } finally { await app.close(); }
});

test('reports, community and platform moderation, timeouts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cc-'));
  const dbPath = join(dir, 't.db');
  const { app, base } = await setup({ dbPath });
  try {
    const owner = await reg(base, 'owner1'), mod = await reg(base, 'moddy'), bad = await reg(base, 'baddie'), staff = await reg(base, 'staffer');
    const c = await community(base, owner, [mod, bad]);
    await call(base, 'POST', `/communities/${c.id}/members/${mod.id}/role`, owner.token, { role: 'admin' });
    const m1 = (await call(base, 'POST', `/channels/${c.ch}/messages`, bad.token, { content: 'something rude' })).data;

    assert.equal((await call(base, 'POST', `/messages/${m1.id}/report`, bad.token, { reason: 'self' })).status, 400);
    const rep = await call(base, 'POST', `/messages/${m1.id}/report`, mod.token, { reason: 'abusive language' });
    assert.equal(rep.status, 201);
    assert.equal((await call(base, 'POST', `/messages/${m1.id}/report`, mod.token, { reason: 'again again' })).status, 409);
    assert.equal((await call(base, 'GET', `/communities/${c.id}/reports`, bad.token)).status, 403);
    const list = (await call(base, 'GET', `/communities/${c.id}/reports`, owner.token)).data.reports;
    assert.equal(list.length, 1); assert.equal(list[0].snapshot, 'something rude');
    assert.equal((await call(base, 'POST', `/reports/${rep.data.id}/resolve`, bad.token, { action: 'delete' })).status, 403);
    assert.equal((await call(base, 'POST', `/reports/${rep.data.id}/resolve`, owner.token, { action: 'delete' })).status, 200);
    assert.equal((await call(base, 'GET', `/channels/${c.ch}/messages`, owner.token)).data.messages[0].deleted, true);

    // timeout blocks posting, admins cannot time out the owner, lifting works
    assert.equal((await call(base, 'POST', `/communities/${c.id}/members/${bad.id}/timeout`, mod.token, { minutes: 10 })).status, 200);
    assert.equal((await call(base, 'POST', `/channels/${c.ch}/messages`, bad.token, { content: 'still here' })).status, 403);
    assert.equal((await call(base, 'POST', `/communities/${c.id}/members/${owner.id}/timeout`, mod.token, { minutes: 10 })).status, 403);
    await call(base, 'POST', `/communities/${c.id}/members/${bad.id}/timeout`, mod.token, { minutes: 0 });
    assert.equal((await call(base, 'POST', `/channels/${c.ch}/messages`, bad.token, { content: 'back' })).status, 201);

    // platform admin: is_admin only via DB/CLI; ordinary users get 404 on /admin
    assert.equal((await call(base, 'GET', '/admin/stats', owner.token)).status, 404);
    const db = new DatabaseSync(dbPath); db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(staff.id); db.close();
    const stats = await call(base, 'GET', '/admin/stats', staff.token);
    assert.equal(stats.status, 200); assert.ok(stats.data.users >= 4);
    const ws = listen(app.port, bad.token); await ws.waitFor((e) => e.type === 'ready');
    assert.equal((await call(base, 'POST', '/admin/users/baddie/suspend', staff.token, {})).status, 200);
    await sleep(100); assert.equal(ws.closed(), 4401, 'suspension kicks live sessions');
    assert.equal((await call(base, 'POST', '/login', null, { username: 'baddie', password: PW })).status, 403);
    assert.equal((await call(base, 'GET', '/me', bad.token)).status, 401);
    await call(base, 'POST', '/admin/users/baddie/suspend', staff.token, { suspended: false });
    assert.equal((await call(base, 'POST', '/login', null, { username: 'baddie', password: PW })).status, 200);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('bots, webhooks, discovery, structure export/import, channel kinds', async () => {
  const { app, base } = await setup();
  try {
    const a = await reg(base, 'alice'), b = await reg(base, 'bob'), d = await reg(base, 'dave'), e = await reg(base, 'eve');
    const c = await community(base, a, [b, d]);

    // bot account: token works like a user token, no password login
    const bot = (await call(base, 'POST', '/bots', a.token, { name: 'helperbot' })).data;
    assert.equal((await call(base, 'POST', '/login', null, { username: 'helperbot', password: PW })).status, 401);
    const code = (await call(base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
    assert.equal((await call(base, 'POST', `/invites/${code}/join`, bot.token)).status, 200);
    const bm = await call(base, 'POST', `/channels/${c.ch}/messages`, bot.token, { content: 'beep boop' });
    assert.equal(bm.status, 201); assert.equal(bm.data.bot, true);
    assert.equal((await call(base, 'POST', '/bots', bot.token, { name: 'botofbot' })).status, 403);
    const rot = (await call(base, 'POST', `/bots/${bot.id}/token`, a.token)).data.token;
    assert.equal((await call(base, 'GET', '/me', bot.token)).status, 401, 'rotated token is dead');
    assert.equal((await call(base, 'GET', '/me', rot)).status, 200);

    // webhook: no auth header, secret in path, posts as its own bot
    const wsA = listen(app.port, a.token); await wsA.waitFor((x) => x.type === 'ready');
    assert.equal((await call(base, 'POST', `/communities/${c.id}/webhooks`, b.token, { channelId: c.ch, name: 'ci' })).status, 403);
    const wh = (await call(base, 'POST', `/communities/${c.id}/webhooks`, a.token, { channelId: c.ch, name: 'ci' })).data;
    assert.equal((await call(base, 'POST', wh.path.slice(4) + 'x', null, { content: 'nope' })).status, 404);
    const posted = await call(base, 'POST', wh.path.slice(4), null, { content: 'build passed' });
    assert.equal(posted.status, 201); assert.match(posted.data.author, /^wh_ci_/);
    await wsA.waitFor((x) => x.type === 'message.create' && x.message.content === 'build passed');
    await call(base, 'DELETE', `/webhooks/${wh.id}`, a.token);
    assert.equal((await call(base, 'POST', wh.path.slice(4), null, { content: 'again' })).status, 404);
    wsA.ws.close();

    // discovery: private by default, needs >= 3 members and public flag; ranking is documented
    assert.equal((await call(base, 'GET', '/discover', e.token)).data.communities.length, 0);
    assert.equal((await call(base, 'PATCH', `/communities/${c.id}`, b.token, { public: true })).status, 403);
    assert.equal((await call(base, 'PATCH', `/communities/${c.id}`, a.token, { public: true, description: 'A friendly hall' })).status, 200);
    const disc = (await call(base, 'GET', '/discover', e.token)).data;
    assert.equal(disc.communities.length, 1); assert.match(disc.ranking, /No payment/);
    assert.equal((await call(base, 'POST', `/communities/${c.id}/join`, e.token)).status, 200);
    assert.equal((await call(base, 'GET', `/channels/${c.ch}/messages`, e.token)).status, 200);

    // structure export / import (supported migration path, no tokens or scraping)
    await call(base, 'POST', `/communities/${c.id}/channels`, a.token, { name: 'Voice Lounge', kind: 'voice' });
    assert.equal((await call(base, 'GET', `/communities/${c.id}/export`, b.token)).status, 403);
    const exp = (await call(base, 'GET', `/communities/${c.id}/export`, a.token)).data;
    assert.equal(exp.format, 'converune-structure-v1'); assert.deepEqual(exp.channels.map((x: any) => x.kind), ['text', 'voice']);
    const imp = await call(base, 'POST', '/communities/import', d.token, exp);
    assert.equal(imp.status, 201); assert.equal(imp.data.channels.length, 2); assert.equal(imp.data.channels[1].name, 'voice-lounge');
    assert.equal((await call(base, 'POST', '/communities/import', d.token, { format: 'discord-dump' })).status, 400);

    // voice channels reject messages; last channel cannot be deleted; delete community
    const vc = exp.channels.length && (await call(base, 'GET', '/communities', a.token)).data.communities[0].channels[1];
    assert.equal((await call(base, 'POST', `/channels/${vc.id}/messages`, a.token, { content: 'hi' })).status, 400);
    assert.equal((await call(base, 'DELETE', `/channels/${vc.id}`, a.token)).status, 200);
    assert.equal((await call(base, 'DELETE', `/channels/${c.ch}`, a.token)).status, 400);
    assert.equal((await call(base, 'DELETE', `/communities/${c.id}`, b.token)).status, 403);
    assert.equal((await call(base, 'DELETE', `/communities/${c.id}`, a.token)).status, 200);
    assert.equal((await call(base, 'GET', `/channels/${c.ch}/messages`, a.token)).status, 404);
  } finally { await app.close(); }
});

test('voice signalling: membership enforced, signals relayed only inside a room, cleaned up on leave/kick', async () => {
  const { app, base } = await setup();
  try {
    const a = await reg(base, 'alice'), b = await reg(base, 'bob'), e = await reg(base, 'eve');
    const c = await community(base, a, [b]);
    const vc = (await call(base, 'POST', `/communities/${c.id}/channels`, a.token, { name: 'lounge', kind: 'voice' })).data;
    const wsA = listen(app.port, a.token), wsB = listen(app.port, b.token), wsE = listen(app.port, e.token);
    for (const w of [wsA, wsB, wsE]) await w.waitFor((x) => x.type === 'ready');

    wsE.send({ type: 'voice.join', channelId: vc.id });
    await wsE.waitFor((x) => x.type === 'error');
    wsA.send({ type: 'voice.join', channelId: c.ch });
    await wsA.waitFor((x) => x.type === 'error' && /voice/.test(x.error));

    wsA.send({ type: 'voice.join', channelId: vc.id });
    assert.deepEqual((await wsA.waitFor((x) => x.type === 'voice.peers')).peers, []);
    wsB.send({ type: 'voice.join', channelId: vc.id });
    assert.deepEqual((await wsB.waitFor((x) => x.type === 'voice.peers')).peers, [a.id]);
    await wsA.waitFor((x) => x.type === 'voice.state' && x.users.length === 2);

    wsB.send({ type: 'voice.signal', to: a.id, data: { sdp: 'offer-from-b' } });
    assert.equal((await wsA.waitFor((x) => x.type === 'voice.signal')).data.sdp, 'offer-from-b');
    wsE.send({ type: 'voice.signal', to: a.id, data: { sdp: 'evil' } });
    await sleep(100);
    assert.equal(wsA.events.filter((x) => x.type === 'voice.signal').length, 1, 'outsiders cannot inject signals');
    assert.equal(wsE.events.filter((x) => x.type === 'voice.state').length, 0, 'non-members do not see voice state');

    // kicking removes the user from the room
    await call(base, 'DELETE', `/communities/${c.id}/members/${b.id}`, a.token);
    await wsA.waitFor((x) => x.type === 'voice.state' && x.users.length === 1);
    wsA.send({ type: 'voice.leave' });
    await sleep(50);
    assert.equal((await call(base, 'GET', '/communities', a.token)).data.communities[0].channels[1].voiceUsers.length, 0);
    for (const w of [wsA, wsB, wsE]) w.ws.close();
  } finally { await app.close(); }
});

test('base path hosting (/converune) serves app, API and websocket under the prefix only', async () => {
  const { app, base } = await setup({ basePath: '/converune' });
  try {
    const home = await fetch(`${base}/converune/`);
    assert.equal(home.status, 200);
    assert.equal((await fetch(`${base}/api/config`)).status, 404, 'nothing is served outside the prefix');
    const cfg = await fetch(`${base}/converune/api/config`);
    assert.equal(cfg.status, 200);
    assert.equal(cfg.headers.get('cache-control'), 'no-store');
    const r = await fetch(`${base}/converune/api/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'prefixed', password: PW }) });
    const { token } = await r.json() as any;
    const ws = listen(app.port, token, '/converune/ws');
    await ws.waitFor((x) => x.type === 'ready');
    ws.ws.close();
    assert.equal((await fetch(`${base}/converune/assets/../../package.json`)).status, 404);
    assert.equal((await fetch(`${base}/converune/legal/terms`)).status, 200);
  } finally { await app.close(); }
});
