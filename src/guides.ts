// Guides: what a rune wants to keep, written up from its conversations. A guide belongs to a channel, and whoever may see that channel may read it.
// Quoted messages are never copied: they are looked up for each reader. So deleting a message removes it from every guide, and a guide shows
// nothing from a channel its reader cannot open, unless somebody who may publish decided to show it (see "shared" below).
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { HttpError, now } from './lib.ts';
import { UUID, type Deps, type Reply } from './deps.ts';

export const GUIDE_SCHEMA = `
CREATE TABLE IF NOT EXISTS guides (
  id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  title TEXT NOT NULL, body TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]', published INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_by TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS guides_place ON guides(community_id, channel_id);
CREATE TABLE IF NOT EXISTS guide_versions (
  guide_id TEXT NOT NULL REFERENCES guides(id) ON DELETE CASCADE, n INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, note TEXT,
  editor_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (guide_id, n)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS guide_keepers (guide_id TEXT NOT NULL REFERENCES guides(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (guide_id, user_id)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS guide_quotes (
  guide_id TEXT NOT NULL REFERENCES guides(id) ON DELETE CASCADE, message_id TEXT NOT NULL, channel_id TEXT NOT NULL, position INTEGER NOT NULL,
  shared INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guide_id, message_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS guide_quotes_message ON guide_quotes(message_id);
`;
const VERSIONS = 50, QUOTES = 40, PER_RUNE = 500;
type Row = any;

