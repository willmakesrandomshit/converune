// Hidden channels in encrypted runes have keys of their own. Such a channel is a "room": one MLS group whose id is the channel's id, with exactly the people in it
// who may see the channel. The server stores and orders opaque data. Who belongs is worked out from the one access rule each time it is asked, never copied
// into a list that could fall behind, and nothing new is accepted while somebody who lost access still holds keys.
import type { IncomingMessage } from 'node:http';
import { HttpError, now } from './lib.ts';
import { UUID as ID, type Deps, type Reply } from './deps.ts';

export const ROOM_TABLES = `
CREATE TABLE IF NOT EXISTS rooms (channel_id TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, epoch INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL DEFAULT 0, info BLOB);
CREATE INDEX IF NOT EXISTS rooms_community ON rooms(community_id);
CREATE TABLE IF NOT EXISTS room_people (room_id TEXT NOT NULL REFERENCES rooms(channel_id) ON DELETE CASCADE, user_id TEXT NOT NULL, holds INTEGER NOT NULL DEFAULT 1, renew INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (room_id, user_id));
CREATE TABLE IF NOT EXISTS room_commits (room_id TEXT NOT NULL REFERENCES rooms(channel_id) ON DELETE CASCADE, epoch INTEGER NOT NULL, author_id TEXT NOT NULL, data BLOB NOT NULL, device_change TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (room_id, epoch));
CREATE TABLE IF NOT EXISTS room_welcomes (id INTEGER PRIMARY KEY AUTOINCREMENT, room_id TEXT NOT NULL REFERENCES rooms(channel_id) ON DELETE CASCADE, device_id TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS room_welcomes_device ON room_welcomes(device_id);
`;
type Row = Record<string, any>;
interface More { /** Everybody who may see this channel, as user ids. */ viewers(ch: { id: string; community_id: string }): Set<string>; restricted(id: string): boolean; big(req: IncomingMessage): Promise<any>; notify(uid: string, event: unknown): void }

