import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, reg, PNG } from './helpers.ts';
import { mailbox, setUp } from './signin-helpers.ts';

const year = new Date().getFullYear(), ADULT = '1990-05', TEEN = `${year - 15}-01`, KID = `${year - 10}-01`;
async function setup(o: any = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cv-safety-')), dbPath = join(dir, 'c.db'), app = await createApp({ rateLimit: false, dbPath, dataDir: dir, safety: true, ...o }), base = `http://localhost:${app.port}`;
  const person = async (name: string, birth: string | null) => { const u = await reg(base, name); if (birth) assert.equal((await call(base, 'PUT', '/me/birth', u.token, { birth })).status, 200); return u; };
  const sql = (q: string, ...p: any[]) => { const d = new DatabaseSync(dbPath); try { return d.prepare(q).all(...p) as any[]; } finally { d.close(); } };
  const dms = async (u: any) => (await call(base, 'GET', '/dms', u.token)).data.dms, dm = (u: any, to: string) => call(base, 'POST', '/dms', u.token, { usernames: [to] });
  const befriend = async (a: any, b: any) => { await call(base, 'POST', '/friends', a.token, { username: b.name }); assert.equal((await call(base, 'POST', '/friends', b.token, { username: a.name })).data.status, 'accepted'); };
  return { app, base, dir, person, sql, dms, dm, befriend, close: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}
const cipher = () => ({ ciphertext: Buffer.from('x'.repeat(60)).toString('base64'), epoch: 1, nonce: Math.random().toString(36) });

test('real servers always run with the protections on', () => assert.match(readFileSync('src/main.ts', 'utf8'), /createApp\(\{\s*safety: true,/));

test('age: asked once, kept as little as possible, under 13 is closed', async () => {
  const t = await setup();
  try {
    const a = await t.person('adult_a', null); assert.equal((await call(t.base, 'GET', '/me', a.token)).data.user.needsAge, true);
    for (const birth of ['', '1990', '1990-13', `${year + 1}-01`, '1700-01', undefined]) assert.equal((await call(t.base, 'PUT', '/me/birth', a.token, { birth })).status, 400, String(birth));
    const r = await call(t.base, 'PUT', '/me/birth', a.token, { birth: ADULT }); assert.equal(r.data.user.needsAge, false); assert.equal(r.data.user.teen, false); assert.deepEqual(t.sql("SELECT minor_until m FROM users WHERE username='adult_a'").map((x) => x.m), [0], 'no birth date of an adult is stored');
    assert.equal((await call(t.base, 'PUT', '/me/birth', a.token, { birth: TEEN })).status, 409, 'not changed at will');
    const teen = await t.person('teen_t', TEEN), me = (await call(t.base, 'GET', '/me', teen.token)).data.user; assert.equal(me.teen, true);
    for (const path of ['/users/teen_t', '/users/adult_a']) assert.ok(!/teen"|minor|needsAge|birth/.test(JSON.stringify((await call(t.base, 'GET', path, a.token)).data)), 'nobody else can see it');
    const kid = await t.person('kid_k', null), no = await call(t.base, 'PUT', '/me/birth', kid.token, { birth: KID }); assert.equal(no.status, 403); assert.equal(no.data.tooYoung, true); assert.equal((await call(t.base, 'GET', '/me', kid.token)).status, 401); assert.equal(t.sql("SELECT COUNT(*) n FROM users WHERE username='kid_k'")[0].n, 0, 'a new account is removed, not kept');
  } finally { await t.close(); }
});

test('strangers ask first: three messages, no files, no calls, until accepted', async () => {
  const t = await setup();
  try {
    const a = await t.person('adult_a', ADULT), b = await t.person('adult_b', ADULT), d = (await t.dm(a, 'adult_b')).data; assert.equal(d.waiting, true);
    assert.equal((await t.dms(b))[0].requestState, 'pending'); t.sql('UPDATE communities SET mls_ready = 1, mls_epoch = 1 WHERE id = ?', d.id);
    const send = (u: any, x: any = {}) => call(t.base, 'POST', `/channels/${d.channelId}/messages`, u.token, { ...cipher(), ...x });
    assert.equal((await call(t.base, 'POST', `/channels/${d.channelId}/attachments`, a.token, PNG as any)).status, 403); assert.equal((await send(a, { attachmentIds: ['x'] })).status, 403); assert.equal((await call(t.base, 'POST', `/dms/${d.id}/call`, a.token)).status, 403);
    const got: number[] = []; for (let i = 0; i < 4; i++) got.push((await send(a)).status); assert.equal(got[3], 403); assert.ok(got.slice(0, 3).every((s) => s === 201), String(got));
    assert.equal((await call(t.base, 'PUT', `/dms/${d.id}/request`, b.token, { action: 'accept' })).status, 200); assert.equal((await t.dms(a))[0].waiting, false); assert.notEqual((await send(a)).status, 403); assert.equal((await call(t.base, 'POST', `/dms/${d.id}/call`, a.token)).status, 200);
  } finally { await t.close(); }
});

test('under 18: strangers are never shown, are not told, and look the same as anyone who has not answered', async () => {
  const t = await setup();
  try {
    const a = await t.person('adult_a', ADULT), b = await t.person('adult_b', ADULT), k = await t.person('teen_t', TEEN), u = await t.person('unknown_u', null);
    const shape = ({ requestState, waiting, ready, kind }: any) => ({ requestState, waiting, ready, kind }), ok = await t.dm(a, 'adult_b'), teen = await t.dm(a, 'teen_t'), un = await t.dm(a, 'unknown_u');
    assert.equal(teen.status, ok.status); assert.deepEqual(shape(teen.data), shape(ok.data)); assert.deepEqual(shape(un.data), shape(ok.data)); assert.deepEqual(await t.dms(k), []); assert.deepEqual(await t.dms(u), []);
    const f1 = await call(t.base, 'POST', '/friends', a.token, { username: 'adult_b' }), f2 = await call(t.base, 'POST', '/friends', a.token, { username: 'teen_t' }); assert.deepEqual([f1.status, f1.data], [f2.status, f2.data]); assert.equal((await call(t.base, 'GET', '/friends', a.token)).data.outgoing.length, 2);
    assert.equal((await call(t.base, 'GET', '/friends', k.token)).data.incoming.length, 0); assert.equal((await call(t.base, 'GET', '/friends', b.token)).data.incoming.length, 1);
    assert.equal((await t.dm(k, 'adult_b')).status, 403, 'and they cannot write to strangers either');
    // someone they really know: a shared private community, then friends
    const c = (await call(t.base, 'POST', '/communities', b.token, { name: 'Class', encrypted: false })).data, code = (await call(t.base, 'POST', `/communities/${c.id}/invites`, b.token, {})).data.code; await call(t.base, 'POST', `/invites/${code}/join`, k.token);
    await call(t.base, 'POST', '/friends', b.token, { username: 'teen_t' }); assert.equal((await call(t.base, 'GET', '/friends', k.token)).data.incoming.length, 1); await t.dm(b, 'teen_t'); assert.deepEqual(await t.dms(k), []);
    await call(t.base, 'POST', '/friends', k.token, { username: 'adult_b' }); const now = await t.dms(k); assert.equal(now.length, 1); assert.equal(now[0].requestState, null, 'friends are let in'); assert.equal((await t.dm(k, 'adult_b')).status, 200);
    // a public community is not a reason
    const p = (await call(t.base, 'POST', '/communities', a.token, { name: 'Open', encrypted: false })).data; await call(t.base, 'PATCH', `/communities/${p.id}`, a.token, { public: true }); await call(t.base, 'POST', `/communities/${p.id}/join`, k.token); assert.equal((await call(t.base, 'GET', '/friends', k.token)).data.incoming.length, 0);
    // the age is answered: what was kept back appears as a request
    await call(t.base, 'PUT', '/me/birth', u.token, { birth: ADULT }); assert.equal((await t.dms(u))[0].requestState, 'pending');
  } finally { await t.close(); }
});

test('guests, friends-only, and adults-only channels', async () => {
  const t = await setup();
  try {
    const a = await t.person('adult_a', ADULT), b = await t.person('adult_b', ADULT), k = await t.person('teen_t', TEEN), g = (await call(t.base, 'POST', '/register', null, { quick: true, name: 'visitor' })).data; await call(t.base, 'PUT', '/me/birth', g.token, { birth: ADULT });
    const no = await t.dm(g, 'adult_a'); assert.equal(no.status, 403); assert.equal(no.data.guest, true); assert.equal((await call(t.base, 'POST', '/friends', g.token, { username: 'adult_a' })).status, 403);
    assert.deepEqual((await call(t.base, 'PUT', '/me/dm-settings', b.token, { friendsOnly: true })).data, { screenDms: true, friendsOnly: true }); await t.dm(a, 'adult_b'); assert.equal((await t.dms(b))[0].requestState, 'hidden'); assert.equal((await t.dms(a))[0].waiting, true);
    const c = (await call(t.base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data, code = (await call(t.base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code; for (const u of [b, k]) await call(t.base, 'POST', `/invites/${code}/join`, u.token);
    const ch = (await call(t.base, 'POST', `/communities/${c.id}/channels`, a.token, { name: 'late', kind: 'text' })).data; await call(t.base, 'PATCH', `/channels/${ch.id}`, a.token, { nsfw: true });
    assert.equal((await call(t.base, 'GET', `/channels/${ch.id}/messages`, b.token)).status, 200); assert.equal((await call(t.base, 'GET', `/channels/${ch.id}/messages`, k.token)).status, 404); assert.ok(!JSON.stringify((await call(t.base, 'GET', '/communities', k.token)).data).includes(ch.id));
    const own = (await call(t.base, 'POST', '/communities', k.token, { name: 'Mine', encrypted: false })).data; assert.equal((await call(t.base, 'PATCH', `/channels/${own.channels[0].id}`, k.token, { nsfw: true })).status, 403);
  } finally { await t.close(); }
});

test('child safety reports: blocks at once, emails the operator without details, skips community admins, and two people are enough to stop someone', async () => {
  const box = mailbox(), t = await setup({ sendMail: box.send, signinBase: 'http://127.0.0.1:9' });
  try {
    const boss = await t.person('boss', ADULT); t.sql("UPDATE users SET is_admin = 1, email = 'boss@example.com' WHERE username = 'boss'"); await setUp(t.base, boss.token); box.mails.length = 0;
    const bad = await t.person('bad_b', ADULT), x = await t.person('teen_x', TEEN), y = await t.person('adult_y', ADULT), z = await t.person('adult_z', ADULT); t.sql('UPDATE users SET created_at = created_at - 200000000');
    const c = (await call(t.base, 'POST', '/communities', bad.token, { name: 'Their place', encrypted: false })).data, code = (await call(t.base, 'POST', `/communities/${c.id}/invites`, bad.token, {})).data.code; await call(t.base, 'POST', `/invites/${code}/join`, x.token);
    const m = (await call(t.base, 'POST', `/channels/${c.channels[0].id}/messages`, bad.token, { content: 'come talk to me' })).data; assert.equal((await call(t.base, 'POST', `/messages/${m.id}/report`, x.token, { child: true })).status, 201);
    assert.deepEqual((await call(t.base, 'GET', '/blocks', x.token)).data.blocks.map((b: any) => b.username), ['bad_b']); assert.deepEqual((await call(t.base, 'GET', `/communities/${c.id}/reports`, bad.token)).data.reports, [], 'the owner here is the person reported');
    const id = (await call(t.base, 'GET', '/admin/reports', boss.token)).data.reports[0]; assert.equal(id.kind, 'child'); assert.equal(id.author, 'bad_b'); assert.equal(id.snapshot, 'come talk to me'); assert.equal((await call(t.base, 'POST', `/reports/${id.id}/resolve`, bad.token, { action: 'dismiss' })).status, 404);
    const mail = box.last('boss@example.com')!; assert.match(mail.subject, /Child safety/); assert.ok(!/bad_b|teen_x|come talk/.test(mail.text + mail.html), 'no names or words in the email'); assert.match(mail.text, /\/admin/);
    assert.equal((await t.dm(bad, 'adult_z')).status, 201, 'one report alone does not punish'); assert.equal((await call(t.base, 'POST', `/users/${bad.id}/report`, y.token, { child: true, reason: 'asked my sister for pictures' })).status, 201); assert.equal((await call(t.base, 'POST', `/users/${bad.id}/report`, y.token, { child: true })).status, 409);
    assert.equal((await t.dm(bad, 'boss')).status, 403); assert.equal((await call(t.base, 'POST', '/friends', bad.token, { username: 'boss' })).status, 403);
    for (const r of (await call(t.base, 'GET', '/admin/reports', boss.token)).data.reports) assert.equal((await call(t.base, 'POST', `/reports/${r.id}/resolve`, boss.token, { action: 'dismiss' })).status, 200); assert.equal((await t.dm(bad, 'boss')).status, 201);
    assert.equal((await call(t.base, 'POST', `/users/${bad.id}/report`, z.token, { reason: 'spam' })).status, 201); assert.equal((await call(t.base, 'POST', `/users/${z.id}/report`, z.token, { reason: 'me' })).status, 404); assert.equal((await call(t.base, 'GET', '/blocks', z.token)).data.blocks.length, 0);
    assert.equal((await call(t.base, 'POST', '/admin/users/teen_x/ask-age', boss.token)).status, 200); assert.equal((await call(t.base, 'GET', '/me', x.token)).data.user.needsAge, true);
  } finally { await t.close(); }
});

test('a guest is asked about a name that is in use, and posts links only after keeping the account', async () => {
  const t = await setup();
  try {
    const quick = (body: any) => call(t.base, 'POST', '/register', null, { quick: true, ...body }), a = await t.person('adult_a', ADULT), first = (await quick({ name: 'Trevor' })).data; await call(t.base, 'PUT', '/me/birth', first.token, { birth: ADULT });
    const again = await quick({ name: 'trevor' }); assert.equal(again.status, 409); assert.equal(again.data.taken, true);
    const other = await quick({ name: 'Trevor', another: true }); assert.equal(other.status, 201); assert.notEqual(other.data.user.username, 'Trevor');
    const c = (await call(t.base, 'POST', '/communities', a.token, { name: 'Den', encrypted: false })).data, code = (await call(t.base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code; await call(t.base, 'POST', `/invites/${code}/join`, first.token);
    const say = (content: string) => call(t.base, 'POST', `/channels/${c.channels[0].id}/messages`, first.token, { content });
    const ok = await say('hello'); assert.equal(ok.status, 201); const no = await say('win at https://x.example'); assert.equal(no.status, 403); assert.equal(no.data.guest, true);
    assert.equal((await call(t.base, 'PATCH', `/messages/${ok.data.id}`, first.token, { content: 'win at www.x.example' })).status, 403, 'nor by editing');
    await call(t.base, 'POST', '/me/password', first.token, { newPassword: 'a-long-password' }); assert.equal((await say('win at https://x.example')).status, 201);
  } finally { await t.close(); }
});

test('before the age is known: look around and protect yourself, but nothing that reaches others', async () => {
  const t = await setup();
  try {
    const a = await t.person('adult_a', ADULT), n = await t.person('new_n', null), go = (m: string, p: string, b?: unknown) => call(t.base, m, p, n.token, b), c = (await call(t.base, 'POST', '/communities', a.token, { name: 'Hall', encrypted: false })).data, ch = c.channels.find((x: any) => x.kind === 'text').id, code = (await call(t.base, 'POST', `/communities/${c.id}/invites`, a.token, {})).data.code;
    const msg = (await call(t.base, 'POST', `/channels/${ch}/messages`, a.token, { content: 'welcome' })).data.id;
    assert.ok((await go('POST', `/invites/${code}/join`)).status < 300); assert.equal((await go('GET', `/channels/${ch}/messages`)).data.messages[0].content, 'welcome'); assert.ok((await go('POST', `/channels/${ch}/read`, {})).status !== 403 || !(await go('POST', `/channels/${ch}/read`, {})).data.needsAge);
    const shut: [string, string, unknown?][] = [['POST', `/channels/${ch}/messages`, { content: 'hi' }], ['PUT', `/messages/${msg}/reactions/%F0%9F%91%8D`], ['POST', `/channels/${ch}/attachments`, 'x'], ['POST', `/messages/${msg}/thread`, { name: 'x' }], ['POST', '/dms', { usernames: ['adult_a'] }], ['POST', '/friends', { username: 'adult_a' }], ['POST', '/communities', { name: 'Mine' }],
      ['PUT', '/me/profile', { bio: 'x' }], ['PUT', '/me/status', { status: 'x' }], ['PUT', '/me/image?kind=avatar', 'x'], ['PUT', `/communities/${c.id}/nickname`, { nickname: 'x' }], ['POST', `/communities/${c.id}/invites`, {}], ['POST', `/communities/${c.id}/events`, {}], ['POST', '/bots', { username: 'botty' }], ['POST', '/oauth/apps', { name: 'x' }], ['POST', '/something/new']];
    for (const [m, p, b] of shut) { const r = await go(m, p, b); assert.deepEqual([r.status, r.data.needsAge], [403, true], m + ' ' + p); }
    assert.equal((await go('POST', `/blocks/${a.id}`)).status, 200); assert.ok((await go('POST', `/users/${a.id}/report`, { child: true })).status < 300, 'asking for help is never shut'); assert.equal((await go('DELETE', `/blocks/${a.id}`)).status, 200);
    assert.equal((await go('PUT', '/me/birth', { birth: TEEN })).status, 200); assert.equal((await go('POST', `/channels/${ch}/messages`, { content: 'hi' })).status, 201);
    const bye = await t.person('bye_b', null); assert.equal((await call(t.base, 'DELETE', '/me', bye.token, { password: 'correct-horse-battery' })).status, 200, 'leaving needs no answer');
  } finally { await t.close(); }
});