export function createGuides(d: Deps) {
  const ID = UUID, nameOf = (id: string) => (d.one('SELECT username FROM users WHERE id = ? AND deleted_at IS NULL', id)?.username ?? 'somebody who left') as string;
  const place = (g: Row) => ({ id: g.channel_id, community_id: g.community_id });
  const manages = (cid: string, uid: string) => d.can(cid, uid, 'manage_guides');
  const keeps = (g: Row, uid: string) => !!d.one('SELECT 1 FROM guide_keepers WHERE guide_id = ? AND user_id = ?', g.id, uid);
  const mayEdit = (g: Row, uid: string) => manages(g.community_id, uid) || keeps(g, uid);
  const mayRead = (g: Row, uid: string) => d.member(g.community_id, uid) && d.canSee(place(g), uid) && (!!g.published || mayEdit(g, uid));
  /** Somebody who may not read a guide cannot learn that it exists. */
  const find = (id: string, uid: string) => { const g = d.one('SELECT * FROM guides WHERE id = ?', id); if (!g || !mayRead(g, uid)) throw new HttpError(404, 'not found'); return g; };
  const editable = (id: string, uid: string) => { const g = find(id, uid); if (!mayEdit(g, uid)) throw new HttpError(403, 'only its keepers can change this guide'); return g; };
  const tagsOf = (v: unknown) => { if (v === undefined) return undefined; if (!Array.isArray(v) || v.length > 5) throw new HttpError(400, 'choose up to five tags'); return [...new Set(v.map((t) => d.str(t, 1, 24, 'tag').toLowerCase()))]; };
  const brief = (g: Row, uid: string) => ({ id: g.id, communityId: g.community_id, channelId: g.channel_id, title: g.title, tags: JSON.parse(g.tags), published: !!g.published, version: g.version, updatedAt: g.updated_at, updatedBy: nameOf(g.updated_by), mine: keeps(g, uid) });

  function quotes(g: Row, uid: string) {
    return d.all('SELECT * FROM guide_quotes WHERE guide_id = ? ORDER BY position', g.id).map((q) => {
      const m = d.one('SELECT m.*, u.username FROM messages m JOIN users u ON u.id = m.author_id WHERE m.id = ?', q.message_id), ch = { id: q.channel_id, community_id: g.community_id };
      const seen = d.canSee(ch, uid), base = { messageId: q.message_id, shared: !!q.shared };
      if (!seen && !q.shared) return { ...base, state: 'hidden' }; // not even whether it still exists
      if (!m || m.deleted || m.ciphertext != null) return { ...base, state: 'gone' };
      return { ...base, state: 'ok', author: m.via ? JSON.parse(m.via).name : m.username, authorId: m.author_id, text: m.content, at: m.created_at, editedAt: m.edited_at, files: d.one('SELECT COUNT(*) AS n FROM attachments WHERE message_id = ?', m.id).n, channelId: seen ? q.channel_id : undefined };
    });
  }
  const full = (g: Row, uid: string) => ({ ...brief(g, uid), body: g.body, createdAt: g.created_at, createdBy: nameOf(g.created_by), canEdit: mayEdit(g, uid), canPublish: manages(g.community_id, uid),
    keepers: d.all('SELECT u.id, u.username FROM guide_keepers k JOIN users u ON u.id = k.user_id JOIN members m ON m.user_id = u.id AND m.community_id = ? WHERE k.guide_id = ? ORDER BY u.username', g.community_id, g.id), quotes: quotes(g, uid) });

  /** `[{messageId, shared}]`. Everybody may quote what they can read; showing it to people who cannot open its channel is a separate, deliberate decision. */
  function setQuotes(g: Row, uid: string, list: unknown, confirmed: boolean) {
    if (!Array.isArray(list) || list.length > QUOTES) throw new HttpError(400, `a guide can quote up to ${QUOTES} messages`);
    const had = new Map(d.all('SELECT * FROM guide_quotes WHERE guide_id = ?', g.id).map((q) => [q.message_id, q])), seen = new Set<string>(), rows: [string, string, number][] = [], opening = new Set<string>();
    for (const x of list) {
      const id = String(x?.messageId ?? ''), shared = x?.shared === true, old = had.get(id); if (seen.has(id)) continue; seen.add(id);
      const m = d.one('SELECT m.id, m.channel_id, m.deleted, m.ciphertext, c.community_id FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.id = ?', id);
      const ch = m && { id: m.channel_id, community_id: m.community_id }, readable = !!m && m.community_id === g.community_id && d.canSee(ch, uid);
      if (!readable || m.deleted || m.ciphertext != null) { if (old && !!old.shared === shared) { rows.push([id, old.channel_id, old.shared]); continue; } throw new HttpError(400, 'a quoted message is not available'); } // keeping a quote you cannot open is fine, adding or opening one up is not
      if (shared && !old?.shared) { if (!manages(g.community_id, uid)) throw new HttpError(403, 'only people who manage guides can show a message outside its channel'); opening.add(d.one('SELECT name FROM channels WHERE id = ?', m.channel_id).name); }
      rows.push([id, m.channel_id, shared ? 1 : 0]);
    }
    if (opening.size && !confirmed) throw new HttpError(409, 'this shows messages to people who cannot open the channel they were written in', { confirm: 'shared', channels: [...opening] });
    return () => { d.run('DELETE FROM guide_quotes WHERE guide_id = ?', g.id); rows.forEach(([id, ch, shared], i) => d.run('INSERT INTO guide_quotes (guide_id, message_id, channel_id, position, shared) VALUES (?,?,?,?,?)', g.id, id, ch, i, shared)); return opening; };
  }
  const version = (g: Row, n: number, title: string, body: string, note: string | null, uid: string) => {
    d.run('INSERT INTO guide_versions (guide_id, n, title, body, note, editor_id, created_at) VALUES (?,?,?,?,?,?,?)', g.id, n, title, body, note, uid, now()); d.run('DELETE FROM guide_versions WHERE guide_id = ? AND n <= ?', g.id, n - VERSIONS);
  };
  const tell = (g: Row) => d.announce(g.community_id, { type: 'guides', communityId: g.community_id, channelId: g.channel_id });

  return {
    async handle(req: IncomingMessage, method: string, path: string, url: URL, user: { id: string }): Promise<Reply> {
      let r: RegExpMatchArray | null; const m = (re: string) => (r = path.match(new RegExp('^' + re + '$')));
      if (method === 'GET' && m(`/communities/${ID}/guides`)) {
        const cid = r![1]!; if (!d.member(cid, user.id)) throw new HttpError(404, 'not found'); d.lim(`guides:${user.id}`, 120, 60_000);
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 100), tag = url.searchParams.get('tag'), words = q.split(/\s+/).filter(Boolean);
        const list = d.all('SELECT * FROM guides WHERE community_id = ? ORDER BY updated_at DESC', cid).filter((g) => mayRead(g, user.id));
        const found = list.filter((g) => (!tag || JSON.parse(g.tags).includes(tag)) && words.every((w) => (g.title + '\n' + g.body + '\n' + g.tags).toLowerCase().includes(w)));
        return [200, { encrypted: !!d.one('SELECT e2ee FROM communities WHERE id = ?', cid)?.e2ee, canManage: manages(cid, user.id), tags: [...new Set(list.flatMap((g) => JSON.parse(g.tags) as string[]))].sort(), guides: found.map((g) => brief(g, user.id)) }];
      }
      if (method === 'POST' && m(`/channels/${ID}/guides`)) {
        const ch = d.channelFor(r![1]!, user.id), c = d.one('SELECT kind, e2ee FROM communities WHERE id = ?', ch.community_id);
        if (c.kind !== 'community') throw new HttpError(400, 'guides belong to a rune');
        if (c.e2ee) throw new HttpError(409, 'Guides are not available in encrypted runes yet: the server would have to be able to read them', { encrypted: true });
        if (ch.kind === 'thread') throw new HttpError(400, 'choose the channel the thread is in');
        d.mayPost(ch.community_id, user.id); if (!d.canSend(ch, user.id)) throw new HttpError(403, 'you cannot write in this channel');
        d.lim(`guide:${user.id}`, 20, 3600_000); if (d.one('SELECT COUNT(*) AS n FROM guides WHERE community_id = ?', ch.community_id).n >= PER_RUNE) throw new HttpError(400, 'this rune has as many guides as it can hold');
        const b = await d.jbody(req), title = d.str(b.title, 1, 120, 'title'), body = typeof b.body === 'string' ? b.body.trim() : ''; if (body.length > 20_000) throw new HttpError(400, 'a guide can be up to 20,000 characters');
        d.check(ch, user.id, title + '\n' + body);
        const g = { id: randomUUID(), community_id: ch.community_id, channel_id: ch.id }, write = setQuotes(g, user.id, b.quotes ?? [], b.confirm === true), t = now();
        d.tx(() => {
          d.run('INSERT INTO guides (id, community_id, channel_id, title, body, tags, created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)', g.id, g.community_id, g.channel_id, title, body, JSON.stringify(tagsOf(b.tags) ?? []), user.id, t, user.id, t);
          d.run('INSERT INTO guide_keepers (guide_id, user_id) VALUES (?,?)', g.id, user.id); version(g, 1, title, body, null, user.id); write();
        });
        d.audit(g.community_id, user.id, 'guide.create', g.id, title); tell(g); return [201, full(find(g.id, user.id), user.id)];
      }
      if (method === 'GET' && m(`/guides/${ID}`)) return [200, full(find(r![1]!, user.id), user.id)];
      if (method === 'PATCH' && m(`/guides/${ID}`)) {
        const g = editable(r![1]!, user.id), b = await d.jbody(req); d.lim(`guideedit:${user.id}`, 60, 3600_000);
        d.mayPost(g.community_id, user.id); // somebody who is timed out cannot write here either
        if (b.version !== undefined && b.version !== g.version) throw new HttpError(409, `${nameOf(g.updated_by)} changed this guide while you were writing`, { version: g.version });
        const title = b.title === undefined ? g.title : d.str(b.title, 1, 120, 'title'), body = typeof b.body === 'string' ? b.body.trim() : g.body, tags = tagsOf(b.tags); if (body.length > 20_000) throw new HttpError(400, 'a guide can be up to 20,000 characters');
        if (title !== g.title || body !== g.body) d.check(place(g), user.id, title + '\n' + body);
        let channel = g.channel_id; // moving a guide changes who can read it
        if (b.channelId !== undefined && b.channelId !== g.channel_id) {
          const to = d.channelFor(String(b.channelId), user.id); if (to.community_id !== g.community_id || to.kind === 'thread') throw new HttpError(400, 'choose a channel in this rune');
          if (!manages(g.community_id, user.id)) throw new HttpError(403, 'only people who manage guides can change who reads one');
          if (b.confirm !== true) throw new HttpError(409, 'moving a guide changes who can read it, and its history', { confirm: 'moved' }); channel = to.id;
        }
        const publish = b.published === undefined ? !!g.published : b.published === true;
        if (publish !== !!g.published && !manages(g.community_id, user.id)) throw new HttpError(403, 'somebody who manages guides has to publish it');
        const write = b.quotes === undefined ? null : setQuotes(g, user.id, b.quotes, b.confirm === true), words = title !== g.title || body !== g.body, n = g.version + (words || write || tags ? 1 : 0), note = b.note ? d.str(b.note, 1, 200, 'note') : null;
        d.tx(() => {
          if (n !== g.version) version(g, n, title, body, note, user.id); const opened = write?.();
          d.run('UPDATE guides SET title = ?, body = ?, tags = ?, channel_id = ?, published = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ?', title, body, tags ? JSON.stringify(tags) : g.tags, channel, publish ? 1 : 0, n, user.id, now(), g.id);
          if (opened?.size) d.audit(g.community_id, user.id, 'guide.share-quotes', g.id, [...opened].join(', '));
        });
        if (publish !== !!g.published) d.audit(g.community_id, user.id, publish ? 'guide.publish' : 'guide.unpublish', g.id, title);
        if (channel !== g.channel_id) { d.audit(g.community_id, user.id, 'guide.move', g.id, title); tell(g); }
        const next = d.one('SELECT * FROM guides WHERE id = ?', g.id); tell(next); return [200, full(next, user.id)];
      }
      if (method === 'DELETE' && m(`/guides/${ID}`)) {
        const g = find(r![1]!, user.id); if (!manages(g.community_id, user.id) && (g.published || !keeps(g, user.id))) throw new HttpError(403, 'somebody who manages guides has to delete a published one');
        d.run('DELETE FROM guides WHERE id = ?', g.id); d.audit(g.community_id, user.id, 'guide.delete', g.id, g.title); tell(g); return [200, { ok: true }];
      }
      if (method === 'PUT' && m(`/guides/${ID}/keepers`)) {
        const g = editable(r![1]!, user.id), names = (await d.jbody(req)).usernames; if (!Array.isArray(names) || !names.length || names.length > 10) throw new HttpError(400, 'choose 1 to 10 people');
        const ids = [...new Set(names.map((n: unknown) => { const u = d.one('SELECT u.id FROM users u JOIN members m ON m.user_id = u.id AND m.community_id = ? WHERE u.username = ? AND u.is_bot = 0', g.community_id, String(n)); if (!u || !d.canSee(place(g), u.id)) throw new HttpError(400, `${String(n).slice(0, 32)} cannot open this guide's channel`); return u.id as string; }))];
        d.tx(() => { d.run('DELETE FROM guide_keepers WHERE guide_id = ?', g.id); for (const id of ids) d.run('INSERT INTO guide_keepers (guide_id, user_id) VALUES (?,?)', g.id, id); });
        d.audit(g.community_id, user.id, 'guide.keepers', g.id, names.join(', ').slice(0, 200)); tell(g); const next = d.one('SELECT * FROM guides WHERE id = ?', g.id); return [200, mayRead(next, user.id) ? full(next, user.id) : { ok: true }];
      }
      if (method === 'GET' && m(`/guides/${ID}/versions`)) {
        const g = editable(r![1]!, user.id); // older wording may have been taken out for a reason, so only those who write it can look back
        return [200, { versions: d.all('SELECT n, title, note, editor_id, created_at FROM guide_versions WHERE guide_id = ? ORDER BY n DESC', g.id).map((v) => ({ n: v.n, title: v.title, note: v.note, by: nameOf(v.editor_id), at: v.created_at })) }];
      }
      if (method === 'GET' && m(`/guides/${ID}/versions/(\\d{1,6})`)) {
        const id = r![1]!, n = Number(r![2]), g = editable(id, user.id), v = d.one('SELECT * FROM guide_versions WHERE guide_id = ? AND n = ?', g.id, n); if (!v) throw new HttpError(404, 'not found');
        return [200, { n: v.n, title: v.title, body: v.body, note: v.note, by: nameOf(v.editor_id), at: v.created_at }];
      }
      return null;
    },
  };
}
