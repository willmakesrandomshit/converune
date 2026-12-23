// Optional ways in, next to username + password and guests: email (sign-in links and password resets), Google and Discord.
// Nothing here is needed to use Converune, and each part stays off until an admin sets it up in the admin page.
import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { HttpError, hashPassword, newRecoveryCode, now, sha, totpVerify } from './lib.ts';

export interface Mail { to: string; subject: string; text: string; html: string }
export interface MailSettings { host: string; port: number; user: string; pass: string; from: string }
interface Client { id: string; secret: string }
interface Settings { origin?: string; mail?: MailSettings; google?: Client; discord?: Client }
export type Provider = 'google' | 'discord';
export const PROVIDERS: Record<Provider, { name: string; authorize: string; token: string; scope: string }> = {
  google: { name: 'Google', authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'openid email' },
  discord: { name: 'Discord', authorize: 'https://discord.com/oauth2/authorize', token: 'https://discord.com/api/oauth2/token', scope: 'identify email' },
};
type Reply = readonly [number, unknown];
type Redirect = { raw: true; status: number; headers: Record<string, string>; body: string };
interface Deps {
  one: <T = any>(sql: string, ...p: any[]) => T | undefined; all: <T = any>(sql: string, ...p: any[]) => T[]; run: (sql: string, ...p: any[]) => { changes: number | bigint }; tx: <T>(fn: () => T) => T;
  lim: (key: string, max: number, windowMs: number) => void; str: (v: unknown, min: number, max: number, what: string) => string; jbody: (req: IncomingMessage) => Promise<any>;
  audit: (cid: string | null, actor: string, action: string, target?: string, detail?: string) => void;
  authUser: (token?: string) => any; checkPassword: (u: any, given: unknown) => Promise<boolean>; newSession: (uid: string, ua?: string) => string; signOutEverywhere: (uid: string) => void;
  freeName: (v: unknown) => string; joinOfficial: (uid: string) => void; canRegister: (ip: string) => void;
  file: string; base: string; /** After a move: the new address for links, and the old one that Google and Discord know. */ publicUrl?: string; callbackUrl?: string;
  /** Tests only. */
  send?: (m: Mail) => Promise<void>; fetchBase?: string;
}

