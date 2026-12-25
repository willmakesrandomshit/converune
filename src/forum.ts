// Forums: what the list of posts shows, posts kept at the top, and which reply answered the question. A post is a thread, so who may see it follows the forum.
import type { IncomingMessage } from 'node:http';
import { HttpError } from './lib.ts';
import { UUID, type Deps, type Reply } from './deps.ts';
const PINS = 5, LISTED = 300;
export function createForum(d: Deps) {
  const looksAfter = (cid: string, uid: string) => d.can(cid, uid, 'manage_threads') || d.can(cid, uid, 'manage_channels');
  const post = (id: string, uid: string) => { const ch = d.channelFor(id, uid), t = d.one("SELECT t.*, p.kind AS above FROM channels t JOIN channels p ON p.id = t.parent_channel_id WHERE t.id = ? AND t.kind = 'thread'", ch.id); if (t?.above !== 'forum') throw new HttpError(400, 'not a forum post'); return t; };
  return {
    async handle(req: IncomingMessage, method: string, path: string, url: URL, user: { id: string }): Promise<Reply> {
      let r = path.match(new RegExp(`^/channels/${UUID}/posts$`));
      if (r && method === 'GET') {
        const forum = d.channelFor(r[1]!, user.id); if (forum.kind !== 'forum') throw new HttpError(400, 'not a forum channel'); d.lim(`posts:${user.id}`, 240, 60_000);
        // every word has to be in the title, the tags or how it begins
        const words = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 100).split(/\s+/).filter(Boolean).slice(0, 8), like = words.map((w) => `%${w.replace(/[\\%_]/g, (c) => '\\' + c)}%`);
        const rows = d.all(`SELECT c.id, c.name, c.tags, c.archived, c.answer_id, (SELECT 1 FROM messages a WHERE a.id = c.answer_id AND a.deleted = 0) AS answered, c.community_id, c.created_at, c.pinned_at, c.created_by, s.n, f.id AS first, f.author_id, substr(f.content, 1, 240) AS content, f.ciphertext IS NOT NULL AS locked, f.via AS via, u.username, u.display_name, l.created_at AS last_at, l.via AS last_via, lu.username AS last_name, l.author_id AS last_id
          FROM channels c LEFT JOIN (SELECT channel_id, COUNT(*) AS n, MIN(seq) AS a, MAX(seq) AS z FROM messages WHERE deleted = 0 AND channel_id IN (SELECT id FROM channels WHERE parent_channel_id = ?1) GROUP BY channel_id) s ON s.channel_id = c.id
          LEFT JOIN messages f ON f.seq = s.a LEFT JOIN messages l ON l.seq = s.z LEFT JOIN users u ON u.id = COALESCE(c.created_by, f.author_id) LEFT JOIN users lu ON lu.id = l.author_id
          WHERE c.parent_channel_id = ?1 AND c.kind = 'thread'${like.map((_, i) => ` AND (c.name LIKE ?${i + 2} ESCAPE '\\' OR c.tags LIKE ?${i + 2} ESCAPE '\\' OR (f.deleted = 0 AND f.author_id = COALESCE(c.created_by, f.author_id) AND f.content LIKE ?${i + 2} ESCAPE '\\'))`).join('')} ORDER BY c.pinned_at IS NULL, COALESCE(l.created_at, c.created_at) DESC LIMIT ${LISTED}`, forum.id, ...like).filter((c) => d.canSee(c, user.id));
        const total = d.one("SELECT COUNT(*) AS n FROM channels WHERE parent_channel_id = ? AND kind = 'thread'", forum.id).n;
        return [200, { total, posts: rows.map((c) => { const own = c.author_id === (c.created_by ?? c.author_id); // the words are shown only while the one who asked still has them there
          return { id: c.id, name: c.name, tags: JSON.parse(c.tags), archived: !!c.archived, answerId: c.answered ? c.answer_id : null, createdAt: c.created_at, pinned: !!c.pinned_at, startedBy: c.username ? { id: c.created_by ?? c.author_id, name: c.display_name || c.username } : null, replies: Math.max(0, (c.n ?? 0) - (own ? 1 : 0)), lastAt: c.last_at ?? c.created_at, lastBy: c.last_name && c.n > 1 ? { id: c.last_id, name: c.last_via ? JSON.parse(c.last_via).name : c.last_name } : null, first: own ? c.first : null, text: own && !c.locked ? c.content : null, locked: own && !!c.locked }; }) }];
      }
      r = path.match(new RegExp(`^/threads/${UUID}/pin$`));
      if (r && (method === 'PUT' || method === 'DELETE')) {
        const t = post(r[1]!, user.id); if (!looksAfter(t.community_id, user.id)) throw new HttpError(403, 'somebody who looks after threads keeps posts at the top');
        if (method === 'PUT' && !t.pinned_at && d.one('SELECT COUNT(*) AS n FROM channels WHERE parent_channel_id = ? AND pinned_at IS NOT NULL', t.parent_channel_id).n >= PINS) throw new HttpError(400, `up to ${PINS} posts can stay at the top`);
        if ((method === 'PUT') !== !!t.pinned_at) { d.run('UPDATE channels SET pinned_at = ? WHERE id = ?', method === 'PUT' ? Date.now() : null, t.id); d.audit(t.community_id, user.id, method === 'PUT' ? 'thread.pin' : 'thread.unpin', t.id); d.announce(t.community_id, { type: 'layout', communityId: t.community_id }); }
        return [200, { pinned: method === 'PUT' }];
      }
      r = path.match(new RegExp(`^/threads/${UUID}/answer$`));
      if (r && method === 'PUT') { // only which message it is, so this works in encrypted runes too
        const t = post(r[1]!, user.id), starter = t.created_by ?? d.one('SELECT author_id FROM messages WHERE channel_id = ? ORDER BY seq LIMIT 1', t.id)?.author_id;
        if (starter !== user.id && !looksAfter(t.community_id, user.id)) throw new HttpError(403, 'the person who asked, or somebody who looks after threads, chooses the answer');
        const id = (await d.jbody(req)).messageId ?? null; if (id !== null && !d.one('SELECT 1 FROM messages WHERE id = ? AND channel_id = ? AND deleted = 0', String(id), t.id)) throw new HttpError(400, 'choose a message in this post');
        d.run('UPDATE channels SET answer_id = ? WHERE id = ?', id, t.id); if (starter !== user.id) d.audit(t.community_id, user.id, id ? 'thread.answer' : 'thread.unanswer', t.id);
        d.announce(t.community_id, { type: 'layout', communityId: t.community_id }); return [200, { answerId: id }];
      }
      return null;
    },
  };
}
