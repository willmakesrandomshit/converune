// Files, links and pinned messages of a rune in one place. Where the server cannot read the messages it hands out a plain list of who wrote where and
// when, for everything this person may open; what is in them, and what somebody looks for, is worked out on their device.
import type { IncomingMessage } from 'node:http';
import { HttpError } from './lib.ts';
import { UUID, type Deps, type Reply } from './deps.ts';
export const LEDGER = 20_000, PAGE = 60;
const KINDS: Record<string, string> = {
  pictures: "EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND (a.mime LIKE 'image/%' OR a.mime LIKE 'video/%'))",
  files: "EXISTS (SELECT 1 FROM attachments a WHERE a.message_id = m.id AND a.mime NOT LIKE 'image/%' AND a.mime NOT LIKE 'video/%')",
  links: "(m.content LIKE '%https://%' OR m.content LIKE '%http://%')", pinned: 'EXISTS (SELECT 1 FROM pins p WHERE p.message_id = m.id)',
};
export function createLibrary(d: Deps) {
  /** The access rule is asked once for each channel, not for each message. */
  const opener = (cid: string, uid: string) => { const seen = new Map<string, boolean>(); return (ch: string) => seen.get(ch) ?? seen.set(ch, d.canSee({ id: ch, community_id: cid }, uid)).get(ch)!; };
  /** Names of threads: the app knows only the newest ones. */
  const named = (all: any[], used: Set<string>) => Object.fromEntries(all.filter((c) => c.kind === 'thread' && used.has(c.id)).map((c) => [c.id, c.name]));
  return {
    async handle(_req: IncomingMessage, method: string, path: string, url: URL, user: { id: string }): Promise<Reply> {
      const r = path.match(new RegExp(`^/communities/${UUID}/(ledger|library)$`)); if (!r || method !== 'GET') return null;
      const cid = r[1]!, rune = d.one('SELECT e2ee, kind FROM communities WHERE id = ?', cid); if (!rune || !d.member(cid, user.id)) throw new HttpError(404, 'not found');
      const locked = !!rune.e2ee || rune.kind !== 'community', open = opener(cid, user.id), number = (k: string) => { const n = Number(url.searchParams.get(k)); return Number.isSafeInteger(n) && n > 0 ? n : 0; };
      const all = d.all('SELECT id, name, kind FROM channels WHERE community_id = ?', cid), places = all.map((c) => c.id as string).filter(open), marks = places.map(() => '?').join();
      if (r[2] === 'ledger') {
        if (!locked) throw new HttpError(400, 'this rune is not encrypted: the server searches it'); d.lim(`ledger:${user.id}`, 60, 60_000);
        const after = number('after'), rev = d.one("SELECT v FROM meta WHERE k = 'rev'").v as number;
        const rows = places.length ? d.all(`SELECT m.id, m.seq, m.channel_id, m.author_id, m.created_at, m.epoch, m.deleted, m.quiet FROM messages m WHERE m.channel_id IN (${marks}) AND m.rev > ? AND (m.deleted = 0 OR ? > 0) ORDER BY m.seq DESC LIMIT ?`, ...places, after, after, LEDGER + 1) : [];
        const more = rows.length > LEDGER; if (more) rows.pop(); const people = [...new Set(rows.map((m) => m.author_id as string))];
        return [200, { rev, more, threads: named(all, new Set(rows.map((m) => m.channel_id))), messages: rows.map((m) => [m.id, m.seq, m.channel_id, m.author_id, m.created_at, m.epoch, m.deleted ? 1 : 0, m.quiet]), people: Object.fromEntries(people.map((id) => [id, d.one('SELECT username FROM users WHERE id = ?', id)?.username ?? 'somebody'])),
          pinned: places.length ? d.all(`SELECT message_id FROM pins WHERE channel_id IN (${marks})`, ...places).map((p) => p.message_id) : [] }];
      }
      if (locked) throw new HttpError(400, 'this rune is end-to-end encrypted: its library is made on your device'); d.lim(`library:${user.id}`, 120, 60_000);
      const kind = url.searchParams.get('kind') ?? ''; if (!Object.hasOwn(KINDS, kind)) throw new HttpError(400, 'unknown kind');
      const before = number('before') || Number.MAX_SAFE_INTEGER, rows = places.length ? d.all(`SELECT m.id, m.seq, m.channel_id, m.author_id, m.created_at, m.content, m.via, u.username FROM messages m JOIN users u ON u.id = m.author_id WHERE m.channel_id IN (${marks}) AND m.seq < ? AND m.deleted = 0 AND m.author_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?) AND ${KINDS[kind]} ORDER BY m.seq DESC LIMIT ?`, ...places, before, user.id, PAGE + 1) : [];
      const next = rows.length > PAGE; if (next) rows.pop();
      return [200, { next: next ? rows.at(-1)!.seq : null, threads: named(all, new Set(rows.map((m) => m.channel_id))), messages: rows.map((m) => ({ id: m.id, channelId: m.channel_id, authorId: m.author_id, author: m.via ? JSON.parse(m.via).name : m.username, createdAt: m.created_at, content: m.content, pinned: kind === 'pinned', attachments: d.all('SELECT id, name, mime, size, w, h FROM attachments WHERE message_id = ? ORDER BY rowid', m.id) })) }];
    },
  };
}