const LINK_LIFE = 30 * 60_000, STATE_LIFE = 10 * 60_000, MAX_WAITING = 5000;
const same = (a: string, b: string) => { const x = Buffer.from(sha(a)), y = Buffer.from(sha(b)); return timingSafeEqual(x, y); };
const s256 = (v: string) => createHash('sha256').update(v).digest('base64url');
const isProvider = (v: string): v is Provider => v === 'google' || v === 'discord';
const html = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function cleanEmail(v: unknown): string {
  const s = String(v ?? '').trim().toLowerCase();
  if (s.length > 254 || !/^[^\s@<>()[\]\\,;:"\u0000-\u001f\u007f-\uffff]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(s)) throw new HttpError(400, 'that does not look like an email address');
  return s;
}
async function smtp(s: MailSettings, m: Mail) {
  const { createTransport } = await import('nodemailer');
  const t = createTransport({ name: s.from.split('@')[1], /* else this computer's own name goes out in the headers */ host: s.host, port: s.port, secure: s.port === 465, requireTLS: true, tls: { minVersion: 'TLSv1.2' }, auth: { user: s.user, pass: s.pass }, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000, disableFileAccess: true, disableUrlAccess: true });
  try { await t.sendMail({ from: { name: 'Converune', address: s.from }, to: m.to, subject: m.subject, text: m.text, html: m.html, headers: { 'Auto-Submitted': 'auto-generated' } }); } finally { t.close(); }
}

export function createSignin(d: Deps) {
  let conf: Settings = {};
  if (existsSync(d.file)) try { conf = JSON.parse(readFileSync(d.file, 'utf8')); } catch { console.error('the sign-in settings file cannot be read; email, Google and Discord sign-in are off'); }
  const save = (next: Settings) => { const tmp = d.file + '.new'; rmSync(tmp, { force: true }); writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 }); renameSync(tmp, d.file); conf = next; };
  const mailOn = () => !!conf.origin && (!!conf.mail || !!d.send);
  const providers = () => (['google', 'discord'] as const).filter((p) => conf.origin && conf[p]);
  // After a move the address Google and Discord know stays the old one, which keeps answering them.
  const callback = (p: Provider, origin = conf.origin) => `${d.callbackUrl ?? origin + d.base}/api/auth/${p}/callback`;

  // ---------- email ----------
  const post = (to: string, subject: string, lines: string[], button?: { text: string; link: string }) => {
    const foot = 'Converune sent this because someone used this address there. It never asks for your password by email.';
    const m: Mail = { to, subject, text: [...lines, ...(button ? [`${button.text}:\n${button.link}`] : []), foot].join('\n\n'),
      html: `<div style="font:16px/1.5 system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;color:#10302a">${lines.map((l) => `<p>${html(l)}</p>`).join('')}${button ? `<p style="margin:28px 0"><a href="${html(button.link)}" style="background:#0d6b57;color:#fff;padding:13px 22px;border-radius:10px;text-decoration:none;font-weight:600">${html(button.text)}</a></p>` : ''}<p style="font-size:13px;color:#5b736d">${html(foot)}</p></div>` };
    // Not awaited: how long an answer takes must not tell anyone whether an address has an account.
    (d.send ? d.send(m) : smtp(conf.mail!, m)).catch((e) => console.error('email could not be sent:', e?.code ?? 'unknown error'));
  };
  const note = (u: any, what: string) => { if (u?.email && mailOn()) post(u.email, 'Something changed on your Converune account', [`Hi ${u.username},`, what, 'If this was not you, open Converune, choose "Forgot password?" and pick a new password.']); };
  const link = (kind: string, uid: string, email: string) => {
    const token = randomBytes(32).toString('base64url');
    d.run('DELETE FROM mail_codes WHERE (user_id = ? AND kind = ?) OR expires <= ?', uid, kind, now());
    d.run('INSERT INTO mail_codes (hash, user_id, email, kind, expires) VALUES (?,?,?,?,?)', sha(token), uid, email, kind, now() + LINK_LIFE);
    return `${d.publicUrl ?? conf.origin + d.base}/app#/mail/${token}`; // after the #, so it is never sent to a server or written to a log
  };
  const sendLimits = (ip: string, email: string) => { d.lim(`mailip:${ip}`, 10, 3600_000); d.lim(`mailto:${email}`, 4, 3600_000); d.lim('mail:all', 500, 86400_000); };
  const active = 'deleted_at IS NULL AND suspended = 0 AND is_bot = 0';
  const secondStep = (u: any, code: unknown) => {
    if (!u.totp_enabled) return;
    if (!code) throw new HttpError(401, 'Enter your two-factor code', { totp: true });
    d.lim('second:' + u.id, 10, 600_000);
    const step = totpVerify(u.totp_secret, String(code));
    if (step === null || step <= u.totp_last_step) throw new HttpError(401, 'That two-factor code is not right', { totp: true });
    d.run('UPDATE users SET totp_last_step = ? WHERE id = ?', step, u.id);
  };
  /** Before changing how someone gets in. An account without a password has nothing to ask for. */
  const confirm = async (u: any, b: any) => {
    d.lim(`ways:${u.id}`, 15, 600_000);
    if (u.pw_unset) return;
    if (!await d.checkPassword(u, b.password)) throw new HttpError(401, 'That is not your password');
    secondStep(u, b.totp);
  };
  const byId = (id: string) => d.one<any>(`SELECT * FROM users WHERE id = ? AND ${active}`, id);
  const ways = (uid: string) => d.all<any>('SELECT provider, name FROM identities WHERE user_id = ? ORDER BY provider', uid);

  // ---------- Google and Discord ----------
  // The browser keeps a secret and sends only its hash at the start. The answer can only be picked up with that secret,
  // so a sign-in begun by somebody else is worthless in your browser, and yours in theirs.
  interface Waiting { provider: Provider; challenge: string; nonce: string; verifier: string; link?: string; until: number }
  interface Person { subject: string; name: string; email: string | null }
  const waiting = new Map<string, Waiting>(), tickets = new Map<string, Waiting & { person: Person }>();
  const prune = () => { for (const m of [waiting, tickets]) { for (const [k, v] of m) if (v.until <= now()) m.delete(k); while (m.size >= MAX_WAITING) m.delete(m.keys().next().value!); } };
  const at = (url: string) => d.fetchBase ? d.fetchBase + new URL(url).pathname : url;
  async function exchange(p: Provider, c: Client, redirect: string, code: string, verifier: string) {
    const r = await fetch(at(PROVIDERS[p].token), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'authorization_code', client_id: c.id, client_secret: c.secret, code, redirect_uri: redirect, ...(p === 'google' ? { code_verifier: verifier } : {}) }) });
    return { status: r.status, d: await r.json().catch(() => ({})) as any };
  }
  async function identify(w: Waiting, code: string): Promise<Person> {
    const c = conf[w.provider]!, got = await exchange(w.provider, c, callback(w.provider), code, w.verifier);
    if (got.status !== 200) throw new Error('code refused');
    if (w.provider === 'google') {
      // The token comes straight from Google over TLS, so its contents are checked but its signature adds nothing (OpenID Connect Core 3.1.3.7).
      const t = JSON.parse(Buffer.from(String(got.d.id_token).split('.')[1], 'base64url').toString('utf8'));
      if (!['https://accounts.google.com', 'accounts.google.com'].includes(t.iss) || t.aud !== c.id || !(t.exp * 1000 > now()) || typeof t.nonce !== 'string' || !same(t.nonce, w.nonce) || typeof t.sub !== 'string' || !t.sub) throw new Error('unexpected token');
      return { subject: t.sub, name: String(t.email ?? 'Google account').slice(0, 100), email: t.email_verified === true ? safeEmail(t.email) : null };
    }
    const r = await fetch(at('https://discord.com/api/users/@me'), { redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${got.d.access_token}` } });
    const u = await r.json() as any; if (!r.ok || !/^\d{5,25}$/.test(String(u?.id))) throw new Error('no account');
    return { subject: u.id, name: String(u.username ?? 'Discord account').slice(0, 100), email: u.verified === true ? safeEmail(u.email) : null };
  }
  const safeEmail = (v: unknown) => { try { return cleanEmail(v); } catch { return null; } };
  const go = (hash: string): Redirect => ({ raw: true, status: 302, headers: { location: `${d.publicUrl ?? d.base}/app#/auth/${hash}`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }, body: '' });

  return {
    /** An email from the server to the people who run it. */
    notice: (to: string, subject: string, lines: string[], page: string, button = 'Open the admin page') => { if (mailOn()) post(to, subject, lines, { text: button, link: `${d.publicUrl ?? conf.origin + d.base}${page}` }); },
    config: () => ({ email: mailOn(), providers: providers() }),
    /** Extra facts about the signed-in person, for themselves only. */
    mine: (u: any) => { const linked = ways(u.id); return { email: u.email ?? null, emailPending: d.one<any>("SELECT email FROM mail_codes WHERE user_id = ? AND kind = 'verify' AND expires > ?", u.id, now())?.email ?? null, linked, guest: !!u.pw_unset && !u.email && !linked.length }; },

    /** Everything that works without being signed in. */
    async open(req: IncomingMessage, method: string, path: string, url: URL, auth: string | undefined, ip: string): Promise<Reply | Redirect | null> {
      if (method === 'POST' && path === '/email/start') {
        const b = await d.jbody(req), kind = b.kind === 'reset' ? 'reset' : 'signin', email = cleanEmail(b.email);
        if (!mailOn()) throw new HttpError(404, 'Email is not set up on this server');
        sendLimits(ip, email);
        const u = d.one<any>(`SELECT * FROM users WHERE email = ? AND ${active}`, email);
        if (u) kind === 'reset'
          ? post(email, 'Choose a new Converune password', [`Hi ${u.username},`, 'Use this within 30 minutes to choose a new password. It works once.', 'If you did not ask for this, ignore it: nothing has changed.'], { text: 'Choose a new password', link: link('reset', u.id, email) })
          : post(email, 'Sign in to Converune', [`Hi ${u.username},`, 'Use this within 30 minutes to sign in. It works once. Do not forward this email: whoever opens it can get in.', 'If you did not ask for this, ignore it.'], { text: 'Sign in', link: link('signin', u.id, email) });
        return [202, { ok: true }]; // the same answer either way
      }
      if (method === 'POST' && (path === '/email/look' || path === '/email/use')) {
        d.lim(`mailuse:${ip}`, 30, 600_000);
        const b = await d.jbody(req), hash = sha(String(b.token ?? '')), c = d.one<any>('SELECT * FROM mail_codes WHERE hash = ? AND expires > ?', hash, now()), u = c && byId(c.user_id);
        const gone = () => new HttpError(404, 'This link has run out or was already used. Ask for a new one');
        if (!u || (c.kind !== 'verify' && u.email !== c.email)) throw gone();
        if (path === '/email/look') return [200, { kind: c.kind, email: c.email, username: u.username, totp: !!u.totp_enabled }];
        const take = () => { if (!d.run('DELETE FROM mail_codes WHERE hash = ?', hash).changes) throw gone(); };
        if (c.kind === 'verify') {
          if (d.one('SELECT 1 FROM users WHERE email = ? AND id != ?', c.email, u.id)) throw new HttpError(409, 'Another account already uses this address');
          take(); d.run('UPDATE users SET email = ? WHERE id = ?', c.email, u.id);
          if (u.email && u.email !== c.email) note(u, `Your email address was changed to ${c.email}.`);
          return [200, { ok: true }];
        }
        if (c.kind === 'signin') {
          secondStep(u, b.totp); take();
          return [200, { token: d.newSession(u.id, req.headers['user-agent']), user: { id: u.id, username: u.username } }];
        }
        const pw = d.str(b.newPassword, 10, 200, 'new password (min 10 characters)');
        const next = await hashPassword(u.username, pw), recoveryCode = u.recovery_hash ? undefined : newRecoveryCode();
        secondStep(byId(u.id) ?? u, b.totp); // an email account alone never gets past two-factor
        d.tx(() => {
          take();
          d.run('UPDATE users SET pw_hash = ?, pw_unset = 0, recovery_hash = COALESCE(recovery_hash, ?) WHERE id = ?', next, recoveryCode ? sha(recoveryCode.replace(/-/g, '')) : null, u.id);
          d.run('DELETE FROM mail_codes WHERE user_id = ?', u.id); d.run('DELETE FROM passkeys WHERE user_id = ?', u.id);
        });
        d.signOutEverywhere(u.id); note(u, 'Your password was changed, and every device was signed out.');
        return [200, { token: d.newSession(u.id, req.headers['user-agent']), user: { id: u.id, username: u.username }, recoveryCode }];
      }
      const m = path.match(/^\/auth\/(google|discord)\/(start|callback)$/);
      if (m && isProvider(m[1])) {
        const p = m[1], c = conf[p];
        if (!c || !conf.origin) throw new HttpError(404, `${PROVIDERS[p].name} sign-in is not set up on this server`);
        if (method === 'POST' && m[2] === 'start') {
          d.lim(`auth:${ip}`, 20, 60_000);
          const b = await d.jbody(req); if (!/^[\w-]{43}$/.test(String(b.challenge))) throw new HttpError(400, 'invalid request');
          let owner: string | undefined;
          if (b.link === true) { const s = d.authUser(auth), u = s && byId(s.id); if (!u) throw new HttpError(401, 'authentication required'); await confirm(u, b); owner = u.id; }
          prune(); const state = randomBytes(32).toString('base64url'), w: Waiting = { provider: p, challenge: b.challenge, nonce: randomBytes(24).toString('base64url'), verifier: randomBytes(32).toString('base64url'), link: owner, until: now() + STATE_LIFE };
          waiting.set(state, w);
          const q = new URLSearchParams({ client_id: c.id, redirect_uri: callback(p), response_type: 'code', scope: PROVIDERS[p].scope, state, ...(p === 'google' ? { nonce: w.nonce, code_challenge: s256(w.verifier), code_challenge_method: 'S256', prompt: 'select_account' } : {}) });
          return [200, { url: `${at(PROVIDERS[p].authorize)}?${q}` }];
        }
        if (method === 'GET' && m[2] === 'callback') {
          d.lim(`auth:${ip}`, 20, 60_000);
          const state = url.searchParams.get('state') ?? '', w = waiting.get(state); waiting.delete(state);
          if (!w || w.provider !== p || w.until <= now()) return go('expired');
          const code = url.searchParams.get('code'); if (!code) return go('cancelled');
          let person: Person; try { person = await identify(w, code); } catch (e) { console.error(`${p} sign-in failed:`, (e as Error).message); return go('failed'); }
          const ticket = randomBytes(32).toString('base64url'); prune(); tickets.set(sha(ticket), { ...w, person, until: now() + STATE_LIFE });
          return go('t.' + ticket);
        }
      }
      if (method === 'POST' && path === '/auth/finish') {
        d.lim(`auth:${ip}`, 20, 60_000);
        const b = await d.jbody(req), key = sha(String(b.ticket ?? '')), t = tickets.get(key), stale = () => new HttpError(400, 'That took too long, or it was started in another browser. Try again');
        if (!t || t.until <= now() || !same(s256(String(b.secret ?? '')), t.challenge)) throw stale();
        const { person, provider } = t, name = PROVIDERS[provider].name, known = d.one<any>('SELECT user_id FROM identities WHERE provider = ? AND subject = ?', provider, person.subject);
        if (t.link) {
          const u = d.authUser(auth); if (!u || u.id !== t.link) throw stale();
          tickets.delete(key);
          if (known && known.user_id !== u.id) throw new HttpError(409, `That ${name} account is already connected to another Converune account`);
          d.tx(() => { d.run('DELETE FROM identities WHERE user_id = ? AND provider = ?', u.id, provider); d.run('INSERT INTO identities (provider, subject, user_id, name, created_at) VALUES (?,?,?,?,?)', provider, person.subject, u.id, person.name, now()); });
          note(byId(u.id), `${name} (${person.name}) can now be used to sign in to it.`);
          return [200, { linked: provider }];
        }
        if (known) {
          const u = byId(known.user_id); if (!u) throw new HttpError(403, 'this account is not available');
          secondStep(u, b.totp); tickets.delete(key);
          return [200, { token: d.newSession(u.id, req.headers['user-agent']), user: { id: u.id, username: u.username } }];
        }
        // Never joined up by itself with an account that has the same address: its owner signs in and connects it.
        const twin = person.email && d.one<any>('SELECT username FROM users WHERE email = ?', person.email);
        if (twin) throw new HttpError(409, `You already have an account with this email: ${twin.username}. Sign in to it, then connect ${name} in Settings`);
        if (b.username === undefined) return [200, { fresh: true, provider, email: person.email, suggest: provider === 'discord' ? person.name.replace(/[^A-Za-z0-9_]+/g, '').slice(0, 32) : '' }];
        const username = d.freeName(b.username); d.canRegister(ip);
        const id = randomUUID(), email = b.keepEmail === true ? person.email : null;
        tickets.delete(key);
        d.tx(() => {
          d.run("INSERT INTO users (id, username, pw_hash, created_at, pw_unset, email) VALUES (?,?,'unset',?,1,?)", id, username, now(), email);
          d.run('INSERT INTO identities (provider, subject, user_id, name, created_at) VALUES (?,?,?,?,?)', provider, person.subject, id, person.name, now());
        });
        d.joinOfficial(id);
        return [201, { token: d.newSession(id, req.headers['user-agent']), user: { id, username } }];
      }
      return null;
    },

    /** For the signed-in person. */
    async account(req: IncomingMessage, method: string, path: string, u: any, ip: string): Promise<Reply | null> {
      if (path === '/me/email' && (method === 'PUT' || method === 'DELETE')) {
        const b = await d.jbody(req);
        if (method === 'DELETE') {
          await confirm(u, b); if (u.pw_unset && !ways(u.id).length) throw new HttpError(409, 'This email is your only way in. Set a password first');
          d.run('UPDATE users SET email = NULL WHERE id = ?', u.id); d.run('DELETE FROM mail_codes WHERE user_id = ?', u.id); note(u, 'This email address was removed from it.');
          return [200, { ok: true }];
        }
        if (!mailOn()) throw new HttpError(404, 'Email is not set up on this server');
        const email = cleanEmail(b.email); await confirm(u, b); sendLimits(ip, email);
        const other = d.one<any>('SELECT id, username FROM users WHERE email = ?', email);
        if (other?.id === u.id) return [200, { ok: true, already: true }];
        if (other) post(email, 'You already use this address on Converune', [`Someone tried to add this address to another account. It already belongs to ${other.username}, so nothing has changed.`]);
        else post(email, 'Confirm your email for Converune', [`Hi ${u.username},`, 'Use this within 30 minutes to add this address to your account. You can then use it to sign in or to choose a new password.', 'If you did not ask for this, ignore it.'], { text: 'Confirm this address', link: link('verify', u.id, email) });
        return [202, { ok: true }];
      }
      const m = path.match(/^\/me\/linked\/(google|discord)$/);
      if (m && method === 'DELETE') {
        await confirm(u, await d.jbody(req));
        if (u.pw_unset && !u.email && ways(u.id).length < 2) throw new HttpError(409, `${PROVIDERS[m[1] as Provider].name} is your only way in. Set a password first`);
        if (d.run('DELETE FROM identities WHERE user_id = ? AND provider = ?', u.id, m[1]).changes) note(u, `${PROVIDERS[m[1] as Provider].name} can no longer be used to sign in to it.`);
        return [200, { ok: true }];
      }
      return null;
    },

    /** Write-only, like the other admin keys: secrets can be replaced or removed, never read back. */
    async admin(req: IncomingMessage, method: string, path: string, u: any): Promise<Reply | null> {
      if (path === '/admin/signin' && method === 'GET') return [200, { mail: conf.mail ? { host: conf.mail.host, from: conf.mail.from } : null, google: !!conf.google, discord: !!conf.discord, callbacks: d.callbackUrl ? { google: callback('google'), discord: callback('discord') } : null }];
      const part = path.match(/^\/admin\/signin\/(mail|google|discord)$/)?.[1] as 'mail' | Provider | undefined; if (!part) return null;
      if (method === 'DELETE') { const { [part]: _gone, ...rest } = conf; save(rest); d.audit(null, u.id, `signin-${part}.remove`); return [200, { ok: true }]; }
      if (method !== 'PUT') return null;
      d.lim(`signinset:${u.id}`, 20, 600_000);
      const b = await d.jbody(req); let origin: URL; try { origin = new URL(String(b.origin)); } catch { throw new HttpError(400, 'invalid address'); }
      if (origin.origin !== b.origin || !(origin.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(origin.hostname))) throw new HttpError(400, 'open this page over https first');
      if (part === 'mail') {
        const s: MailSettings = { host: String(b.host ?? '').trim().toLowerCase(), port: Number(b.port), user: String(b.user ?? '').trim(), pass: String(b.pass ?? '').trim(), from: cleanEmail(b.from) }, to = cleanEmail(b.test);
        if (!/^[a-z0-9.-]{3,253}$/.test(s.host) || ![465, 587, 2525].includes(s.port) || !s.user || s.user.length > 254 || !s.pass || s.pass.length > 500) throw new HttpError(400, 'fill in the mail server, port, username and password');
        const m: Mail = { to, subject: 'Converune can send email', text: 'This is the test message. Email sign-in and password resets are on.', html: '<p>This is the test message. Email sign-in and password resets are on.</p>' };
        try { await (d.send ? d.send(m) : smtp(s, m)); } catch (e: any) {
          // Codes only: the server's own words can contain the username.
          console.error(`email set-up failed: ${String(e?.code ?? 'no code').slice(0, 30)} ${Number(e?.responseCode) || ''}`.trim());
          throw new HttpError(422, e?.code === 'EAUTH' ? `The mail server did not accept that username and password.${/\.(me|icloud)\.com$/.test(s.host) ? ' iCloud needs an app-specific password from account.apple.com, not your normal Apple password' : ''}` : e?.code === 'EENVELOPE' ? `The mail server does not let you send from ${s.from}, or refused ${to}` : `Could not send the test message (${String(e?.code ?? 'no answer').slice(0, 30)})`);
        }
        save({ ...conf, origin: origin.origin, mail: s });
      } else {
        const c: Client = { id: String(b.id ?? '').trim(), secret: String(b.secret ?? '').trim() };
        if (!(part === 'google' ? /^[\w-]{10,100}\.apps\.googleusercontent\.com$/ : /^\d{15,25}$/).test(c.id)) throw new HttpError(400, part === 'google' ? 'a Google client ID ends in .apps.googleusercontent.com' : 'a Discord client ID is a long number');
        if (!/^[\w-]{16,200}$/.test(c.secret)) throw new HttpError(400, 'that does not look like a client secret');
        // A made-up code is always refused, but the reason tells whether the ID and secret themselves are right.
        const r = await exchange(part, c, callback(part, origin.origin), 'check-only', 'x'.repeat(43)).catch(() => null);
        if (!r || r.status >= 500) throw new HttpError(422, `Could not reach ${PROVIDERS[part].name} to check it. Try again`);
        if (r.status === 401 || /invalid_client|unauthorized_client/.test(String(r.d.error))) throw new HttpError(422, `${PROVIDERS[part].name} did not accept that ID and secret`);
        if (r.d.error === 'redirect_uri_mismatch') throw new HttpError(422, `Add the return address to the ${PROVIDERS[part].name} app first`);
        save({ ...conf, origin: origin.origin, [part]: c });
      }
      d.audit(null, u.id, `signin-${part}.set`); return [200, { ok: true }];
    },
  };
}
