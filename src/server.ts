import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse, Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scrypt, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { extname, join, normalize } from 'node:path';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL);
INSERT OR IGNORE INTO meta (k, v) VALUES ('rev', 0);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pw_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, user_agent TEXT);
CREATE TABLE IF NOT EXISTS communities (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members (
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','member')), joined_at INTEGER NOT NULL,
  PRIMARY KEY (community_id, user_id));
CREATE TABLE IF NOT EXISTS bans (
  community_id TEXT NOT NULL, user_id TEXT NOT NULL, banned_by TEXT NOT NULL,
  reason TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (community_id, user_id));
CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invites (
  code_hash TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL, expires_at INTEGER, max_uses INTEGER, uses INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id), content TEXT NOT NULL, nonce TEXT,
  created_at INTEGER NOT NULL, edited_at INTEGER, deleted INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS messages_nonce ON messages(author_id, nonce) WHERE nonce IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_channel_seq ON messages(channel_id, seq);
CREATE INDEX IF NOT EXISTS messages_channel_rev ON messages(channel_id, rev);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, community_id TEXT, actor_id TEXT, action TEXT NOT NULL,
  target TEXT, detail TEXT, created_at INTEGER NOT NULL);
`;

const RANK: Record<string, number> = { member: 1, admin: 2, owner: 3 };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const now = () => Date.now();

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return new Promise((res, rej) => scrypt(pw, salt, 64, (e, k) =>
    e ? rej(e) : res(`scrypt$${salt.toString('base64')}$${k.toString('base64')}`)));
}
function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [, s, h] = stored.split('$');
  const expected = Buffer.from(h, 'base64');
  return new Promise((res, rej) => scrypt(pw, Buffer.from(s, 'base64'), 64, (e, k) =>
    e ? rej(e) : res(timingSafeEqual(k, expected))));
}

class Limiter {
  hits = new Map<string, number[]>();
  check(key: string, max: number, windowMs: number) {
    const t = now();
    const arr = (this.hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (arr.length >= max) { this.hits.set(key, arr); throw new HttpError(429, 'rate limited'); }
    arr.push(t); this.hits.set(key, arr);
  }
}

export interface AppOptions { dbPath?: string; port?: number; publicDir?: string; rateLimit?: boolean }
export interface App { server: Server; port: number; close(): Promise<void> }

export async function createApp(opts: AppOptions = {}): Promise<App> {
  const db = new DatabaseSync(opts.dbPath ?? ':memory:');
  db.exec(SCHEMA);
  const limiter = new Limiter();
  const limited = opts.rateLimit !== false;
  const publicDir = opts.publicDir ?? join(import.meta.dirname, '..', 'public');

  const one = <T = any>(sql: string, ...p: any[]) => db.prepare(sql).get(...p) as T | undefined;
  const all = <T = any>(sql: string, ...p: any[]) => db.prepare(sql).all(...p) as T[];
  const run = (sql: string, ...p: any[]) => db.prepare(sql).run(...p);
  const nextRev = () => one<{ v: number }>('UPDATE meta SET v = v + 1 WHERE k = \'rev\' RETURNING v')!.v;
  const audit = (cid: string | null, actor: string, action: string, target?: string, detail?: string) =>
    run('INSERT INTO audit_log (community_id, actor_id, action, target, detail, created_at) VALUES (?,?,?,?,?,?)',
      cid, actor, action, target ?? null, detail ?? null, now());

  const role = (cid: string, uid: string) =>
    one<{ role: string }>('SELECT role FROM members WHERE community_id = ? AND user_id = ?', cid, uid)?.role;
  function requireRole(cid: string, uid: string, min: 'member' | 'admin' | 'owner') {
    const r = role(cid, uid);
    if (!r) throw new HttpError(404, 'not found'); // do not reveal existence to non-members
    if (RANK[r] < RANK[min]) throw new HttpError(403, 'insufficient permissions');
    return r;
  }
  function channelFor(chId: string, uid: string) {
    const ch = one<{ id: string; community_id: string }>('SELECT id, community_id FROM channels WHERE id = ?', chId);
    if (!ch || !role(ch.community_id, uid)) throw new HttpError(404, 'not found');
    return ch;
  }

  // ---- realtime ----
  const sockets = new Set<{ ws: WebSocket; userId: string | null; alive: boolean }>();
  const send = (ws: WebSocket, o: unknown) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
  const publicMsg = (m: any) => ({
    id: m.id, seq: m.seq, rev: m.rev, channelId: m.channel_id, authorId: m.author_id,
    author: one<{ username: string }>('SELECT username FROM users WHERE id = ?', m.author_id)?.username,
    content: m.deleted ? '' : m.content, createdAt: m.created_at, editedAt: m.edited_at, deleted: !!m.deleted,
  });
  function broadcast(communityId: string, event: unknown) {
    for (const c of sockets) if (c.userId && role(communityId, c.userId)) send(c.ws, event); // membership rechecked per delivery
  }
  function notifyUser(uid: string, event: unknown) {
    for (const c of sockets) if (c.userId === uid) send(c.ws, event);
  }
  const userFromToken = (token: string | undefined) => token
    ? one<{ id: string; username: string }>(
      'SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?', sha(token))
    : undefined;

  // ---- http helpers ----
  async function body(req: IncomingMessage): Promise<any> {
    const chunks: Buffer[] = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 64 * 1024) throw new HttpError(413, 'body too large'); chunks.push(c); }
    if (!size) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'invalid json'); }
  }
  const str = (v: unknown, min: number, max: number, what: string) => {
    if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw new HttpError(400, `invalid ${what}`);
    return v.trim();
  };
  const json = (res: ServerResponse, status: number, data: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  const newSession = (uid: string, ua?: string) => {
    const token = randomBytes(32).toString('base64url');
    run('INSERT INTO sessions (token_hash, user_id, created_at, user_agent) VALUES (?,?,?,?)', sha(token), uid, now(), ua?.slice(0, 200) ?? null);
    return token;
  };

  async function api(req: IncomingMessage, url: URL, ip: string) {
    const method = req.method!; const path = url.pathname;
    const m = (re: RegExp) => path.match(re);
    const auth = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : undefined;

    if (method === 'POST' && path === '/api/register') {
      if (limited) limiter.check(`auth:${ip}`, 20, 60_000);
      const b = await body(req);
      const username = str(b.username, 3, 32, 'username');
      if (!/^[A-Za-z0-9_]+$/.test(username)) throw new HttpError(400, 'invalid username');
      const pw = str(b.password, 10, 200, 'password (min 10 chars)');
      if (one('SELECT 1 FROM users WHERE username = ?', username)) throw new HttpError(409, 'username taken');
      const id = randomUUID();
      run('INSERT INTO users (id, username, pw_hash, created_at) VALUES (?,?,?,?)', id, username, await hashPassword(pw), now());
      return [201, { token: newSession(id, req.headers['user-agent']), user: { id, username } }];
    }
    if (method === 'POST' && path === '/api/login') {
      if (limited) limiter.check(`auth:${ip}`, 20, 60_000);
      const b = await body(req);
      const u = one<any>('SELECT * FROM users WHERE username = ?', String(b.username ?? ''));
      // verify against a dummy hash when user is unknown to keep timing similar
      const ok = await verifyPassword(String(b.password ?? ''), u?.pw_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64'));
      if (!u || !ok) throw new HttpError(401, 'invalid credentials');
      return [200, { token: newSession(u.id, req.headers['user-agent']), user: { id: u.id, username: u.username } }];
    }

    const user = userFromToken(auth);
    if (!user) throw new HttpError(401, 'authentication required');

    if (method === 'POST' && path === '/api/logout') { run('DELETE FROM sessions WHERE token_hash = ?', sha(auth!)); return [200, { ok: true }]; }
    if (method === 'GET' && path === '/api/me') return [200, { user }];
    if (method === 'GET' && path === '/api/sessions')
      return [200, { sessions: all('SELECT created_at, user_agent FROM sessions WHERE user_id = ? ORDER BY created_at DESC', user.id) }];

    if (method === 'GET' && path === '/api/communities') {
      const cs = all('SELECT c.id, c.name, m.role FROM communities c JOIN members m ON m.community_id = c.id WHERE m.user_id = ? ORDER BY c.created_at', user.id);
      return [200, { communities: cs.map((c: any) => ({ ...c, channels: all('SELECT id, name FROM channels WHERE community_id = ? ORDER BY created_at', c.id) })) }];
    }
    if (method === 'POST' && path === '/api/communities') {
      if (limited) limiter.check(`mk:${user.id}`, 10, 3600_000);
      const name = str((await body(req)).name, 1, 64, 'name');
      const cid = randomUUID(), chid = randomUUID(), t = now();
      db.exec('BEGIN');
      try {
        run('INSERT INTO communities (id, name, owner_id, created_at) VALUES (?,?,?,?)', cid, name, user.id, t);
        run('INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?,?,?,?)', cid, user.id, 'owner', t);
        run('INSERT INTO channels (id, community_id, name, created_at) VALUES (?,?,?,?)', chid, cid, 'general', t);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      return [201, { id: cid, name, role: 'owner', channels: [{ id: chid, name: 'general' }] }];
    }

    let r;
    if (method === 'POST' && (r = m(/^\/api\/communities\/([\w-]+)\/channels$/))) {
      requireRole(r[1], user.id, 'admin');
      const name = str((await body(req)).name, 1, 64, 'name').toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
      const id = randomUUID();
      run('INSERT INTO channels (id, community_id, name, created_at) VALUES (?,?,?,?)', id, r[1], name, now());
      audit(r[1], user.id, 'channel.create', id, name);
      broadcast(r[1], { type: 'channel.create', communityId: r[1], channel: { id, name } });
      return [201, { id, name }];
    }
    if (method === 'POST' && (r = m(/^\/api\/communities\/([\w-]+)\/invites$/))) {
      requireRole(r[1], user.id, 'admin');
      const b = await body(req);
      const code = randomBytes(12).toString('base64url');
      const hours = Math.min(Number(b.expiresInHours ?? 168), 24 * 30);
      const maxUses = b.maxUses == null ? null : Math.min(Math.max(1, Number(b.maxUses) | 0), 1000);
      run('INSERT INTO invites (code_hash, community_id, created_by, expires_at, max_uses) VALUES (?,?,?,?,?)',
        sha(code), r[1], user.id, now() + hours * 3600_000, maxUses);
      audit(r[1], user.id, 'invite.create');
      return [201, { code }]; // shown once; only the hash is stored
    }
    if (method === 'POST' && (r = m(/^\/api\/invites\/([\w-]+)\/join$/))) {
      if (limited) limiter.check(`join:${user.id}`, 20, 60_000);
      const inv = one<any>('SELECT * FROM invites WHERE code_hash = ?', sha(r[1]));
      if (!inv || (inv.expires_at && inv.expires_at < now()) || (inv.max_uses && inv.uses >= inv.max_uses)) throw new HttpError(404, 'invalid invite');
      if (one('SELECT 1 FROM bans WHERE community_id = ? AND user_id = ?', inv.community_id, user.id)) throw new HttpError(403, 'banned');
      if (!role(inv.community_id, user.id)) {
        run('INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?,?,?,?)', inv.community_id, user.id, 'member', now());
        run('UPDATE invites SET uses = uses + 1 WHERE code_hash = ?', inv.code_hash);
        broadcast(inv.community_id, { type: 'member.join', communityId: inv.community_id, user: { id: user.id, username: user.username } });
      }
      const c = one<any>('SELECT id, name FROM communities WHERE id = ?', inv.community_id);
      return [200, { ...c, channels: all('SELECT id, name FROM channels WHERE community_id = ?', c.id) }];
    }
    if (method === 'GET' && (r = m(/^\/api\/communities\/([\w-]+)\/members$/))) {
      requireRole(r[1], user.id, 'member');
      return [200, { members: all('SELECT u.id, u.username, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? ORDER BY u.username', r[1]) }];
    }
    if ((method === 'DELETE' || method === 'POST') && (r = m(/^\/api\/communities\/([\w-]+)\/members\/([\w-]+)(\/ban)?$/))) {
      const [, cid, target, ban] = r;
      if ((method === 'POST') !== !!ban) throw new HttpError(405, 'method not allowed');
      const mine = requireRole(cid, user.id, 'admin');
      const theirs = role(cid, target);
      if (!theirs) throw new HttpError(404, 'not a member');
      if (RANK[theirs] >= RANK[mine]) throw new HttpError(403, 'cannot act on equal or higher role');
      if (ban) {
        const b = await body(req);
        run('INSERT OR REPLACE INTO bans (community_id, user_id, banned_by, reason, created_at) VALUES (?,?,?,?,?)', cid, target, user.id, typeof b.reason === 'string' ? b.reason.slice(0, 500) : null, now());
      }
      run('DELETE FROM members WHERE community_id = ? AND user_id = ?', cid, target);
      audit(cid, user.id, ban ? 'member.ban' : 'member.kick', target);
      notifyUser(target, { type: 'community.removed', communityId: cid });
      broadcast(cid, { type: 'member.leave', communityId: cid, userId: target });
      return [200, { ok: true }];
    }
    if (method === 'POST' && (r = m(/^\/api\/communities\/([\w-]+)\/members\/([\w-]+)\/role$/))) {
      requireRole(r[1], user.id, 'owner');
      const nr = (await body(req)).role;
      if (nr !== 'admin' && nr !== 'member') throw new HttpError(400, 'invalid role');
      const cur = role(r[1], r[2]);
      if (!cur || cur === 'owner') throw new HttpError(400, 'invalid target');
      run('UPDATE members SET role = ? WHERE community_id = ? AND user_id = ?', nr, r[1], r[2]);
      audit(r[1], user.id, 'member.role', r[2], nr);
      return [200, { ok: true }];
    }
    if (method === 'GET' && (r = m(/^\/api\/communities\/([\w-]+)\/audit$/))) {
      requireRole(r[1], user.id, 'admin');
      return [200, { entries: all('SELECT actor_id, action, target, detail, created_at FROM audit_log WHERE community_id = ? ORDER BY id DESC LIMIT 100', r[1]) }];
    }

    if (method === 'GET' && (r = m(/^\/api\/channels\/([\w-]+)\/messages$/))) {
      channelFor(r[1], user.id);
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) | 0, 1), 200);
      const since = url.searchParams.get('since'), before = url.searchParams.get('before');
      let rows: any[];
      if (since !== null) rows = all('SELECT * FROM messages WHERE channel_id = ? AND rev > ? ORDER BY rev LIMIT 500', r[1], Number(since) | 0);
      else if (before !== null) rows = all('SELECT * FROM (SELECT * FROM messages WHERE channel_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?) ORDER BY seq', r[1], Number(before) | 0, limit);
      else rows = all('SELECT * FROM (SELECT * FROM messages WHERE channel_id = ? ORDER BY seq DESC LIMIT ?) ORDER BY seq', r[1], limit);
      return [200, { messages: rows.map(publicMsg) }];
    }
    if (method === 'POST' && (r = m(/^\/api\/channels\/([\w-]+)\/messages$/))) {
      const ch = channelFor(r[1], user.id);
      if (limited) limiter.check(`msg:${user.id}`, 30, 10_000);
      const b = await body(req);
      const content = str(b.content, 1, 4000, 'content');
      const nonce = typeof b.nonce === 'string' ? b.nonce.slice(0, 64) : null;
      if (nonce) { // idempotent retry: same nonce returns the original message, no duplicate
        const dup = one<any>('SELECT * FROM messages WHERE author_id = ? AND nonce = ?', user.id, nonce);
        if (dup) return [200, publicMsg(dup)];
      }
      const id = randomUUID();
      run('INSERT INTO messages (id, channel_id, author_id, content, nonce, created_at, rev) VALUES (?,?,?,?,?,?,?)', id, r[1], user.id, content, nonce, now(), nextRev());
      const msg = publicMsg(one('SELECT * FROM messages WHERE id = ?', id));
      broadcast(ch.community_id, { type: 'message.create', message: msg });
      return [201, msg];
    }
    if ((method === 'PATCH' || method === 'DELETE') && (r = m(/^\/api\/messages\/([\w-]+)$/))) {
      const msg = one<any>('SELECT * FROM messages WHERE id = ?', r[1]);
      if (!msg) throw new HttpError(404, 'not found');
      const ch = channelFor(msg.channel_id, user.id);
      if (msg.deleted) throw new HttpError(404, 'not found');
      if (method === 'PATCH') {
        if (msg.author_id !== user.id) throw new HttpError(403, 'only the author can edit');
        const content = str((await body(req)).content, 1, 4000, 'content');
        run('UPDATE messages SET content = ?, edited_at = ?, rev = ? WHERE id = ?', content, now(), nextRev(), msg.id);
      } else {
        if (msg.author_id !== user.id) requireRole(ch.community_id, user.id, 'admin');
        run('UPDATE messages SET deleted = 1, content = \'\', rev = ? WHERE id = ?', nextRev(), msg.id);
        if (msg.author_id !== user.id) audit(ch.community_id, user.id, 'message.delete', msg.id);
      }
      const out = publicMsg(one('SELECT * FROM messages WHERE id = ?', msg.id));
      broadcast(ch.community_id, { type: method === 'PATCH' ? 'message.update' : 'message.delete', message: out });
      return [200, out];
    }
    throw new HttpError(404, 'not found');
  }

  const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
  const SEC = {
    'content-security-policy': "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const ip = req.socket.remoteAddress ?? 'unknown';
    try {
      if (url.pathname.startsWith('/api/')) {
        const [status, data] = await api(req, url, ip) as [number, unknown];
        return json(res, status, data);
      }
      const rel = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
      const file = join(publicDir, rel);
      if (!file.startsWith(publicDir)) throw new HttpError(404, 'not found');
      const data = await readFile(file).catch(() => null);
      if (!data) throw new HttpError(404, 'not found');
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', ...SEC });
      res.end(data);
    } catch (e) {
      if (e instanceof HttpError) return json(res, e.status, { error: e.message });
      console.error(e);
      json(res, 500, { error: 'internal error' });
    }
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  wss.on('connection', (ws) => {
    const c = { ws, userId: null as string | null, alive: true };
    sockets.add(c);
    const timer = setTimeout(() => { if (!c.userId) ws.close(4401, 'auth timeout'); }, 5000);
    ws.on('pong', () => { c.alive = true; });
    ws.on('message', (raw) => {
      try {
        const m = JSON.parse(raw.toString());
        if (m.type === 'auth' && !c.userId) {
          const u = userFromToken(m.token);
          if (!u) return ws.close(4401, 'unauthorized');
          c.userId = u.id; send(ws, { type: 'ready', user: u });
        }
      } catch { ws.close(4400, 'bad frame'); }
    });
    ws.on('close', () => { clearTimeout(timer); sockets.delete(c); });
  });
  const hb = setInterval(() => { for (const c of sockets) { if (!c.alive) c.ws.terminate(); else { c.alive = false; c.ws.ping(); } } }, 30_000);

  await new Promise<void>((r) => server.listen(opts.port ?? 0, r));
  const port = (server.address() as { port: number }).port;
  return {
    server, port,
    close: () => new Promise<void>((r) => {
      clearInterval(hb);
      for (const c of sockets) c.ws.terminate();
      wss.close(() => server.close(() => { db.close(); r(); }));
    }),
  };
}
