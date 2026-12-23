import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.ts';
import { call, PW, reg } from './helpers.ts';
import { GOOGLE, mailbox, providers, setUp } from './signin-helpers.ts';

const start = async (on = true) => {
  const p = await providers(), box = mailbox(), dir = mkdtempSync(join(tmpdir(), 'cv-signin-')), dbPath = join(dir, 'c.db');
  const app = await createApp({ rateLimit: false, dbPath, dataDir: dir, basePath: '/cv', sendMail: box.send, signinBase: p.base }), base = `http://localhost:${app.port}/cv`, db = new DatabaseSync(dbPath);
  const boss = await reg(base, 'boss'); db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(boss.id);
  if (on) assert.deepEqual(await setUp(base, boss.token), [200, 200, 200]);
  return { p, box, dir, db, base, boss, close: async () => { db.close(); p.close(); await app.close(); } };
};
const s256 = (v: string) => createHash('sha256').update(v).digest('base64url');
/** Everything a browser does up to coming back from the provider. */
async function visit(base: string, provider: string, token: string | null = null, body: object = {}) {
  const secret = randomBytes(32).toString('base64url'), s = await call(base, 'POST', `/auth/${provider}/start`, token, { challenge: s256(secret), ...body });
  if (s.status !== 200) return { status: s.status, data: s.data, secret, ticket: '', url: '' };
  const there = await fetch(s.data.url, { redirect: 'manual' }), back = await fetch(there.headers.get('location')!, { redirect: 'manual' }), where = back.headers.get('location')!;
  return { status: 200, data: s.data, secret, url: s.data.url, returnUrl: there.headers.get('location')!, where, ticket: where.split('#/auth/t.')[1] ?? '' };
}
const finish = (base: string, v: { ticket: string; secret: string }, more: object = {}, token: string | null = null) => call(base, 'POST', '/auth/finish', token, { ticket: v.ticket, secret: v.secret, ...more });

test('everything is off until an admin sets it up, and secrets never come back out', async () => {
  const s = await start(false);
  try {
    assert.deepEqual((await call(s.base, 'GET', '/config')).data.signin, { email: false, providers: [] });
    assert.equal((await call(s.base, 'POST', '/email/start', null, { email: 'a@example.com' })).status, 404);
    assert.equal((await call(s.base, 'POST', '/auth/google/start', null, { challenge: s256('x') })).status, 404);
    const plain = await reg(s.base, 'plain'); assert.equal((await call(s.base, 'GET', '/admin/signin', plain.token)).status, 404);
    assert.equal((await call(s.base, 'PUT', '/admin/signin/google', s.boss.token, { ...GOOGLE, secret: 'wrong-secret-123456', origin: new URL(s.base).origin })).status, 422, 'a wrong secret is caught');
    assert.equal((await call(s.base, 'PUT', '/admin/signin/google', s.boss.token, { ...GOOGLE, origin: 'http://evil.example' })).status, 400);
    assert.deepEqual(await setUp(s.base, s.boss.token), [200, 200, 200]);
    assert.equal(s.box.mails[0].to, 'boss@example.com');
    const shown = JSON.stringify((await call(s.base, 'GET', '/admin/signin', s.boss.token)).data); assert.doesNotMatch(shown, /fake-/);
    assert.equal(statSync(join(s.dir, 'signin.json')).mode & 0o777, 0o600); assert.match(readFileSync(join(s.dir, 'signin.json'), 'utf8'), /fake-google/);
    assert.deepEqual((await call(s.base, 'GET', '/config')).data.signin, { email: true, providers: ['google', 'discord'] });
    assert.equal((await call(s.base, 'DELETE', '/admin/signin/discord', s.boss.token)).status, 200);
    assert.deepEqual((await call(s.base, 'GET', '/config')).data.signin.providers, ['google']);
  } finally { await s.close(); }
});

