// Papers: pages a rune works on together. A project in any rune, and a guide in an encrypted one. A paper belongs to a channel, and whoever may open that
// channel may read it. In an encrypted rune the server keeps a sealed box: it knows that there is a paper, who changed it and when, never its title or a word
// of it. Its key travels between devices as an ordinary encrypted message, and somebody who arrives later asks for it here (see docs/adr/0005).
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { HttpError, now } from './lib.ts';
import { UUID as ID, type Deps, type Reply } from './deps.ts';

export const PAPER_SCHEMA = `
CREATE TABLE IF NOT EXISTS papers (
  id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, sealed INTEGER NOT NULL, kid TEXT, body TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, archived INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_by TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS papers_place ON papers(community_id, kind);
CREATE TABLE IF NOT EXISTS paper_versions (
  paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE, n INTEGER NOT NULL, kid TEXT, body TEXT NOT NULL, editor_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (paper_id, n)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS paper_holders (paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE, kid TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (paper_id, kid, user_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS paper_wants (paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, at INTEGER NOT NULL, PRIMARY KEY (paper_id, user_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS paper_quotes (paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE, message_id TEXT NOT NULL, PRIMARY KEY (paper_id, message_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS paper_signers (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, pub TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, pub)) WITHOUT ROWID;
`;
const KINDS = ['project', 'guide'], VERSIONS = 20, PER_RUNE = 100, MAX = 200_000, HISTORY = 1_500_000, SAME = 10 * 60_000, SIGNERS = 20, B64 = /^[A-Za-z0-9+/]+={0,2}$/;
type Row = any;
interface More { viewers(ch: { id: string; community_id: string }): Set<string>; notify(uid: string, event: unknown): void; big(req: IncomingMessage): Promise<any> }
/** Every piece of text in a readable paper, so that only what is new goes through auto-moderation. */
const words = (v: unknown, out = new Set<string>()): Set<string> => { if (typeof v === 'string') out.add(v); else if (v && typeof v === 'object') for (const x of Object.values(v)) words(x, out); return out; };

