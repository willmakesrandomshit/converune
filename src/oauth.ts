// "Log in with Converune": OAuth 2 authorization code flow with PKCE, for apps that run on their own server.
// App tokens live in their own table and only work on the two endpoints below. They can never read messages or act as a person.
import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { HttpError, now, readBody, sha } from './lib.ts';

type Reply = readonly [number, unknown];
interface Deps {
  one: <T = any>(sql: string, ...p: any[]) => T | undefined; all: <T = any>(sql: string, ...p: any[]) => T[]; run: (sql: string, ...p: any[]) => { changes: number | bigint };
  lim: (key: string, max: number, windowMs: number) => void; str: (v: unknown, min: number, max: number, what: string) => string;
  jbody: (req: IncomingMessage) => Promise<any>; audit: (cid: string | null, actor: string, action: string, target?: string, detail?: string) => void;
  profile: (id: string) => unknown; communities: (id: string) => unknown[];
}
export const SCOPES: Record<string, string> = { identify: 'See your username, display name and badges', communities: 'See the names of communities you are in, and your role in each' };
const TOKEN_LIFE = 7 * 86400_000, CODE_LIFE = 2 * 60_000;
const same = (a: string, b: string) => { const x = Buffer.from(sha(a)), y = Buffer.from(sha(b)); return timingSafeEqual(x, y); };

function redirectUri(v: unknown): string {
  let u: URL; try { u = new URL(String(v)); } catch { throw new HttpError(400, 'invalid redirect address'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && local)) || u.hash || u.username || u.password || String(v).length > 300) throw new HttpError(400, 'redirect addresses must be https (or http on localhost), without a # part');
  return String(v);
}