test('email: confirm it, sign in with a link, choose a new password; links work once', async () => {
  const s = await start();
  try {
    const u = await reg(s.base, 'Maya'), mail = 'maya@example.com', use = (token: string | undefined, more = {}) => call(s.base, 'POST', '/email/use', null, { token, ...more });
    assert.equal((await call(s.base, 'PUT', '/me/email', u.token, { email: mail, password: 'not my password' })).status, 401);
    assert.equal((await call(s.base, 'PUT', '/me/email', u.token, { email: 'a@b\nBcc: x@example.com', password: PW })).status, 400);
    assert.equal((await call(s.base, 'PUT', '/me/email', u.token, { email: ' MAYA@example.com ', password: PW })).status, 202);
    // not confirmed yet: it opens nothing
    const before = s.box.mails.length; assert.equal((await call(s.base, 'POST', '/email/start', null, { email: mail })).status, 202); assert.equal(s.box.mails.length, before);
    const confirm = s.box.token(mail)!; assert.deepEqual((await call(s.base, 'POST', '/email/look', null, { token: confirm })).data, { kind: 'verify', email: mail, username: 'Maya', totp: false });
    assert.equal((await use(confirm)).data.token, undefined, 'confirming signs nobody in'); assert.equal((await use(confirm)).status, 404);
    assert.equal((await call(s.base, 'GET', '/me', u.token)).data.user.email, mail);
    // the same answer for an address nobody uses
    const known = await call(s.base, 'POST', '/email/start', null, { email: mail }), unknown = await call(s.base, 'POST', '/email/start', null, { email: 'nobody@example.com' });
    assert.deepEqual([known.status, known.data], [unknown.status, unknown.data]); assert.equal(s.box.last('nobody@example.com'), undefined);
    assert.match(s.box.last(mail)!.text, new RegExp(`${new URL(s.base).origin}/cv/app#/mail/`));
    const link = s.box.token(mail), inn = await use(link); assert.equal(inn.status, 200); assert.equal((await call(s.base, 'GET', '/me', inn.data.token)).data.user.username, 'Maya'); assert.equal((await use(link)).status, 404);
    // a new password
    await call(s.base, 'POST', '/email/start', null, { email: mail, kind: 'reset' }); const old = s.box.token(mail);
    await call(s.base, 'POST', '/email/start', null, { email: mail, kind: 'reset' }); const reset = s.box.token(mail);
    assert.equal((await use(old, { newPassword: 'a brand new password' })).status, 404, 'only the newest link works');
    assert.equal((await use(reset, { newPassword: 'short' })).status, 400);
    const done = await use(reset, { newPassword: 'a brand new password' }); assert.equal(done.status, 200); assert.equal(done.data.recoveryCode, undefined, 'the recovery code still works, so it is not replaced');
    assert.equal((await call(s.base, 'GET', '/me', u.token)).status, 401); assert.equal((await call(s.base, 'GET', '/me', inn.data.token)).status, 401);
    assert.equal((await call(s.base, 'POST', '/login', null, { username: 'Maya', password: PW })).status, 401);
    assert.equal((await call(s.base, 'POST', '/login', null, { username: 'Maya', password: 'a brand new password' })).status, 200);
    assert.match(s.box.last(mail)!.text, /password was changed/);
    assert.equal((await call(s.base, 'POST', '/recover', null, { username: 'Maya', recoveryCode: u.recovery, newPassword: 'yet another password' })).status, 200);
    // expired
    await call(s.base, 'POST', '/email/start', null, { email: mail }); s.db.prepare('UPDATE mail_codes SET expires = 1').run(); assert.equal((await use(s.box.token(mail))).status, 404);
    // somebody else's address
    const o = await reg(s.base, 'Other'); assert.equal((await call(s.base, 'PUT', '/me/email', o.token, { email: mail, password: PW })).status, 202, 'not told that it is taken');
    assert.match(s.box.last(mail)!.text, /already belongs to Maya/); assert.equal(s.box.token(mail), undefined);
    // nobody else can see it
    assert.doesNotMatch(JSON.stringify((await call(s.base, 'GET', '/users/Maya', o.token)).data), /example\.com/);
  } finally { await s.close(); }
});

test('an email account does not get past two-factor sign-in', async () => {
  const s = await start();
  try {
    const u = await reg(s.base, 'Safe'); s.db.prepare("UPDATE users SET email='safe@example.com', totp_enabled=1, totp_secret='JBSWY3DPEHPK3PXP' WHERE id=?").run(u.id);
    for (const kind of ['signin', 'reset']) {
      await call(s.base, 'POST', '/email/start', null, { email: 'safe@example.com', kind });
      for (const totp of [undefined, '000000']) { const r = await call(s.base, 'POST', '/email/use', null, { token: s.box.token('safe@example.com'), newPassword: 'a brand new password', totp }); assert.equal(r.status, 401); assert.equal(r.data.totp, true); }
    }
    assert.equal((await call(s.base, 'POST', '/login', null, { username: 'Safe', password: PW })).data.totp, true, 'the password is still the old one');
    s.db.prepare("INSERT INTO identities VALUES ('google','g-safe',?,'x',1)").run(u.id); s.p.who.google = { sub: 'g-safe' };
    const v = await visit(s.base, 'google'), r = await finish(s.base, v); assert.equal(r.status, 401); assert.equal(r.data.totp, true); assert.equal(r.data.token, undefined);
  } finally { await s.close(); }
});

