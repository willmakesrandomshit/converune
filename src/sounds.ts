// The soundboard: short sounds a rune can play in a call.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { HttpError, now, readBody, sniffAudio } from './lib.ts';
import { UUID as ID, type Deps, type Reply } from './deps.ts';
interface More { requireRole(cid: string, uid: string, min: 'member' | 'admin' | 'owner'): void; assertCommunity(cid: string): void; /** Members, and members of runes that borrowed it. */ maySee(item: string, home: string, uid: string): boolean }
export function createSounds(d: Deps & More) {
  const { one, all, run, lim, requirePerm, audit, requireRole, assertCommunity, maySee, announce: broadcast } = d;
  return {
    async handle(req: IncomingMessage, method: string, path: string, url: URL, user: { id: string }): Promise<Reply> {
      let r = null as RegExpMatchArray | null;
      const m = (re: string) => (r = path.match(new RegExp('^' + re + '$')));
      if (method === 'GET' && m(`/communities/${ID}/sounds`)) {
        requireRole(r![1], user.id, 'member'); assertCommunity(r![1]);
        return [200, { sounds: all('SELECT id, name FROM sounds WHERE community_id = ? ORDER BY name', r![1]) }];
      }
      if (method === 'POST' && m(`/communities/${ID}/sounds`)) {
        requirePerm(r![1], user.id, 'manage_sounds'); assertCommunity(r![1]); lim(`snd:${user.id}`, 20, 60_000);
        const name = url.searchParams.get('name') ?? '';
        if (!/^[A-Za-z0-9_]{2,32}$/.test(name)) throw new HttpError(400, 'sound names are 2 to 32 letters, numbers or underscores');
        const buf = await readBody(req, 200 * 1024), mime = sniffAudio(buf);
        if (!mime) throw new HttpError(415, 'sounds must be MP3, OGG, WAV or WebM audio up to 200 KB');
        if (one('SELECT COUNT(*) AS n FROM sounds WHERE community_id = ?', r![1]).n >= 48) throw new HttpError(400, 'a rune can have at most 48 sounds');
        if (one('SELECT 1 FROM sounds WHERE community_id = ? AND name = ?', r![1], name)) throw new HttpError(409, 'a sound with that name already exists');
        const id = randomUUID();
        run('INSERT INTO sounds (id, community_id, name, mime, data, created_by, created_at) VALUES (?,?,?,?,?,?,?)', id, r![1], name, mime, buf, user.id, now());
        audit(r![1], user.id, 'sound.add', id, name); broadcast(r![1], { type: 'sounds', communityId: r![1] });
        return [201, { id, name }];
      }
      if (method === 'DELETE' && m(`/sounds/${ID}`)) {
        const x = one('SELECT community_id, name FROM sounds WHERE id = ?', r![1]); if (!x) throw new HttpError(404, 'not found');
        requirePerm(x.community_id, user.id, 'manage_sounds'); run('DELETE FROM sounds WHERE id = ?', r![1]); audit(x.community_id, user.id, 'sound.remove', r![1], x.name);
        broadcast(x.community_id, { type: 'sounds', communityId: x.community_id }); return [200, { ok: true }];
      }
      if (method === 'GET' && m(`/sounds/${ID}`)) {
        const x = one('SELECT community_id, mime, data FROM sounds WHERE id = ?', r![1]);
        if (!x || !maySee(r![1], x.community_id, user.id)) throw new HttpError(404, 'not found');
        return { raw: true, status: 200, headers: { 'content-type': x.mime, 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' }, body: Buffer.from(x.data) };
      }
      return null;
    },
  };
}