export function createOauth(d: Deps) {
  const codes = new Map<string, { app: string; user: string; redirect: string; scopes: string; challenge: string; expires: number }>();
  const appOut = (a: any) => ({ id: a.id, name: a.name, redirectUris: JSON.parse(a.redirect_uris) });

  /** Validate a login request. Nothing is ever sent to a redirect address that was not registered for the app. */
  function parse(p: (k: string) => string | null) {
    const app = d.one<any>('SELECT a.*, u.username AS owner FROM oauth_apps a JOIN users u ON u.id = a.owner_id WHERE a.id = ? AND u.suspended = 0 AND u.deleted_at IS NULL', p('client_id') ?? '');
    if (!app) throw new HttpError(400, 'unknown app');
    const redirect = p('redirect_uri') ?? ''; if (!JSON.parse(app.redirect_uris).includes(redirect)) throw new HttpError(400, 'that redirect address is not registered for this app');
    if (p('response_type') !== 'code') throw new HttpError(400, 'response_type must be code');
    if (p('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(p('code_challenge') ?? '')) throw new HttpError(400, 'an S256 code_challenge is required');
    const scopes = [...new Set((p('scope') ?? '').split(/\s+/).filter(Boolean))]; if (!scopes.length || scopes.some((s) => !Object.hasOwn(SCOPES, s))) throw new HttpError(400, 'unknown scope');
    const state = p('state') ?? ''; if (state.length > 500) throw new HttpError(400, 'state is too long');
    return { app, redirect, scopes, state, challenge: p('code_challenge')! };
  }
  const back = (redirect: string, q: Record<string, string>) => { const u = new URL(redirect); for (const [k, v] of Object.entries(q)) if (v) u.searchParams.set(k, v); return u.href; };

  /** Endpoints that apps call. Returns null when the path is not one of them. */
  async function open(req: IncomingMessage, method: string, path: string, bearer: string | undefined, ip: string): Promise<Reply | null> {
    if (method === 'POST' && (path === '/oauth/token' || path === '/oauth/revoke')) {
      d.lim(`oauth:${ip}`, 60, 60_000);
      const raw = (await readBody(req, 8192)).toString('utf8'); let b: Record<string, unknown> = {};
      if ((req.headers['content-type'] ?? '').startsWith('application/json')) { try { b = JSON.parse(raw) ?? {}; } catch { throw new HttpError(400, 'invalid_request'); } } else b = Object.fromEntries(new URLSearchParams(raw));
      const app = d.one<any>('SELECT * FROM oauth_apps WHERE id = ?', String(b.client_id ?? ''));
      if (!app || !same(app.secret_hash, sha(String(b.client_secret ?? '')))) throw new HttpError(401, 'invalid_client');
      if (path === '/oauth/revoke') { d.run('DELETE FROM oauth_tokens WHERE token_hash = ? AND app_id = ?', sha(String(b.token ?? '')), app.id); return [200, {}]; }
      if (b.grant_type !== 'authorization_code') throw new HttpError(400, 'unsupported_grant_type');
      const key = sha(String(b.code ?? '')), c = codes.get(key); codes.delete(key); // one attempt per code
      const verifier = String(b.code_verifier ?? '');
      if (!c || c.expires <= now() || c.app !== app.id || c.redirect !== b.redirect_uri || !/^[\w.~-]{43,128}$/.test(verifier) || createHash('sha256').update(verifier).digest('base64url') !== c.challenge) throw new HttpError(400, 'invalid_grant');
      if (!d.one('SELECT 1 FROM users WHERE id = ? AND suspended = 0 AND deleted_at IS NULL', c.user)) throw new HttpError(400, 'invalid_grant');
      const token = 'cva_' + randomBytes(32).toString('base64url');
      d.run('DELETE FROM oauth_tokens WHERE expires_at <= ?', now());
      d.run('INSERT INTO oauth_tokens (token_hash, app_id, user_id, scopes, created_at, expires_at) VALUES (?,?,?,?,?,?)', sha(token), app.id, c.user, c.scopes, now(), now() + TOKEN_LIFE);
      return [200, { access_token: token, token_type: 'Bearer', expires_in: TOKEN_LIFE / 1000, scope: c.scopes }];
    }
    if (method === 'GET' && (path === '/oauth/me' || path === '/oauth/communities')) {
      const t = bearer ? d.one<any>('SELECT t.* FROM oauth_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND t.expires_at > ? AND u.suspended = 0 AND u.deleted_at IS NULL', sha(bearer), now()) : undefined;
      if (!t) throw new HttpError(401, 'invalid_token');
      d.lim(`oauthuse:${t.token_hash}`, 60, 60_000);
      const need = path === '/oauth/me' ? 'identify' : 'communities'; if (!t.scopes.split(' ').includes(need)) throw new HttpError(403, 'insufficient_scope');
      return [200, need === 'identify' ? d.profile(t.user_id) : { communities: d.communities(t.user_id) }];
    }
    return null;
  }

  /** Endpoints for a signed-in person: approving a login, managing their own apps, disconnecting apps. */
  async function account(req: IncomingMessage, method: string, path: string, url: URL, user: { id: string; username: string; is_bot: number }): Promise<Reply> {
    if (user.is_bot) throw new HttpError(403, 'bots cannot use app logins');
    if (path === '/oauth/authorize') {
      d.lim(`oauthz:${user.id}`, 60, 60_000);
      if (method === 'GET') { const q = parse((k) => url.searchParams.get(k)); return [200, { app: q.app.name, owner: q.app.owner, host: new URL(q.redirect).host, username: user.username, scopes: q.scopes.map((s) => ({ id: s, text: SCOPES[s] })) }]; }
      if (method === 'POST') {
        const b = await d.jbody(req), q = parse((k) => (typeof b[k] === 'string' ? b[k] : null));
        if (b.allow !== true) return [200, { redirect: back(q.redirect, { error: 'access_denied', state: q.state }) }];
        for (const [k, c] of codes) if (c.expires <= now()) codes.delete(k);
        if (codes.size >= 10_000) throw new HttpError(503, 'try again shortly');
        const code = randomBytes(32).toString('base64url'); codes.set(sha(code), { app: q.app.id, user: user.id, redirect: q.redirect, scopes: q.scopes.join(' '), challenge: q.challenge, expires: now() + CODE_LIFE });
        return [200, { redirect: back(q.redirect, { code, state: q.state }) }];
      }
    }
    if (path === '/oauth/apps' && method === 'GET') return [200, { apps: d.all('SELECT * FROM oauth_apps WHERE owner_id = ? ORDER BY created_at', user.id).map(appOut), connected: d.all('SELECT a.id, a.name, MAX(t.created_at) AS createdAt, GROUP_CONCAT(DISTINCT t.scopes) AS scopes FROM oauth_tokens t JOIN oauth_apps a ON a.id = t.app_id WHERE t.user_id = ? AND t.expires_at > ? GROUP BY a.id', user.id, now()) }];
    if (path === '/oauth/apps' && method === 'POST') {
      d.lim(`oauthapp:${user.id}`, 10, 3600_000);
      const b = await d.jbody(req), name = d.str(b.name, 2, 40, 'name').normalize('NFKC');
      if (!/^[\p{L}\p{N} ._'&()-]+$/u.test(name) || /converune|concord|official/i.test(name)) throw new HttpError(400, 'choose a different app name');
      if (d.one<any>('SELECT COUNT(*) AS n FROM oauth_apps WHERE owner_id = ?', user.id)!.n >= 10) throw new HttpError(400, 'at most 10 apps');
      if (!Array.isArray(b.redirectUris) || !b.redirectUris.length || b.redirectUris.length > 5) throw new HttpError(400, 'add 1 to 5 redirect addresses');
      const id = randomUUID(), secret = 'cvs_' + randomBytes(32).toString('base64url');
      d.run('INSERT INTO oauth_apps (id, owner_id, name, secret_hash, redirect_uris, created_at) VALUES (?,?,?,?,?,?)', id, user.id, name, sha(secret), JSON.stringify([...new Set(b.redirectUris.map(redirectUri))]), now());
      return [201, { id, name, secret }];
    }
    const mm = /^\/oauth\/apps\/([\w-]{36})(\/connection|\/secret)?$/.exec(path);
    if (mm && method === 'DELETE' && mm[2] === '/connection') {
      for (const [k, c] of codes) if (c.app === mm[1] && c.user === user.id) codes.delete(k);
      d.run('DELETE FROM oauth_tokens WHERE app_id = ? AND user_id = ?', mm[1], user.id); return [200, { ok: true }];
    }
    const app = mm && d.one<any>('SELECT * FROM oauth_apps WHERE id = ? AND owner_id = ?', mm[1], user.id); if (!app) throw new HttpError(404, 'not found');
    if (method === 'DELETE' && !mm![2]) { d.run('DELETE FROM oauth_apps WHERE id = ?', app.id); return [200, { ok: true }]; }
    if (method === 'POST' && mm![2] === '/secret') { const secret = 'cvs_' + randomBytes(32).toString('base64url'); d.run('UPDATE oauth_apps SET secret_hash = ? WHERE id = ?', sha(secret), app.id); return [200, { secret }]; }
    throw new HttpError(404, 'not found');
  }
  return { open, account };
}