test('Google and Discord: a new account, then the same account again', async () => {
  const s = await start();
  try {
    const v = await visit(s.base, 'google'), q = new URL(v.url).searchParams;
    assert.equal(q.get('redirect_uri'), `${new URL(s.base).origin}/cv/api/auth/google/callback`); assert.equal(q.get('code_challenge_method'), 'S256'); assert.equal(q.get('scope'), 'openid email');
    const fresh = await finish(s.base, v); assert.equal(fresh.data.fresh, true); assert.equal(fresh.data.token, undefined);
    assert.equal((await finish(s.base, v, { username: 'boss' })).status, 409); assert.equal((await finish(s.base, v, { username: 'admin' })).status, 400);
    const made = await finish(s.base, v, { username: 'maya' }); assert.equal(made.status, 201);
    const me = (await call(s.base, 'GET', '/me', made.data.token)).data.user; assert.equal(me.guest, false); assert.equal(me.passwordSet, false); assert.equal(me.email, null, 'the address is only kept when asked');
    assert.equal((await finish(s.base, v, { username: 'maya2' })).status, 400, 'an answer is used once');
    const again = await finish(s.base, await visit(s.base, 'google')); assert.equal((await call(s.base, 'GET', '/me', again.data.token)).data.user.id, me.id);
    for (const n of ['a', 'b', 'c']) assert.equal((await call(s.base, 'POST', '/communities', made.data.token, { name: n })).status, 201, 'not held to the guest limit');
    assert.equal((await call(s.base, 'DELETE', '/me/linked/google', made.data.token, {})).status, 409, 'the only way in stays');
    const d = await visit(s.base, 'discord'), ask = await finish(s.base, d); assert.equal(ask.data.suggest, 'wrenx');
    const w = await finish(s.base, d, { username: 'wren', keepEmail: true }); assert.equal((await call(s.base, 'GET', '/me', w.data.token)).data.user.email, 'wren@example.com');
    assert.equal((await call(s.base, 'POST', '/login', null, { username: 'wren', password: 'unset' })).status, 401);
  } finally { await s.close(); }
});

test('Google and Discord: an answer is useless in another browser, and accounts are never merged by address', async () => {
  const s = await start();
  try {
    const v = await visit(s.base, 'google'); assert.equal((await finish(s.base, { ticket: v.ticket, secret: randomBytes(32).toString('base64url') })).status, 400);
    assert.match((await fetch(v.returnUrl!, { redirect: 'manual' })).headers.get('location')!, /#\/auth\/expired$/, 'the return address works once');
    for (const tweak of [{ aud: 'someone-else' }, { iss: 'https://evil.example' }, { nonce: 'wrong' }, { exp: 1 }, { sub: '' }]) { s.p.who.tweak = tweak; assert.match((await visit(s.base, 'google')).where!, /#\/auth\/failed$/, JSON.stringify(tweak)); }
    s.p.who.tweak = {};
    const u = await reg(s.base, 'Maya'); s.db.prepare("UPDATE users SET email='maya@example.com' WHERE id=?").run(u.id);
    const twin = await finish(s.base, await visit(s.base, 'google')); assert.equal(twin.status, 409); assert.match(twin.data.error, /Maya/);
    s.p.who.google = { sub: 'g-9', email: 'maya@example.com', email_verified: false }; const un = await finish(s.base, await visit(s.base, 'google')); assert.equal(un.data.fresh, true); assert.equal(un.data.email, null, 'an unconfirmed address counts for nothing');
    // connecting
    s.p.who.google = { sub: 'g-1', email: 'maya@example.com', email_verified: true };
    assert.equal((await visit(s.base, 'google', null, { link: true })).status, 401); assert.equal((await visit(s.base, 'google', u.token, { link: true, password: 'wrong password' })).status, 401);
    const l = await visit(s.base, 'google', u.token, { link: true, password: PW }), o = await reg(s.base, 'Other');
    assert.equal((await finish(s.base, l, {}, o.token)).status, 400, 'only for the person who began it'); assert.equal((await finish(s.base, l, {}, u.token)).data.linked, 'google');
    const inn = await finish(s.base, await visit(s.base, 'google')); assert.equal(inn.data.user.id, u.id);
    assert.equal((await finish(s.base, await visit(s.base, 'google', o.token, { link: true, password: PW }), {}, o.token)).status, 409);
    assert.equal((await call(s.base, 'DELETE', '/me/linked/google', u.token, { password: PW })).status, 200); assert.equal((await finish(s.base, await visit(s.base, 'google'))).status, 409);
    // a suspended account stays out, a deleted one leaves nothing behind
    s.db.prepare("INSERT INTO identities VALUES ('discord','900000000000000001',?,'x',1)").run(o.id); s.db.prepare('UPDATE users SET suspended=1 WHERE id=?').run(o.id); assert.equal((await finish(s.base, await visit(s.base, 'discord'))).status, 403);
    assert.equal((await call(s.base, 'DELETE', '/me', u.token, { password: PW })).status, 200); assert.equal((s.db.prepare("SELECT COUNT(*) n FROM users WHERE email='maya@example.com'").get() as any).n, 0);
  } finally { await s.close(); }
});
