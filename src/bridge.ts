// Connects one channel here with one Discord channel, through a bot the operator runs next to this server (WilBot).
// Both sides opt in: somebody who manages the channel here makes a code, somebody who manages the Discord server enters it there.
// The bot proves itself with a secret file only this machine can read, and /bridge/* answers to this machine only.
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { HttpError, now, sha } from './lib.ts';

const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
export function createBridge(d: { one: any; all: any; run: any; tx: any; str: any; jbody: any; lim: any; secretFile: string; audit: any; announce: (communityId: string) => void }) {
  const codes = new Map<string, { channel: string; by: string; until: number }>(), waiting = new Set<() => void>();
  const secretOk = (given: string) => {
    let real = ''; try { real = readFileSync(d.secretFile, 'utf8').trim(); } catch { return false; }
    return real.length >= 32 && timingSafeEqual(Buffer.from(sha(given)), Buffer.from(sha(real)));
  };
  const available = () => { try { return readFileSync(d.secretFile, 'utf8').trim().length >= 32; } catch { return false; } };
  const bridgeOf = (channel: string) => d.one('SELECT * FROM bridges WHERE channel_id = ?', channel);
  const shape = (b: any) => b && { guild: b.guild_name, channel: b.discord_name, since: b.created_at };
  return {
    available,
    /** A message came, changed or went: let the bot's open request answer. */
    wake() { for (const f of [...waiting]) f(); },
    isBot: (uid: string) => !!d.one('SELECT 1 FROM bridges WHERE bot_user_id = ?', uid),
    /** "bridge:<secret>:<discord channel>" acts as that bridge's own account, and as nobody else. */
    user(token: string) {
      const [, secret, channel] = token.split(':'); if (!secret || !channel || !secretOk(secret)) return undefined;
      return d.one('SELECT u.id, u.username, 0 AS is_admin, 1 AS is_bot, ? AS token_hash FROM bridges b JOIN users u ON u.id = b.bot_user_id WHERE b.discord_channel = ?', 'bridge', channel);
    },
    async owner(method: string, channel: { id: string; community_id: string; kind: string; e2ee: number }, uid: string) {
      if (method === 'GET') return [200, { available: available(), bridge: shape(bridgeOf(channel.id)) ?? null }] as const;
      if (method === 'DELETE') { const b = bridgeOf(channel.id); if (b) { this.remove(b); d.audit(channel.community_id, uid, 'bridge.remove', channel.id, b.discord_name); } return [200, { ok: true }] as const; }
      if (!available()) throw new HttpError(400, 'this server has no Discord bridge');
      if (channel.e2ee) throw new HttpError(400, 'encrypted communities cannot be bridged: the server cannot read them');
      if (channel.kind !== 'text') throw new HttpError(400, 'only text channels can be bridged');
      if (bridgeOf(channel.id)) throw new HttpError(409, 'this channel is already connected');
      d.lim(`bridge:${uid}`, 10, 3600_000);
      for (const [k, c] of codes) if (c.until < now() || c.channel === channel.id) codes.delete(k);
      const code = [...randomBytes(8)].map((b) => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('');
      codes.set(code, { channel: channel.id, by: uid, until: now() + 15 * 60_000 });
      return [201, { code, minutes: 15 }] as const;
    },
    remove(b: any) { d.tx(() => { d.run('DELETE FROM bridges WHERE id = ?', b.id); d.run('DELETE FROM members WHERE user_id = ?', b.bot_user_id); }); d.announce(b.community_id); this.wake(); },
    async bot(req: IncomingMessage, method: string, path: string, url: URL, auth: string | undefined, ip: string) {
      if (!LOCAL.has(ip) || !auth || !secretOk(auth)) throw new HttpError(404, 'not found');
      if (method === 'POST' && path === '/bridge/link') {
        const b = await d.jbody(req), code = codes.get(String(b.code ?? '').trim().toUpperCase());
        if (!code || code.until < now()) throw new HttpError(404, 'That code is wrong or has run out. Make a new one in Converune');
        const ch = d.one("SELECT ch.id, ch.name, ch.community_id, c.name AS community FROM channels ch JOIN communities c ON c.id = ch.community_id WHERE ch.id = ? AND ch.kind = 'text' AND c.e2ee = 0", code.channel);
        if (!ch || bridgeOf(ch.id)) throw new HttpError(409, 'that channel cannot be connected');
        const discord = d.str(b.channelId, 5, 25, 'channel'), guild = d.str(b.guildName, 1, 100, 'server name'), name = d.str(b.channelName, 1, 100, 'channel name');
        if (d.one('SELECT 1 FROM bridges WHERE discord_channel = ?', discord)) throw new HttpError(409, 'This Discord channel is already connected');
        codes.delete(String(b.code).trim().toUpperCase());
        const bot = randomUUID();
        d.tx(() => {
          d.run("INSERT INTO users (id, username, pw_hash, created_at, is_bot, owner_user_id) VALUES (?,?,'x',?,1,?)", bot, 'discord_' + randomBytes(3).toString('hex'), now(), code.by);
          d.run("INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?,?,'member',?)", ch.community_id, bot, now());
          d.run('INSERT INTO bridges (id, community_id, channel_id, discord_channel, guild_name, discord_name, bot_user_id, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)', randomUUID(), ch.community_id, ch.id, discord, guild, name, bot, code.by, now());
          // The bridge can post where it was invited, even if the channel is closed to members.
          d.run('INSERT OR REPLACE INTO channel_overrides (channel_id, role_id, view, send) SELECT ?, ?, 1, 1 WHERE EXISTS (SELECT 1 FROM channel_overrides WHERE channel_id = ?)', ch.id, 'user:' + bot, ch.id);
        });
        d.audit(ch.community_id, code.by, 'bridge.add', ch.id, `${guild} #${name}`); d.announce(ch.community_id);
        return [201, { community: ch.community, channel: ch.name, channelId: ch.id }] as const;
      }
      if (method === 'POST' && path === '/bridge/unlink') { const b = d.one('SELECT * FROM bridges WHERE discord_channel = ?', String((await d.jbody(req)).channelId)); if (!b) throw new HttpError(404, 'not connected'); this.remove(b); return [200, { ok: true }] as const; }
      if (method === 'GET' && path === '/bridge/events') {
        const read = () => ({
          links: d.all('SELECT b.discord_channel AS discord, b.channel_id AS channel, c.name AS community, ch.name AS name FROM bridges b JOIN channels ch ON ch.id = b.channel_id JOIN communities c ON c.id = b.community_id'),
          rows: d.all(`SELECT m.id, m.rev, m.content, m.deleted, m.poll, m.created_at, b.discord_channel, u.username, u.display_name, (u.pw_unset AND u.email IS NULL AND NOT EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id)) AS guest, mem.nickname, r.content AS reply_text, ru.username AS reply_name, r.via AS reply_via FROM messages m JOIN bridges b ON b.channel_id = m.channel_id JOIN users u ON u.id = m.author_id
            LEFT JOIN members mem ON mem.community_id = b.community_id AND mem.user_id = m.author_id LEFT JOIN messages r ON r.id = m.reply_to LEFT JOIN users ru ON ru.id = r.author_id
            WHERE m.rev > ? AND m.author_id != b.bot_user_id AND m.created_at >= b.created_at ORDER BY m.rev LIMIT 50`, after) });
        const top = d.one("SELECT v FROM meta WHERE k = 'rev'")!.v, asked = url.searchParams.get('after'), after = asked === null ? top : Number(asked) || 0, known = url.searchParams.get('links');
        let out = read(); const mark = (o: any) => sha(JSON.stringify(o.links)).slice(0, 12);
        if (!out.rows.length && known === mark(out)) {
          await new Promise<void>((done) => { const end = () => { waiting.delete(end); clearTimeout(t); req.socket.off('close', end); done(); }, t = setTimeout(end, 25_000); waiting.add(end); req.socket.once('close', end); });
          out = read();
        }
        return [200, { cursor: out.rows.at(-1)?.rev ?? Math.max(after, asked === null ? top : after), mark: mark(out), links: out.links, messages: out.rows.map((m: any) => ({
          id: m.id, discord: m.discord_channel, name: m.nickname || m.display_name || m.username, deleted: !!m.deleted, content: m.content,
          // Guests have no account to lose, so their links stay on this side.
          held: !!m.guest && /https?:\/\/|www\.|discord\.gg/i.test(m.content), reply: m.reply_text != null ? { name: m.reply_via ? JSON.parse(m.reply_via).name : m.reply_name, text: String(m.reply_text).slice(0, 80) } : null,
          files: m.deleted ? [] : d.all('SELECT id, name, mime, size FROM attachments WHERE message_id = ?', m.id) })) }] as const;
      }
      throw new HttpError(404, 'not found');
    },
  };
}