export function createRooms(d: Deps & More) {
  const { one, all, run } = d, b64 = (x: unknown, max: number) => { if (typeof x !== 'string' || !x || x.length > max || !/^[A-Za-z0-9+/]+={0,2}$/.test(x)) throw new HttpError(400, 'invalid data'); return Buffer.from(x, 'base64'); };
  const encrypted = (cid: string) => !!one("SELECT 1 FROM communities WHERE id = ? AND kind = 'community' AND e2ee = 1", cid);

  /** The room a channel's messages belong to, or null for the keys of the whole rune. Once a channel has a room it keeps it, also when it is opened to everybody later. */
  function roomOf(id: string): string | null {
    if (one('SELECT 1 FROM rooms WHERE channel_id = ?', id)) return id;
    const ch = one('SELECT community_id, parent_channel_id AS parent FROM channels WHERE id = ?', id); if (!ch || !encrypted(ch.community_id)) return null;
    const own = one('SELECT 1 FROM channel_overrides WHERE channel_id = ? AND view = -1', id) || (!ch.parent && d.restricted(id));
    if (own) { run('INSERT OR IGNORE INTO rooms (channel_id, community_id) VALUES (?,?)', id, ch.community_id); return id; }
    return ch.parent ? roomOf(ch.parent) : null;
  }
  const room = (id: string) => one('SELECT channel_id AS id, community_id, epoch, ready, info FROM rooms WHERE channel_id = ?', id);
  const holders = (id: string) => all('SELECT user_id, renew FROM room_people WHERE room_id = ? AND holds = 1', id);
  function standing(r: Row) {
    const may = d.viewers(r as any), has = holders(r.id), inside = new Set(has.map((x) => x.user_id));
    const removed = has.filter((x) => x.renew || !may.has(x.user_id)).map((x) => x.user_id as string);
    return { may, removed, pending: [...may].filter((u) => !inside.has(u)), /** Nobody who may still use the keys has them: they have to be made anew. */ fresh: !!r.ready && removed.length === has.length };
  }
  const enter = (id: string, uid: string) => run('INSERT INTO room_people (room_id, user_id) VALUES (?,?) ON CONFLICT(room_id, user_id) DO UPDATE SET holds = 1, renew = 0', id, uid);
  const told = (r: Row) => d.announce(r.community_id, { type: 'room.changed', communityId: r.community_id, channelId: r.id });

  return {
    roomOf,
    /** Called before an encrypted message is stored. Returns the room and checks that it was sealed with that room's newest keys. */
    accept(channelId: string, claimed: unknown, epoch: number): string | null {
      const id = roomOf(channelId); if (!id) { if (claimed) throw new HttpError(409, 'this channel uses the keys of the rune', { room: null }); return null; }
      if (claimed !== id) throw new HttpError(409, 'this channel has its own keys now. Reload Converune to write here', { room: id });
      const r = room(id)!; if (!r.ready) throw new HttpError(409, 'the keys of this channel are still being made', { room: id });
      if (r.epoch !== epoch) throw new HttpError(409, 'stale epoch', { room: id, epoch: r.epoch });
      if (standing(r).removed.length) throw new HttpError(409, 'the keys of this channel are being renewed', { room: id, renew: true });
      return id;
    },
    /** What one person's device needs to know about the rooms of a rune. `todo` also counts who has to be let in or taken out. */
    list(cid: string, uid: string, todo: boolean) {
      if (!one('SELECT 1 FROM rooms WHERE community_id = ?1 UNION ALL SELECT 1 FROM channel_overrides o JOIN channels c ON c.id = o.channel_id WHERE c.community_id = ?1 AND o.view = -1 UNION ALL SELECT 1 FROM channels WHERE community_id = ?1 AND nsfw = 1 LIMIT 1', cid)) return [];
      const by = new Map<string, string[]>();
      for (const ch of all('SELECT id, community_id FROM channels WHERE community_id = ?', cid)) { const id = roomOf(ch.id); if (id && d.canSee(ch as any, uid)) (by.get(id) ?? by.set(id, []).get(id)!).push(ch.id); }
      return [...by].map(([id, channels]) => { const r = room(id)!, s = todo ? standing(r) : null; return { id, channels, epoch: r.epoch, ready: !!r.ready, seq: one('SELECT MAX(seq) AS n FROM messages WHERE room = ? AND epoch = ?', id, r.epoch)?.n ?? 0, ...(s ? { removed: s.removed.length, pending: s.pending.length } : {}) }; });
    },
    /** Somebody lost a device: their keys in every room of this rune are taken out at the next message, and the devices they still have let themselves in again. */
    renew(cid: string, uid: string) { run('UPDATE room_people SET renew = 1 WHERE user_id = ? AND holds = 1 AND room_id IN (SELECT channel_id FROM rooms WHERE community_id = ?)', uid, cid); },

    async handle(req: IncomingMessage, method: string, path: string, url: URL, user: { id: string }): Promise<Reply> {
      if (!path.startsWith('/rooms/')) return null; let m: RegExpMatchArray | null;
      if (method === 'GET' && path === '/rooms/welcomes') {
        const device = url.searchParams.get('deviceId') ?? ''; if (one('SELECT user_id FROM devices WHERE id = ?', device)?.user_id !== user.id) throw new HttpError(404, 'unknown device');
        return [200, { welcomes: all('SELECT * FROM room_welcomes WHERE device_id = ? ORDER BY id LIMIT 50', device).map((w) => ({ id: w.id, communityId: w.room_id, welcome: Buffer.from(w.data).toString('base64'), kind: 'community', members: [], roster: all('SELECT user_id FROM room_people WHERE room_id = ?', w.room_id).map((x) => x.user_id) })) }];
      }
      if (method === 'DELETE' && (m = path.match(/^\/rooms\/welcomes\/(\d+)$/))) { run('DELETE FROM room_welcomes WHERE id = ? AND device_id IN (SELECT id FROM devices WHERE user_id = ?)', Number(m[1]), user.id); return [200, { ok: true }]; }
      if (!(m = path.match(new RegExp(`^/rooms/${ID}(?:/(log|commit|info|join|init))?$`)))) return null;
      const id = m[1]!, what = m[2] ?? '', ch = d.channelFor(id, user.id); if (roomOf(id) !== id) throw new HttpError(404, 'not found'); let r = room(id)!;
      const mine = (device: unknown) => { if (one('SELECT user_id FROM devices WHERE id = ?', String(device))?.user_id !== user.id) throw new HttpError(400, 'Unknown device'); return String(device); };
      /** Reading a large body takes a moment, and access or the keys may have changed meanwhile. */
      const body = async () => { const b = await d.big(req); d.channelFor(id, user.id); r = room(id)!; return b; };

      if (method === 'GET' && !what) { const s = standing(r), name = (u: string) => ({ id: u, username: one('SELECT username FROM users WHERE id = ?', u)?.username }); return [200, { epoch: r.epoch, ready: !!r.ready, fresh: s.fresh, roster: all('SELECT user_id FROM room_people WHERE room_id = ?', id).map((x) => x.user_id), removed: s.removed, members: [...s.may].map(name), pending: s.pending.map(name) }]; }
      if (method === 'GET' && what === 'log') {
        const epoch = Number(url.searchParams.get('epoch')), after = Number(url.searchParams.get('after') ?? 0) | 0; if (!Number.isInteger(epoch) || epoch < 0) throw new HttpError(400, 'epoch required');
        const rows = all('SELECT id, seq, channel_id, author_id, ciphertext, deleted FROM messages WHERE room = ? AND epoch = ? AND seq > ? ORDER BY seq LIMIT 500', id, epoch, after), seen = new Map<string, boolean>(), can = (c: string) => seen.get(c) ?? seen.set(c, d.canSee({ id: c, community_id: ch.community_id }, user.id)).get(c)!;
        const commit = rows.length < 500 ? one('SELECT * FROM room_commits WHERE room_id = ? AND epoch = ?', id, epoch) : null;
        return [200, { epoch: r.epoch, more: rows.length >= 500, cursor: rows.at(-1)?.seq ?? after, messages: rows.filter((x) => can(x.channel_id)).map((x) => ({ id: x.id, seq: x.seq, channelId: x.channel_id, authorId: x.author_id, deleted: !!x.deleted, ciphertext: x.deleted || !x.ciphertext ? undefined : Buffer.from(x.ciphertext).toString('base64') })),
          commit: commit ? { authorId: commit.author_id, deviceChange: JSON.parse(commit.device_change), data: Buffer.from(commit.data).toString('base64') } : null }];
      }
      if (method === 'GET' && what === 'info') {
        if (!r.ready || standing(r).removed.includes(user.id)) throw new HttpError(409, 'waiting for old keys to be removed');
        const tried = url.searchParams.get('epoch'), commit = tried === null ? null : one('SELECT data FROM room_commits WHERE room_id = ? AND epoch = ?', id, Number(tried) | 0);
        return [200, { epoch: r.epoch, info: Buffer.from(r.info).toString('base64'), members: [...new Set([...d.viewers(ch), ...holders(id).map((x) => x.user_id)])], commit: commit ? Buffer.from(commit.data).toString('base64') : null }];
      }
      if (method !== 'POST') return null; d.lim(`room:${user.id}`, 240, 3600_000);
      if (what === 'init') { // the first to need the keys makes them; whoever comes second joins those
        const b = await body(), info = b64(b.info, 900_000), again = !!r.ready, epoch = again ? r.epoch + 1 : 0; if (again && !standing(r).fresh) throw new HttpError(409, 'already made'); if (b.epoch !== epoch) throw new HttpError(409, 'stale epoch', { epoch: r.epoch });
        d.tx(() => {
          if (again) { run('INSERT INTO room_commits (room_id, epoch, author_id, data, device_change, created_at) VALUES (?,?,?,?,?,?)', id, r.epoch, user.id, Buffer.alloc(0), JSON.stringify({ action: 'restart', account: user.id }), now()); run('UPDATE room_people SET holds = 0, renew = 0 WHERE room_id = ?', id); run('DELETE FROM room_welcomes WHERE room_id = ?', id); }
          run('UPDATE rooms SET ready = 1, epoch = ?, info = ? WHERE channel_id = ?', epoch, info, id); enter(id, user.id);
        }); told(r); return [201, { epoch }];
      }
      const b = await body(), info = b64(b.info, 900_000), commit = b64(b.commit, 900_000), s = standing(r);
      if (!r.ready || b.epoch !== r.epoch) throw new HttpError(409, 'stale epoch', { epoch: r.epoch });
      const step = (change: unknown) => { run('INSERT INTO room_commits (room_id, epoch, author_id, data, device_change, created_at) VALUES (?,?,?,?,?,?)', id, r.epoch, user.id, commit, change ? JSON.stringify(change) : null, now()); run('UPDATE rooms SET epoch = epoch + 1, info = ? WHERE channel_id = ?', info, id); };
      if (what === 'join') { // a device of somebody who may see the channel lets itself in
        const device = mine(b.device); if (s.removed.includes(user.id)) throw new HttpError(409, 'waiting for old keys to be removed');
        d.tx(() => { step({ action: 'join', account: user.id, device }); enter(id, user.id); run('DELETE FROM room_welcomes WHERE room_id = ? AND device_id = ?', id, device); });
        told(r); return [200, { epoch: r.epoch + 1 }];
      }
      if (what !== 'commit') return null;
      if (!holders(id).some((x) => x.user_id === user.id)) throw new HttpError(403, 'only somebody with the keys can change them');
      const ids = (x: unknown) => (Array.isArray(x) ? [...new Set(x.map(String))].slice(0, 2000) : []), added = ids(b.addedUsers), removed = ids(b.removedUsers), devices = ids(b.devices);
      if (!added.length && !removed.length) throw new HttpError(400, 'a commit must add or remove someone');
      if (added.some((u) => !s.pending.includes(u))) throw new HttpError(400, 'can only add people who may see this channel and wait for its keys');
      if (removed.some((u) => !s.removed.includes(u))) throw new HttpError(400, 'can only remove people who may no longer see this channel');
      const to = devices.map((x) => one('SELECT id, user_id FROM devices WHERE id = ?', x)); if (to.some((x) => !x || !added.includes(x.user_id)) || added.some((u) => !to.some((x) => x!.user_id === u))) throw new HttpError(400, 'the welcome does not match who is added');
      const welcome = added.length ? b64(b.welcome, 900_000) : null;
      d.tx(() => {
        step(null); for (const u of removed) { run('UPDATE room_people SET holds = 0, renew = 0 WHERE room_id = ? AND user_id = ?', id, u); run('DELETE FROM room_welcomes WHERE room_id = ? AND device_id IN (SELECT id FROM devices WHERE user_id = ?)', id, u); }
        if (removed.includes(user.id)) enter(id, user.id); // they took their own lost devices out and stay in with this one
        for (const u of added) enter(id, u); for (const x of to) run('INSERT INTO room_welcomes (room_id, device_id, data, created_at) VALUES (?,?,?,?)', id, x!.id, welcome, now());
      });
      told(r); for (const u of added) d.notify(u, { type: 'mls.welcome', communityId: r.community_id }); return [200, { epoch: r.epoch + 1 }];
    },
  };
}
