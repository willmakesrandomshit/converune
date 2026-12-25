// Home: what somebody missed and what they kept. Everything is worked out from messages they can open right now, by fixed rules, newest first.
// Encrypted text never takes part: the server cannot read it, so the app finds mentions in those chats itself.
import type { IncomingMessage } from 'node:http';
import { HttpError, now } from './lib.ts';
import { UUID as ID, type Deps, type Reply } from './deps.ts';

export const CATCHUP_SCHEMA = `
CREATE TABLE IF NOT EXISTS saved_messages (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE, saved_at INTEGER NOT NULL, PRIMARY KEY (user_id, message_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS saved_messages_message ON saved_messages(message_id);
CREATE TABLE IF NOT EXISTS thread_follows (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE, following INTEGER NOT NULL, PRIMARY KEY (user_id, channel_id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS thread_follows_channel ON thread_follows(channel_id);
`;
const SAVED = 500, WINDOW = 14 * 86_400_000, SCAN = 20_000;
export function createCatchup(d: Deps, upcoming: (uid: string) => unknown[], rolesOf: (cid: string, uid: string) => string[]) {
  const line = (m: any) => (m.deleted ? '' : String(m.content)).replace(/<s?(:\w{2,32}:)[0-9a-f-]{36}>/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 200), escape = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);
  const brief = (m: any) => ({ messageId: m.id, channelId: m.channel_id, author: m.via ? JSON.parse(m.via).name : m.username, authorId: m.author_id, at: m.created_at, encrypted: m.ciphertext != null, text: line(m), files: d.one('SELECT COUNT(*) AS n FROM attachments WHERE message_id = ?', m.id).n });

  function mentions(uid: string) {
    const name = d.one('SELECT username FROM users WHERE id = ?', uid).username as string, exact = new RegExp(`@${name}(?![A-Za-z0-9_])`, 'i'), newest = d.one('SELECT COALESCE(MAX(seq), 0) AS s FROM messages').s, out: any[] = [], mine = new Map<string, string[]>(), seen = new Map<string, boolean>();
    const roles = (cid: string) => mine.get(cid) ?? (mine.set(cid, rolesOf(cid, uid)), mine.get(cid)!), open = (m: any) => { if (!seen.has(m.channel_id)) seen.set(m.channel_id, d.canSee({ id: m.channel_id, community_id: m.community_id }, uid)); return seen.get(m.channel_id)!; };
    // Only what could be meant for them comes back; the exact check is below.
    for (const m of d.all(`SELECT m.*, u.username, c.community_id, q.author_id AS replied FROM messages m JOIN channels c ON c.id = m.channel_id JOIN members me ON me.community_id = c.community_id AND me.user_id = ? JOIN users u ON u.id = m.author_id LEFT JOIN messages q ON q.id = m.reply_to
      WHERE m.seq > ? AND m.created_at > ? AND m.author_id != ? AND m.deleted = 0 AND m.ciphertext IS NULL AND m.author_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?) AND (q.author_id = ? OR m.content LIKE ? ESCAPE '\\' OR m.content LIKE '%<@&%' OR m.content LIKE '%@everyone%') ORDER BY m.seq DESC LIMIT 400`, uid, newest - SCAN, now() - WINDOW, uid, uid, uid, `%@${escape(name)}%`)) {
      const why = m.replied === uid ? 'reply' : exact.test(m.content) ? 'mention' : roles(m.community_id).some((x) => m.content.includes(`<@&${x}>`)) ? 'role' : /@everyone\b/i.test(m.content) ? 'everyone' : null;
      if (!why || !open(m)) continue; out.push({ ...brief(m), why, isNew: m.seq > (d.one('SELECT last_seq FROM channel_reads WHERE user_id = ? AND channel_id = ?', uid, m.channel_id)?.last_seq ?? 0) }); if (out.length >= 50) break;
    }
    return out;
  }
  function threads(uid: string) {
    return d.all("SELECT c.id, c.name, c.community_id, c.archived, c.parent_channel_id, (SELECT MAX(seq) FROM messages WHERE channel_id = c.id) AS top FROM thread_follows f JOIN channels c ON c.id = f.channel_id WHERE f.user_id = ? AND f.following = 1 AND c.kind = 'thread' ORDER BY top DESC LIMIT 100", uid).filter((c) => d.member(c.community_id, uid) && d.canSee(c, uid)).slice(0, 50).map((c) => {
      const last = d.one('SELECT m.created_at, u.username, m.via FROM messages m JOIN users u ON u.id = m.author_id WHERE m.seq = ?', c.top);
      const fresh = d.one('SELECT COUNT(*) AS n FROM messages WHERE channel_id = ? AND seq > ? AND author_id != ? AND deleted = 0 AND quiet = 0 AND author_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)', c.id, d.one('SELECT last_seq FROM channel_reads WHERE user_id = ? AND channel_id = ?', uid, c.id)?.last_seq ?? 0, uid, uid).n;
      return { channelId: c.id, name: c.name, communityId: c.community_id, parentChannelId: c.parent_channel_id, archived: !!c.archived, unread: fresh, lastAt: last?.created_at ?? null, lastBy: last ? (last.via ? JSON.parse(last.via).name : last.username) : null };
    });
  }
  /** A saved message that was deleted, or whose channel closed to them, shows nothing: saving is a bookmark, not a copy. */
  const saved = (uid: string) => d.all('SELECT s.saved_at, m.*, u.username, c.community_id FROM saved_messages s JOIN messages m ON m.id = s.message_id JOIN users u ON u.id = m.author_id JOIN channels c ON c.id = m.channel_id WHERE s.user_id = ? ORDER BY s.saved_at DESC', uid)
    .map((m) => (!m.deleted && d.member(m.community_id, uid) && d.canSee({ id: m.channel_id, community_id: m.community_id }, uid) ? { ...brief(m), savedAt: m.saved_at, available: true } : { messageId: m.id, savedAt: m.saved_at, available: false }));

  return {
    /** Taking part in a thread means wanting to hear more of it, unless somebody said they do not. */
    follow(uid: string, channelId: string) { d.run('INSERT OR IGNORE INTO thread_follows (user_id, channel_id, following) VALUES (?,?,1)', uid, channelId); },
    follows: (uid: string, channelId: string) => !!d.one('SELECT 1 FROM thread_follows WHERE user_id = ? AND channel_id = ? AND following = 1', uid, channelId),
    async handle(req: IncomingMessage, method: string, path: string, user: { id: string }): Promise<Reply> {
      let r: RegExpMatchArray | null; const m = (re: string) => (r = path.match(new RegExp('^' + re + '$')));
      if (method === 'GET' && path === '/home') { d.lim(`home:${user.id}`, 60, 60_000); return [200, { mentions: mentions(user.id), threads: threads(user.id), saved: saved(user.id), events: upcoming(user.id) }]; }
      if (method === 'GET' && path === '/me/saved') return [200, { ids: d.all('SELECT message_id FROM saved_messages WHERE user_id = ?', user.id).map((x) => x.message_id) }];
      if (method === 'POST' && path === '/me/saved') { // several at once: moving bookmarks from one device to the account
        const ids = (await d.jbody(req)).messageIds; if (!Array.isArray(ids) || ids.length > SAVED) throw new HttpError(400, 'invalid messages'); d.lim(`save:${user.id}`, 120, 3600_000); let n = 0;
        for (const id of [...new Set(ids.map(String))]) { const x = d.one('SELECT m.id, m.channel_id, c.community_id FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.id = ? AND m.deleted = 0', id); if (!x || !d.member(x.community_id, user.id) || !d.canSee({ id: x.channel_id, community_id: x.community_id }, user.id)) continue;
          if (d.one('SELECT COUNT(*) AS n FROM saved_messages WHERE user_id = ?', user.id).n >= SAVED) throw new HttpError(400, `you can save ${SAVED} messages; remove some first`); d.run('INSERT OR IGNORE INTO saved_messages (user_id, message_id, saved_at) VALUES (?,?,?)', user.id, id, now()); n++; }
        if (!n && ids.length === 1) throw new HttpError(404, 'not found'); return [200, { saved: n }];
      }
      if (method === 'DELETE' && m(`/me/saved/${ID}`)) { d.run('DELETE FROM saved_messages WHERE user_id = ? AND message_id = ?', user.id, r![1]); return [200, { ok: true }]; }
      if ((method === 'PUT' || method === 'DELETE') && m(`/threads/${ID}/follow`)) {
        const ch = d.channelFor(r![1]!, user.id); if (ch.kind !== 'thread') throw new HttpError(400, 'not a thread'); const on = method === 'PUT' ? 1 : 0;
        d.run('INSERT INTO thread_follows (user_id, channel_id, following) VALUES (?,?,?) ON CONFLICT (user_id, channel_id) DO UPDATE SET following = excluded.following', user.id, ch.id, on); return [200, { following: !!on }];
      }
      return null;
    },
  };
}