export function createPapers(d: Deps & More) {
  const place = (p: Row) => ({ id: p.channel_id, community_id: p.community_id }), locked = (cid: string) => !!d.one('SELECT e2ee FROM communities WHERE id = ?', cid)?.e2ee;
  const manages = (p: { kind: string; community_id: string }, uid: string) => d.can(p.community_id, uid, p.kind === 'guide' ? 'manage_guides' : 'manage_projects');
  /** Somebody who cannot open the channel does not learn that the paper exists. */
  const find = (id: string, uid: string) => { const p = d.one('SELECT * FROM papers WHERE id = ?', id); if (!p || !d.member(p.community_id, uid) || !d.canSee(place(p), uid)) throw new HttpError(404, 'not found'); return p; };
  /** A project is for everybody who may write in its channel; a guide for whoever started it and those who manage guides. */
  const mayEdit = (p: Row, uid: string) => d.canSend(place(p), uid) && (!p.archived || manages(p, uid)) && (p.kind === 'project' || p.created_by === uid || manages(p, uid));
  const mayPut = (p: Row, uid: string) => manages(p, uid) || p.created_by === uid;
  const nameOf = (id: string) => d.one('SELECT username FROM users WHERE id = ? AND deleted_at IS NULL', id)?.username ?? null;
  /** Somebody who had this key can no longer open the channel: the next change needs a new one. */
  const stale = (p: Row) => { if (!p.sealed) return false; const may = d.viewers(place(p)); return d.all('SELECT user_id FROM paper_holders WHERE paper_id = ? AND kid = ?', p.id, p.kid).some((x) => !may.has(x.user_id)); };
  const brief = (p: Row, uid: string) => ({ id: p.id, communityId: p.community_id, channelId: p.channel_id, kind: p.kind, sealed: !!p.sealed, version: p.version, archived: !!p.archived, updatedAt: p.updated_at, updatedBy: { id: p.updated_by, username: nameOf(p.updated_by) }, createdBy: { id: p.created_by, username: nameOf(p.created_by) }, canEdit: mayEdit(p, uid), canManage: mayPut(p, uid) });
  const full = (p: Row, uid: string) => ({ ...brief(p, uid), body: p.body, kid: p.kid, newKey: stale(p), gone: d.all('SELECT q.message_id FROM paper_quotes q LEFT JOIN messages m ON m.id = q.message_id WHERE q.paper_id = ? AND (m.id IS NULL OR m.deleted = 1)', p.id).map((x) => x.message_id) });
  const tell = (p: Row, more: object = {}) => { for (const uid of d.viewers(place(p))) d.notify(uid, { type: 'papers', communityId: p.community_id, paperId: p.id, kind: p.kind, ...more }); };
  /** What may be stored. A rune that is encrypted never gets a readable paper, and a readable one says so. */
  function content(p: { community_id: string; channel_id: string; body?: string }, uid: string, b: any) {
    const sealed = locked(p.community_id); if (typeof b.body !== 'string' || !b.body || b.body.length > MAX) throw new HttpError(400, 'this is empty or too long');
    if (sealed !== (b.sealed === true)) throw new HttpError(409, sealed ? 'This rune is encrypted: nothing readable is stored here' : 'This rune is not encrypted', { encrypted: sealed });
    if (sealed) { if (!B64.test(b.body) || !/^[0-9a-f-]{36}$/.test(String(b.kid))) throw new HttpError(400, 'invalid sealed paper'); return { body: b.body, kid: String(b.kid) }; }
    let v; try { v = JSON.parse(b.body); } catch { throw new HttpError(400, 'invalid paper'); } if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'invalid paper');
    let before = new Set<string>(); try { if (p.body) before = words(JSON.parse(p.body)); } catch { /* an old one that cannot be read */ } const fresh = [...words(v)].filter((x) => !before.has(x)); if (fresh.length) d.check({ id: p.channel_id, community_id: p.community_id }, uid, fresh.join('\n'));
    return { body: JSON.stringify(v), kid: null };
  }
  function quotes(p: Row, list: unknown) { // only from the channel the paper is in: a copy must not reach people who cannot open the original
    if (list === undefined) return; if (!Array.isArray(list) || list.length > 40) throw new HttpError(400, 'too many quoted messages'); const ids = [...new Set(list.map(String))];
    const had = new Set(d.all('SELECT message_id FROM paper_quotes WHERE paper_id = ?', p.id).map((x) => x.message_id)); if (ids.some((id) => !had.has(id) && !d.one('SELECT 1 FROM messages WHERE id = ? AND channel_id = ? AND deleted = 0', id, p.channel_id))) throw new HttpError(400, 'only messages from the same channel can be quoted here');
    return () => { d.run('DELETE FROM paper_quotes WHERE paper_id = ?', p.id); for (const id of ids) d.run('INSERT INTO paper_quotes (paper_id, message_id) VALUES (?,?)', p.id, id); };
  }
  function keep(p: Row, n: number, body: string, kid: string | null, uid: string, t: number) {
    const last = d.one('SELECT n, editor_id, created_at FROM paper_versions WHERE paper_id = ? ORDER BY n DESC LIMIT 1', p.id); if (last && last.n > 1 && last.editor_id === uid && t - last.created_at < SAME) d.run('DELETE FROM paper_versions WHERE paper_id = ? AND n = ?', p.id, last.n); // ticking off five tasks is one change to look back at
    d.run('INSERT INTO paper_versions (paper_id, n, kid, body, editor_id, created_at) VALUES (?,?,?,?,?,?)', p.id, n, kid, body, uid, t); let size = 0, i = 0;
    for (const v of d.all('SELECT n, length(body) AS size FROM paper_versions WHERE paper_id = ? ORDER BY n DESC', p.id)) if ((size += v.size) > HISTORY && i || ++i > VERSIONS) d.run('DELETE FROM paper_versions WHERE paper_id = ? AND n = ?', p.id, v.n);
  }
  const hold = (p: Row, kid: string) => { for (const uid of d.viewers(place(p))) d.run('INSERT OR IGNORE INTO paper_holders (paper_id, kid, user_id) VALUES (?,?,?)', p.id, kid, uid); };

  /** Tells people about tasks that became theirs. Only in readable projects: in a sealed one the server does not know whose task is whose. */
  function tellNew(p: Row, before: string | null, uid: string) {
    if (p.sealed || p.kind !== 'project') return; const of = (s: string | null) => { const l = new Map<string, string>(); try { for (const t of JSON.parse(s ?? '{}').tasks ?? []) for (const w of Array.isArray(t?.who) ? t.who : []) l.set(t.id + ' ' + w, String(t.title ?? '').slice(0, 100)); } catch { /* not in the usual form */ } return l; };
    const had = of(before), told = new Set([uid]); for (const [key, title] of of(p.body)) { const who = key.slice(key.indexOf(' ') + 1); if (had.has(key) || told.has(who) || told.size > 20 || !d.member(p.community_id, who) || !d.canSee(place(p), who)) continue; told.add(who); d.tell(who, { type: 'paper.task', paperId: p.id, communityId: p.community_id, title }, { channel: p.channel_id, rune: p.community_id }); }
  }
  const claims = new Map<string, number>(); // who is handing over which key right now
  return {
    /** An account is being deleted. That they held a key stays until it is changed: that is what makes the next change use a new one. Their public signing keys stay only while something they wrote is there to be checked. */
    drop(uid: string) { d.run('DELETE FROM paper_wants WHERE user_id = ?', uid); d.run('DELETE FROM paper_signers WHERE user_id = ?1 AND NOT EXISTS (SELECT 1 FROM papers WHERE updated_by = ?1 AND sealed = 1) AND NOT EXISTS (SELECT 1 FROM paper_versions WHERE editor_id = ?1 AND kid IS NOT NULL)', uid); },
    async handle(req: IncomingMessage, method: string, path: string, url: URL, user: { id: string }): Promise<Reply> {
      let r: RegExpMatchArray | null; const m = (re: string) => (r = path.match(new RegExp('^' + re + '$')));
      if (method === 'GET' && m(`/communities/${ID}/papers`)) {
        const cid = r![1]!, kind = url.searchParams.get('kind'); if (!d.member(cid, user.id)) throw new HttpError(404, 'not found'); if (!KINDS.includes(kind!)) throw new HttpError(400, 'unknown kind'); d.lim(`papers:${user.id}`, 240, 60_000);
        const seen = new Map<string, boolean>(), see = (p: Row) => seen.get(p.channel_id) ?? (seen.set(p.channel_id, d.canSee(place(p), user.id)), seen.get(p.channel_id)!);
        return [200, { encrypted: locked(cid), canMake: manages({ kind: kind!, community_id: cid }, user.id), papers: d.all('SELECT * FROM papers WHERE community_id = ? AND kind = ? ORDER BY archived, updated_at DESC', cid, kind).filter(see).map((p) => brief(p, user.id)) }];
      }
      if (method === 'POST' && m(`/channels/${ID}/papers`)) {
        const ch = d.channelFor(r![1]!, user.id), cid = ch.community_id, b = await d.big(req), kind = String(b.kind); if (d.one('SELECT kind FROM communities WHERE id = ?', cid)?.kind !== 'community') throw new HttpError(400, 'this belongs in a rune'); if (!KINDS.includes(kind)) throw new HttpError(400, 'unknown kind');
        if (!['text', 'announce'].includes(ch.kind)) throw new HttpError(400, 'choose a text channel'); if (kind === 'guide' && !locked(cid)) throw new HttpError(400, 'write a guide the usual way here'); d.requirePerm(cid, user.id, kind === 'guide' ? 'manage_guides' : 'manage_projects'); d.mayPost(cid, user.id); if (!d.canSend(ch, user.id)) throw new HttpError(403, 'you cannot write in this channel');
        d.lim(`paper:${user.id}`, 20, 3600_000); if (d.one('SELECT COUNT(*) AS n FROM papers WHERE community_id = ? AND kind = ?', cid, kind).n >= PER_RUNE) throw new HttpError(400, 'this rune has as many of these as it can hold');
        // the maker chooses the id, because it is part of what is signed inside
        const id = b.id === undefined ? randomUUID() : String(b.id), t = now(), p = { id, community_id: cid, channel_id: ch.id }; if (!/^[0-9a-f-]{36}$/.test(id) || d.one('SELECT 1 FROM papers WHERE id = ?', id)) throw new HttpError(400, 'invalid id'); const x = content(p, user.id, b), refs = quotes(p, b.quotes);
        d.tx(() => { d.run('INSERT INTO papers (id, community_id, channel_id, kind, sealed, kid, body, created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, cid, ch.id, kind, x.kid ? 1 : 0, x.kid, x.body, user.id, t, user.id, t); keep(p, 1, x.body, x.kid, user.id, t); if (x.kid) hold(p, x.kid); refs?.(); });
        d.audit(cid, user.id, kind + '.create', id); const made = find(id, user.id); tell(made); tellNew(made, null, user.id); return [201, full(made, user.id)];
      }
      if (method === 'GET' && m(`/communities/${ID}/papers/wants`)) { // who is waiting for a key, for a device that just came online
        const cid = r![1]!; if (!d.member(cid, user.id)) throw new HttpError(404, 'not found');
        return [200, { wants: d.all('SELECT w.user_id, p.* FROM paper_wants w JOIN papers p ON p.id = w.paper_id WHERE p.community_id = ? AND w.user_id != ? ORDER BY w.at LIMIT 200', cid, user.id).filter((p) => d.canSend(place(p), user.id) && d.canSee(place(p), user.id) && d.member(cid, p.user_id) && d.canSee(place(p), p.user_id)).map((p) => ({ paperId: p.id, channelId: p.channel_id, kid: p.kid, userId: p.user_id })) }];
      }
      if ((method === 'POST' || method === 'DELETE') && m(`/papers/${ID}/want`)) {
        const p = find(r![1]!, user.id); if (!p.sealed) throw new HttpError(400, 'nothing to ask for');
        if (method === 'DELETE') { d.run('DELETE FROM paper_wants WHERE paper_id = ? AND user_id = ?', p.id, user.id); d.run('INSERT OR IGNORE INTO paper_holders (paper_id, kid, user_id) VALUES (?,?,?)', p.id, p.kid, user.id); return [200, { ok: true }]; }
        d.lim(`want:${user.id}`, 200, 3600_000); d.run('INSERT OR REPLACE INTO paper_wants (paper_id, user_id, at) VALUES (?,?,?)', p.id, user.id, now()); d.run('INSERT OR IGNORE INTO paper_holders (paper_id, kid, user_id) VALUES (?,?,?)', p.id, p.kid, user.id); // from here on somebody may have sent it
        for (const uid of d.viewers(place(p))) d.notify(uid, { type: 'paper.want', communityId: p.community_id, paperId: p.id, channelId: p.channel_id, kid: p.kid, userId: user.id }); return [200, { ok: true }];
      }
      if (method === 'POST' && m(`/papers/${ID}/give`)) { // one device answers somebody who asks, not all of them
        const p = find(r![1]!, user.id), who = String((await d.jbody(req)).userId), key = p.id + who, t = now(); if (!d.canSend(place(p), user.id) || !d.one('SELECT 1 FROM paper_wants WHERE paper_id = ? AND user_id = ?', p.id, who) || (claims.get(key) ?? 0) > t) return [200, { go: false }];
        if (claims.size > 5000) claims.clear(); claims.set(key, t + 15_000); return [200, { go: true }];
      }
      if (method === 'PUT' && path === '/me/signer') { // the public half of the key a device signs papers with
        const pub = String((await d.jbody(req)).pub); if (!/^[A-Za-z0-9+/]{43}=$/.test(pub)) throw new HttpError(400, 'invalid key'); d.run('INSERT OR IGNORE INTO paper_signers (user_id, pub, created_at) VALUES (?,?,?)', user.id, pub, now());
        d.run('DELETE FROM paper_signers WHERE user_id = ? AND pub NOT IN (SELECT pub FROM paper_signers WHERE user_id = ? ORDER BY created_at DESC LIMIT ?)', user.id, user.id, SIGNERS); return [200, { ok: true }];
      }
      if (method === 'GET' && m(`/communities/${ID}/signers/${ID}`)) { if (!d.member(r![1]!, user.id)) throw new HttpError(404, 'not found'); return [200, { keys: d.one('SELECT 1 FROM papers WHERE community_id = ? AND (created_by = ? OR updated_by = ?) UNION SELECT 1 FROM members WHERE community_id = ? AND user_id = ?', r![1], r![2], r![2], r![1], r![2]) ? d.all('SELECT pub FROM paper_signers WHERE user_id = ?', r![2]).map((x) => x.pub) : [] }]; }
      if (method === 'GET' && m(`/papers/${ID}`)) return [200, full(find(r![1]!, user.id), user.id)];
      if (method === 'PUT' && m(`/papers/${ID}`)) {
        const b = await d.big(req), p = find(r![1]!, user.id); if (!mayEdit(p, user.id)) throw new HttpError(403, 'you cannot change this'); d.mayPost(p.community_id, user.id); d.lim(`paperedit:${user.id}`, 120, 60_000);
        if (b.version !== p.version) throw new HttpError(409, `${nameOf(p.updated_by) ?? 'Somebody'} changed this at the same moment`, { version: p.version }); const x = content(p, user.id, b), refs = quotes(p, b.quotes);
        if (x.kid && x.kid === p.kid && stale(p)) throw new HttpError(409, 'somebody left, so this needs a new key', { newKey: true });
        const t = now(); d.tx(() => { d.run('UPDATE papers SET body = ?, kid = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?', x.body, x.kid, user.id, t, p.id); keep(p, p.version + 1, x.body, x.kid, user.id, t); if (x.kid && x.kid !== p.kid) { d.run('DELETE FROM paper_holders WHERE paper_id = ?', p.id); hold(p, x.kid); d.run('DELETE FROM paper_wants WHERE paper_id = ?', p.id); } refs?.(); });
        const next = find(p.id, user.id); tell(next, { version: next.version, by: user.id }); tellNew(next, p.body, user.id); return [200, full(next, user.id)];
      }
      if (method === 'PATCH' && m(`/papers/${ID}`)) {
        const p = find(r![1]!, user.id), away = (await d.jbody(req)).archived === true; if (!mayPut(p, user.id)) throw new HttpError(403, 'you cannot put this away'); d.run('UPDATE papers SET archived = ? WHERE id = ?', away ? 1 : 0, p.id);
        d.audit(p.community_id, user.id, p.kind + (away ? '.archive' : '.reopen'), p.id); const next = find(p.id, user.id); tell(next); return [200, full(next, user.id)];
      }
      if (method === 'DELETE' && m(`/papers/${ID}`)) { const p = find(r![1]!, user.id); if (!mayPut(p, user.id)) throw new HttpError(403, 'you cannot delete this'); d.run('DELETE FROM papers WHERE id = ?', p.id); d.audit(p.community_id, user.id, p.kind + '.delete', p.id); tell(p, { gone: true }); return [200, { ok: true }]; }
      if (method === 'GET' && m(`/papers/${ID}/versions`)) { const p = find(r![1]!, user.id); if (!mayPut(p, user.id)) throw new HttpError(403, 'you cannot look back here'); return [200, { versions: d.all('SELECT n, editor_id, created_at FROM paper_versions WHERE paper_id = ? ORDER BY n DESC', p.id).map((v) => ({ n: v.n, by: nameOf(v.editor_id), at: v.created_at })) }]; }
      if (method === 'GET' && m(`/papers/${ID}/versions/(\\d{1,9})`)) { const p = find(r![1]!, user.id), v = d.one('SELECT * FROM paper_versions WHERE paper_id = ? AND n = ?', p.id, Number(r![2])); if (!mayPut(p, user.id)) throw new HttpError(403, 'you cannot look back here'); if (!v) throw new HttpError(404, 'not found'); return [200, { ...full(p, user.id), body: v.body, kid: v.kid, version: v.n, updatedBy: { id: v.editor_id, username: nameOf(v.editor_id) }, updatedAt: v.created_at }]; }
      return null;
    },
  };
}
