import { brotliCompress, constants as zlib, gzip } from 'node:zlib';
import { crude } from './names.ts';
import { offsiteCopy, outdated } from './backup-tools.ts';
import { createServer } from 'node:http';
import { pictureRelay } from './pictures.ts';
import type { IncomingMessage, ServerResponse, Server } from 'node:http';
import { access, readFile, writeFile, rm, stat, statfs } from 'node:fs/promises';
import { constants, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { fetchImage, fetchPreview } from './preview.ts';
import { normalise, readAutomod, violation } from './automod.ts';
import { createOauth } from './oauth.ts';
import { decide, type Override } from './access.ts';
import type { Deps } from './deps.ts';
import { createGuides } from './guides.ts';
import { createEvents } from './events.ts';
import { createCatchup } from './catchup.ts';
import { createInspector, type Who, type Access } from './inspector.ts';
import { createRooms } from './rooms.ts';
import { createBulk } from './bulk.ts';
import { passwordFile, readStatus } from './offsite.ts';
import { makeVapid, vapidHeaders, type Vapid, readWants, worthTelling } from './push.ts';
import { HttpError, Limiter, clientIp, network, hashPassword, newRecoveryCode, newTotpSecret, now, readBody, sha, isM4a, isMp4, isMedia, sniffAudio, sniffDoc, sniffImage, totpVerify, verifyPassword } from './lib.ts';
import { initDb } from './schema.ts';

const RANK: Record<string, number> = { member: 1, admin: 2, owner: 3 };
const VERIFY_AGE = 3 * 86400_000, VERIFY_AGAIN = 14 * 86400_000;
const RESERVED = new Set(['admin', 'administrator', 'root', 'system', 'support', 'moderator', 'mod', 'converune', 'concord', 'staff', 'official', 'security', 'abuse', 'everyone', 'here', 'null', 'undefined']);
const ID = '([\\w-]+)';
const VOICE_CAP = 8;
const MAX_UPLOAD = 25 * 1024 * 1024, BIG_UPLOAD = 90 * 1024 * 1024; // the front door refuses anything over 100 MB
const USER_QUOTA = 500 * 1024 * 1024, BIG_QUOTA = 1024 * 1024 * 1024;
const THREADS_LISTED = 200, THREADS_MAX = 10_000; // for each rune
const DISK_SPARE = 10 * 1024 * 1024 * 1024;
const KEEP_FREE = 15 * 1024 ** 3; // uploads stop before the server's disk is full
const DAY = 24 * 3600_000, SESSION_TTL = 30 * DAY, GUEST_TTL = 365 * DAY; // since the last visit. A guest has no other way back in, so theirs lasts much longer

import {passkeys} from './passkeys.ts';
import { createBridge } from './bridge.ts';
import { createSignin, type Mail } from './signin.ts';
import { GRANTABLE, OG_PEOPLE, PHASES, withBadge, COMMUNITY_BADGES, PARTNER } from './badges.ts';
import { createFront } from './front.ts';
import { createForum } from './forum.ts';
import { createPapers } from './papers.ts';
import { createRoles, PERMS } from './roles.ts';
import { createLibrary } from './library.ts';
import { createShelf } from './shelf.ts';
import { RELICS, FROSTFALL_ENDS, EMBER_FRIENDS } from './relics.ts';
import { fetchTemplate, layoutFrom, templateCode, type Layout } from './discord.ts';
export interface AppOptions {
  /** Only for tests: the app version to announce. */ build?: string;
  postgresUploads?: boolean;
  passkeyOrigin?: string;
  media?: import('./sfu.ts').MediaOptions;
  dbPath?: string; port?: number; host?: string; publicDir?: string; dataDir?: string; backupDir?: string; offsiteDir?: string; offsitePassphrase?: string;
  basePath?: string; legacyBasePath?: string; /** Where people reach this, as `https://chat.example.com`. Needed for movedFrom. */ publicUrl?: string; /** The full address it used to have. Pages forward, bots keep working, browsers bring their sign-in along. */ movedFrom?: string; trustProxy?: boolean; rateLimit?: boolean; registration?: 'open' | 'closed';
  registerPerHour?: number; iceServers?: unknown[]; allowPrivateFetch?: boolean; gifKey?: string; gifBase?: string; discordBase?: string; sendMail?: (m: Mail) => Promise<void>; signinBase?: string; turnBase?: string; /** Gigabytes a month after which the relay rests. */ turnCapGb?: number; /** Gigabytes of camera and screen a month passed on by this server; 0 turns it off. */ pictureCapGb?: number; /** How often relay use is counted. */ turnTick?: number; voiceGrace?: number; /** Asks everybody's age, protects under-18s and turns messages from strangers into requests. Always on for real servers (main.ts); tests about other things leave it out. */ safety?: boolean; // tests only: lets link previews and push endpoints target loopback
}
export interface App { server: Server; port: number; close(): Promise<void>; /** Run a scheduled-message sweep now (the server also does this every 10 s). */ deliverScheduled(): void; /** Close quiet threads now (also every 5 minutes). */ archiveQuietThreads(): void }

type Entry = { /** Only carries pictures. */ pictured?: boolean; ws: WebSocket; userId: string | null; tokenHash: string | null; ip: string; alive: boolean; voiceChannel: string | null; voiceCommunity: string | null; msgCount: number; frames?: number; /** On a phone whose screen shows something else. */ hidden?: boolean; /** Set while the connection is gone but the call is held for them. */ away?: NodeJS.Timeout; media: { camera: boolean; screen: boolean; muted: boolean; deaf: boolean } };
type Raw = { raw: true; status: number; headers: Record<string, string>; body: Buffer | string };

// Starting layouts for a new community. Each section becomes a category (or uncategorised channels when it has none);
// the first channel listed is the one the creator lands in.
type ChannelKind = 'text' | 'voice' | 'announce' | 'stage' | 'forum';
export const COMMUNITY_TEMPLATES: { id: string; name: string; description: string; sections: { category: string | null; channels: [string, ChannelKind][] }[] }[] = [
  { id: 'friends', name: 'Friends', description: 'A small place to talk and hang out.', sections: [
    { category: null, channels: [['general', 'text'], ['photos', 'text'], ['plans', 'text']] },
    { category: 'Voice', channels: [['hangout', 'voice']] }] },
  { id: 'gaming', name: 'Gaming', description: 'Squads, clips and voice rooms for playing together.', sections: [
    { category: 'Info', channels: [['announcements', 'announce'], ['rules', 'text']] },
    { category: 'Chat', channels: [['general', 'text'], ['clips-and-screenshots', 'text'], ['looking-for-group', 'text']] },
    { category: 'Voice', channels: [['lobby', 'voice'], ['squad-1', 'voice'], ['squad-2', 'voice']] }] },
  { id: 'study', name: 'Study group', description: 'Questions, resources and quiet rooms to work in.', sections: [
    { category: 'Start here', channels: [['welcome', 'announce'], ['resources', 'text']] },
    { category: 'Study', channels: [['general', 'text'], ['questions', 'forum'], ['homework-help', 'text']] },
    { category: 'Rooms', channels: [['focus-room', 'voice'], ['group-study', 'voice']] }] },
  { id: 'club', name: 'Club or creators', description: 'Announcements, a forum for ideas, events on a stage.', sections: [
    { category: 'Start here', channels: [['announcements', 'announce'], ['introductions', 'text']] },
    { category: 'Community', channels: [['general', 'text'], ['ideas', 'forum'], ['show-and-tell', 'text']] },
    { category: 'Live', channels: [['events', 'stage'], ['lounge', 'voice']] }] },
];

/** "Best Memes!!" becomes best-memes. Letters of every language and emoji stay. */
export function channelName(raw: unknown) {
  const name = String(raw ?? '').normalize('NFC').trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f_-]+/gu, '-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '').replace(/^\p{M}+/u, '');
  if (!/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(name) || name.length > 64) throw new HttpError(400, 'A channel name needs 1 to 64 letters, numbers or emoji');
  return name;
}

/** A template as its new owner changed it. A channel that comes from the template keeps its type, topic and rules about who may see it. */
export function ownLayout(v: any, from: Layout['sections']): Layout['sections'] {
  const list = Array.isArray(v?.sections) ? v.sections : [], used = new Set<string>(); let n = 0;
  if (!list.length || list.length > 60) throw new HttpError(400, 'keep at least one channel');
  return list.map((s: any) => {
    const channels = Array.isArray(s?.channels) ? s.channels : [], category = s?.category ? String(s.category).trim().slice(0, 64) : null; n += channels.length;
    if (!channels.length || n > 250) throw new HttpError(400, n > 250 ? 'too many channels' : 'every category needs a channel');
    return { category: category || null, channels: channels.map((c: any) => {
      const at = typeof c?.from === 'string' ? /^(\d{1,3})\.(\d{1,3})$/.exec(c.from) : null, old = at && from[+at[1]]?.channels[+at[2]];
      if (c?.from !== undefined && (!old || used.has(c.from))) throw new HttpError(400, 'unknown channel in the template'); if (old) { used.add(c.from); return [channelName(c.name), old[1], old[2]]; }
      if (!['text', 'voice', 'announce', 'stage', 'forum'].includes(c?.kind)) throw new HttpError(400, 'unknown channel type'); return [channelName(c.name), c.kind];
    }) };
  });
}

export async function createApp(opts: AppOptions = {}): Promise<App> {
  const stageCap = opts.media ? Math.min(25,Math.max(VOICE_CAP,Math.floor(opts.media.stageCap || VOICE_CAP))) : VOICE_CAP;
  const db = new DatabaseSync(opts.dbPath ?? ':memory:');
  initDb(db);
  const blobs = opts.postgresUploads ? await (await import('./uploads.ts')).postgresUploads(db) : null;
  if (!blobs && db.prepare("SELECT 1 FROM attachments WHERE backend='postgres' LIMIT 1").get()) {
    db.close(); throw Error('Existing uploads require UPLOAD_BACKEND=postgres');
  }
  const keys = opts.passkeyOrigin ? passkeys(db,opts.passkeyOrigin) : null;
  const base = (opts.basePath ?? '').replace(/\/+$/, '');
  const legacy = (opts.legacyBasePath ?? '').replace(/\/+$/, ''); // pre-rename URL prefix, redirected to the new one
  const movedFrom = opts.movedFrom?.replace(/\/+$/, ''), publicUrl = opts.publicUrl?.replace(/\/+$/, ''), oldBase = movedFrom ? new URL(movedFrom).pathname.replace(/\/+$/, '') : '';
  if (movedFrom && (!publicUrl || !oldBase || base)) throw new Error('movedFrom needs publicUrl, a path of its own and an empty basePath');
  const trustProxy = !!opts.trustProxy;
  const allowPrivateFetch = !!opts.allowPrivateFetch;
  const limited = opts.rateLimit !== false;
  const registration = opts.registration ?? 'open';
  const regPerHour = opts.registerPerHour ?? 15; // a school or a phone network looks like one person: a class that joins together has to fit (guests get four times this)
  const publicDir = opts.publicDir ?? join(import.meta.dirname, '..', 'public');
  const ownTmp = !opts.dataDir;
  const dataDir = opts.dataDir ?? mkdtempSync(join(tmpdir(), 'converune-data-'));
  const uploadDir = join(dataDir, 'uploads');
  mkdirSync(uploadDir, { recursive: true });
  const iceServers = opts.iceServers ?? [{ urls: 'stun:stun.cloudflare.com:3478' }];
  const limiter = new Limiter();

  const one = <T = any>(sql: string, ...p: any[]) => db.prepare(sql).get(...p) as T | undefined;
  const all = <T = any>(sql: string, ...p: any[]) => db.prepare(sql).all(...p) as T[];
  const run = (sql: string, ...p: any[]) => db.prepare(sql).run(...p);
  const tx = <T>(fn: () => T): T => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const nextRev = () => one<{ v: number }>("UPDATE meta SET v = v + 1 WHERE k = 'rev' RETURNING v")!.v;
  const audit = (cid: string | null, actor: string, action: string, target?: string, detail?: string) =>
    run('INSERT INTO audit_log (community_id, actor_id, action, target, detail, created_at) VALUES (?,?,?,?,?,?)', cid, actor, action, target ?? null, detail ?? null, now());
  const lim = (key: string, max: number, windowMs: number) => { if (limited) limiter.check(key, max, windowMs); };

  const isVoice = (k: string) => k === 'voice' || k === 'stage';
  const role = (cid: string, uid: string) => one<{ role: string }>('SELECT role FROM members WHERE community_id = ? AND user_id = ?', cid, uid)?.role;
  const commKind = (cid: string) => one<{ kind: string }>('SELECT kind FROM communities WHERE id = ?', cid)?.kind;
  function requireRole(cid: string, uid: string, min: 'member' | 'admin' | 'owner') {
    const r = role(cid, uid);
    if (!r) throw new HttpError(404, 'not found'); // never reveal existence to non-members
    if (RANK[r] < RANK[min]) throw new HttpError(403, 'insufficient permissions');
    return r;
  }
  // ---- custom roles, permissions and per-channel overrides ----
  /** A still picture stays small; a moving one (GIF or WebP) gets the room it needs. */
  async function profilePicture(req: IncomingMessage, kind: string) {
    const still = kind === 'avatar' ? 512 * 1024 : 1024 * 1024, moving = kind === 'avatar' ? 4 * 1024 * 1024 : 8 * 1024 * 1024;
    const buf = await readBody(req, moving), mime = sniffImage(buf);
    if (!mime) throw new HttpError(415, 'image must be PNG, JPEG, GIF or WebP');
    if (buf.length > still && mime !== 'image/gif' && mime !== 'image/webp') throw new HttpError(413, 'That picture is too big');
    return { buf, mime };
  }
  /** An emoji or sound may be taken to another rune by somebody who is in the rune it belongs to. */
  const borrow = (itemId: string, to: string, uid: string) => {
    const x = one<{ community_id: string }>('SELECT community_id FROM emojis WHERE id = ? UNION SELECT community_id FROM sounds WHERE id = ?', itemId, itemId);
    if (x && x.community_id !== to && role(x.community_id, uid)) run('INSERT OR IGNORE INTO borrowed (item_id, community_id) VALUES (?,?)', itemId, to);
  };
  /** You are in its rune, or somebody brought it to a place you are in. */
  const maySee = (itemId: string, home: string, uid: string) => !!role(home, uid) || !!one('SELECT 1 FROM borrowed b JOIN members m ON m.community_id = b.community_id AND m.user_id = ? WHERE b.item_id = ?', uid, itemId);
  const roleIdsOf = (cid: string, uid: string) => all<{ role_id: string }>('SELECT role_id FROM member_roles WHERE community_id = ? AND user_id = ?', cid, uid).map((x) => x.role_id);
  function can(cid: string, uid: string, perm: string) {
    const r = role(cid, uid); if (!r) return false; if (r !== 'member') return true;
    return all<{ perms: string }>('SELECT r.perms FROM roles r JOIN member_roles mr ON mr.role_id = r.id WHERE mr.community_id = ? AND mr.user_id = ?', cid, uid).some((x) => x.perms.split(',').includes(perm));
  }
  function checkRank(cid:string, actor:string, target:string) {
    if (role(cid,actor)!=='member') return;
    const highest = (uid:string) => one<{rank:number}>('SELECT MIN(r.position) AS rank FROM roles r JOIN member_roles m ON m.role_id=r.id WHERE m.user_id=? AND r.community_id=?',uid,cid)?.rank ?? Infinity;
    if (highest(actor)>=highest(target)) throw new HttpError(403,'cannot moderate a member of equal or higher rank');
  }
  function checkJoin(cid:string) {
    const rules = one<any>('SELECT join_limit,paused_until FROM communities WHERE id=?',cid);
    if (rules.paused_until > now()) throw new HttpError(403,'new members temporarily paused');
    if (rules.join_limit && one<any>('SELECT COUNT(*) AS n FROM members WHERE community_id=? AND joined_at>? AND role=?',cid,now()-60000,'member').n >= rules.join_limit)
      throw new HttpError(429,'rune join limit reached, try again later');
  }
  // Verification level: 1 = the account must be 5 minutes old, 2 = also 10 minutes in this community. Admins, bots and anyone given a role by an admin are exempt; roles people pick themselves do not count.
  function checkVerified(cid: string, uid: string) {
    const level = one<{ verification: number }>("SELECT verification FROM communities WHERE id = ? AND kind = 'community'", cid)?.verification ?? 0;
    if (!level || role(cid, uid) !== 'member' || one('SELECT 1 FROM member_roles mr JOIN roles r ON r.id = mr.role_id WHERE mr.community_id = ? AND mr.user_id = ? AND r.self_assign = 0', cid, uid)) return;
    const x = one<any>('SELECT u.created_at, u.is_bot, m.joined_at FROM users u JOIN members m ON m.user_id = u.id AND m.community_id = ? WHERE u.id = ?', cid, uid);
    if (!x || x.is_bot) return;
    const wait = Math.max(x.created_at + 5 * 60_000, level > 1 ? x.joined_at + 10 * 60_000 : 0) - now();
    if (wait > 0) throw new HttpError(403, `this rune asks new people to wait before posting: ${Math.ceil(wait / 60_000)} min left`);
  }
  // like requireRole(…, 'admin') but also satisfied by a custom role holding the permission; returns an effective role for rank checks
  function requirePerm(cid: string, uid: string, perm: string) {
    const r = role(cid, uid); if (!r) throw new HttpError(404, 'not found');
    if (r !== 'member') return r;
    if (!can(cid, uid, perm)) throw new HttpError(403, 'insufficient permissions');
    return 'admin';
  }
  // channel access: owners/admins always pass. Otherwise start from the @everyone override, then any of your roles allowing wins, else any denying loses.
  // ---------- keeping people safe ----------
  const safety = !!opts.safety, pair = (a: string, b: string) => (a < b ? [a, b] : [b, a]);
  /** Under 18, or not asked yet. Never told to anyone else, not even through an error message. */
  const young = (uid: string) => { const u = one<any>('SELECT minor_until AS t, is_bot FROM users WHERE id = ?', uid); return !!u && !u.is_bot && (u.t === null ? safety : u.t > now()); };
  const friends = (a: string, b: string) => !!one("SELECT 1 FROM friendships WHERE user_a = ? AND user_b = ? AND status = 'accepted'", ...pair(a, b));
  const restricted = (chId: string) => !!one('SELECT 1 FROM channels c LEFT JOIN channels p ON p.id = c.parent_channel_id WHERE c.id = ? AND (c.nsfw = 1 OR p.nsfw = 1)', chId);
  const isGuest = (uid: string) => !!one('SELECT 1 FROM users u WHERE id = ? AND pw_unset = 1 AND email IS NULL AND NOT EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id)', uid);
  /** People who really have something in common: a private community, not one that anybody can walk into. */
  const together = (a: string, b: string) => !!one("SELECT 1 FROM members x JOIN members y ON y.community_id = x.community_id JOIN communities c ON c.id = x.community_id WHERE x.user_id = ? AND y.user_id = ? AND c.kind = 'community' AND c.public = 0 AND c.id != ? LIMIT 1", a, b, officialId() ?? '');
  /** How a new conversation arrives: null opens it, 'pending' is a request, 'hidden' is never shown. The sender always sees the same thing. */
  const arrival = (from: string, to: string) => {
    if (friends(from, to)) return null; const s = one<any>('SELECT screen_dms AS s FROM users WHERE id = ?', to)?.s;
    return young(to) || s === 2 ? 'hidden' : safety || s === 1 ? 'pending' : null;
  };
  const mayReachOut = (u: any, to: string[]) => {
    const strangers = to.filter((i) => !friends(u.id, i)); if (!strangers.length) return;
    if (one<any>('SELECT held FROM users WHERE id = ?', u.id)?.held) throw new HttpError(403, 'You cannot start new conversations right now');
    if (!safety) return;
    if (isGuest(u.id)) throw new HttpError(403, 'Guests can only message friends. Keep your account first by setting a password', { guest: true });
    if (young(u.id)) throw new HttpError(403, 'You can message people once you are friends. Send them a friend request');
  };
  /** Someone in this direct conversation has not said yes. */
  const waitingFor = (cid: string, uid: string) => !!one("SELECT 1 FROM members m JOIN communities c ON c.id = m.community_id WHERE m.community_id = ? AND m.user_id != ? AND m.request_state IS NOT NULL AND c.kind = 'dm'", cid, uid);
  const NOT_YET = 'Wait until they accept your message request';
  // Who is asking, or who we are asking about: a real member, or somebody imagined with certain roles. Both go through the same rule.
  const member = (cid: string, uid: string): Who => ({ uid, rank: role(cid, uid), roles: () => new Set(roleIdsOf(cid, uid)), young: () => young(uid) });
  /** Everything about a channel that decides who gets in, read once however many people are asked about. A thread stands behind its channel. */
  interface Door { id: string; aged: boolean; archived: boolean; rules: Override[]; above: Door | null }
  function doorOf(id: string, planned?: Map<string, Override[]>): Door {
    const c = one<any>('SELECT nsfw, archived, parent_channel_id AS p FROM channels WHERE id = ?', id), above = c?.p ? doorOf(c.p, planned) : null;
    return { id, aged: !!c?.nsfw || !!above?.aged, archived: !!c?.archived, above, rules: planned?.get(id) ?? all<Override>('SELECT role_id, view, send FROM channel_overrides WHERE channel_id = ?', id) };
  }
  function through(d: Door, who: Who, what: 'view' | 'send'): Access {
    if (d.aged && who.young()) return { ok: false, why: 'age', channelId: d.id };
    if (what === 'send' && d.archived) return { ok: false, why: 'archived', channelId: d.id };
    if (!who.rank) return { ok: false, why: 'outside', channelId: d.id }; if (who.rank !== 'member') return { ok: true, why: 'admin', channelId: d.id };
    const above = d.above && through(d.above, who, what); if (above && !above.ok) return above;
    if (!d.rules.length) return above ?? { ok: true, why: 'open', channelId: d.id };
    const x = decide(d.rules, who.uid, who.roles(), what); return x.source === 'open' && above ? above : { ok: x.ok, why: x.source, roleId: x.roleId, channelId: d.id };
  }
  const accessTo = (ch: { id: string; community_id: string }, who: Who, what: 'view' | 'send', planned?: Map<string, Override[]>) => through(doorOf(ch.id, planned), who, what);
  const chanAccess = (ch: { id: string; community_id: string }, uid: string, what: 'view' | 'send') => accessTo(ch, member(ch.community_id, uid), what).ok;
  function readRules(cid: string, list: unknown): Override[] {
    if (!Array.isArray(list) || list.length > 150) throw new HttpError(400, 'invalid overrides');
    const valid = new Set(['everyone', ...all<{ id: string }>('SELECT id FROM roles WHERE community_id = ?', cid).map((x) => x.id), ...all<{ user_id: string }>('SELECT user_id FROM members WHERE community_id = ?', cid).map((x) => 'user:' + x.user_id)]);
    const clean = list.map((o: any) => ({ role_id: String(o?.roleId), view: Number(o?.view) || 0, send: Number(o?.send) || 0 }));
    if (clean.some((o) => !valid.has(o.role_id) || ![-1, 0, 1].includes(o.view) || ![-1, 0, 1].includes(o.send))) throw new HttpError(400, 'invalid overrides');
    return clean;
  }
  const assertCommunity = (cid: string) => { if (commKind(cid) !== 'community') throw new HttpError(400, 'not supported for direct conversations'); };
  const blocked = (a: string, b: string) => !!one('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)', a, b, b, a);
  function channelFor(chId: string, uid: string) {
    const ch = one<{ id: string; community_id: string; kind: string }>('SELECT id, community_id, kind FROM channels WHERE id = ?', chId);
    if (!ch || !role(ch.community_id, uid) || !chanAccess(ch, uid, 'view')) throw new HttpError(404, 'not found');
    return ch;
  }
  const str = (v: unknown, min: number, max: number, what: string) => {
    if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw new HttpError(400, `invalid ${what}`);
    return v.trim();
  };
  const validName = (v: unknown) => {
    const n = str(v, 3, 32, 'username');
    if (!/^[A-Za-z0-9_]+$/.test(n)) throw new HttpError(400, 'invalid username (letters, numbers, underscore)');
    return n;
  };
  const rmFile = (id: string) => { try { unlinkSync(join(uploadDir, id)); } catch { /* already gone */ } };

  // ---------- realtime ----------
  const sockets = new Set<Entry>();
  const online = new Map<string, number>();
  const voice = new Map<string, Map<string, Entry>>();
  const stage = new Map<string, { speakers: Set<string>; hands: Set<string> }>(); // stage channels: who may speak is tracked here, but the audio itself is peer-to-peer so it is honoured by compliant clients, not enforced by the server
  const send = (ws: WebSocket, o: unknown) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
  const hangUp = (c: Entry) => { if (c.away) { clearTimeout(c.away); c.away = undefined; voiceLeave(c); sockets.delete(c); } }; // someone who lost their connection and did not come back
  let closing = false;
  const dropSessionSockets = (tokenHash: string) => { for (const c of sockets) if (c.tokenHash === tokenHash) { hangUp(c); c.ws.close(4401, 'session revoked'); } };
  const dropUserSockets = (uid: string) => { for (const c of sockets) if (c.userId === uid) { hangUp(c); c.ws.close(4401, 'session revoked'); } };
  function broadcast(communityId: string, event: unknown) {
    if (String((event as any)?.type).startsWith('message.')) setImmediate(() => bridge.wake());
    const e = event as any, chId: string | null = e?.channelId ?? e?.message?.channelId ?? (typeof e?.type === 'string' && e.type.startsWith('channel.') ? e?.channel?.id : null) ?? null;
    const guarded = !!chId && !!one('SELECT 1 FROM channel_overrides WHERE channel_id = ? OR channel_id = (SELECT parent_channel_id FROM channels WHERE id = ?) LIMIT 1', chId, chId) || (!!chId && restricted(chId));
    // Membership (and channel access) is looked up afresh for every event, once for everybody, and the text is written once: this runs for each message.
    const inside = new Set(all<{ user_id: string }>('SELECT user_id FROM members WHERE community_id = ?', communityId).map((x) => x.user_id)), text = JSON.stringify(event);
    for (const c of sockets) if (c.userId && inside.has(c.userId) && c.ws.readyState === 1 && (!guarded || chanAccess({ id: chId!, community_id: communityId }, c.userId, 'view'))) c.ws.send(text);
  }
  const notifyUser = (uid: string, event: unknown) => { for (const c of sockets) if (c.userId === uid) send(c.ws, event); };
  const media = opts.media ? await (await import('./sfu.ts')).superviseMedia(opts.media,() => {
    for (const peer of sockets) if (peer.voiceChannel) {
      voiceLeave(peer);
      send(peer.ws,{type:'error',error:'Media server restarted. Rejoin the call when ready.'});
    }
  }) : null;
  const voiceUsers = (ch: string) => [...(voice.get(ch)?.keys() ?? [])];
  // who has a camera or screen share live in a voice channel
  const voiceMedia = (ch: string) => Object.fromEntries([...(voice.get(ch)?.entries() ?? [])].filter(([, e]) => e.media.camera || e.media.screen || e.media.muted || e.media.deaf).map(([id, e]) => [id, e.media]));
  function voiceLeave(c: Entry, moved = false) {
    media?.current?.leave(c);
    const ch = c.voiceChannel, comm = c.voiceCommunity;
    if (!ch) return;
    const room = voice.get(ch);
    if (room && room.get(c.userId!) === c) room.delete(c.userId!);
    { const st = stage.get(ch); if (st) { st.hands.delete(c.userId!); st.speakers.delete(c.userId!); if (!room?.size) stage.delete(ch); else for (const e of room) send(e[1].ws, { type: 'stage.state', channelId: ch, speakers: [...st.speakers], hands: [...st.hands] }); } }
    if (room && !room.size) voice.delete(ch);
    send(c.ws,{type:'voice.left',channelId:ch,...(moved ? { moved } : {})});
    c.voiceChannel = null; c.voiceCommunity = null; c.media = { camera: false, screen: false, muted: false, deaf: false };
    if (comm) broadcast(comm, { type: 'voice.state', channelId: ch, users: voiceUsers(ch), media: voiceMedia(ch) });
  }
  const voiceDropFromCommunity = (uid: string, cid: string) => { for (const c of sockets) if (c.userId === uid && c.voiceCommunity === cid) voiceLeave(c); };
  const shares = (a: string, b: string) => !!one('SELECT 1 FROM members x JOIN members y ON x.community_id = y.community_id WHERE x.user_id = ? AND y.user_id = ? LIMIT 1', a, b);
  function presence(uid: string, isOnline: boolean) {
    const row = one<{ status: string | null; presence: string }>('SELECT status, presence FROM users WHERE id = ?', uid);
    const status = row?.status ?? null, hidden = row?.presence === 'invisible';
    const mode = hidden ? 'online' : row?.presence ?? 'online';
    const near = new Set(all<{ id: string }>('SELECT DISTINCT y.user_id AS id FROM members x JOIN members y ON y.community_id = x.community_id WHERE x.user_id = ?', uid).map((x) => x.id)), text = JSON.stringify({ type: 'presence', userId: uid, online: isOnline && !hidden, status, mode });
    for (const c of sockets) if (c.userId && c.userId !== uid && near.has(c.userId) && c.ws.readyState === 1) c.ws.send(text);
  }

  const authUser = (token: string | undefined) => token?.startsWith('bridge:') ? bridge.user(token) as { id: string; username: string; is_admin: number; is_bot: number; token_hash: string } | undefined : token
    ? one<{ id: string; username: string; is_admin: number; is_bot: number; token_hash: string }>(
      `SELECT u.id, u.username, u.is_admin, u.is_bot, s.token_hash FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND (s.expires_at IS NULL OR s.expires_at > ?) AND u.suspended = 0 AND u.deleted_at IS NULL`, sha(token), now())
    : undefined;

  // ---------- data shaping ----------
  const badgeList = (b?: string | null) => (b ? b.split(',').filter(Boolean) : []);
  function msgOut(m: any) {
    const reactions: { emoji: string; users: string[]; super?: boolean }[] = [];
    for (const r of all<{ emoji: string; user_id: string; super: number }>('SELECT emoji, user_id, super FROM reactions WHERE message_id = ? ORDER BY rowid', m.id)) {
      const g = reactions.find((x) => x.emoji === r.emoji); if (g) { g.users.push(r.user_id); if (r.super) g.super = true; } else reactions.push({ emoji: r.emoji, users: [r.user_id], ...(r.super ? { super: true } : {}) });
    }
    const rp = m.reply_to ? one<any>("SELECT m.id, m.content, m.deleted, COALESCE(json_extract(m.via, '$.name'), u.username) AS username FROM messages m JOIN users u ON u.id = m.author_id WHERE m.id = ?", m.reply_to) : null;
    const au = one<{ username: string; is_bot: number; badges: string; relic_worn: string | null }>('SELECT username, is_bot, badges, relic_worn FROM users WHERE id = ?', m.author_id);
    return {
      poll: m.poll && !m.deleted ? JSON.parse(m.poll) : undefined,
      components: m.components ? JSON.parse(m.components) : undefined, thread: (() => { const t = one<any>("SELECT id FROM channels WHERE parent_message_id = ?", m.id); return t ? { id: t.id, count: one<any>('SELECT COUNT(*) AS n FROM messages WHERE channel_id = ? AND deleted = 0', t.id).n } : undefined; })(),
      id: m.id, via: m.via ? JSON.parse(m.via) : undefined, quiet: m.quiet || undefined, nonce: m.nonce ?? undefined, seq: m.seq, rev: m.rev, channelId: m.channel_id, authorId: m.author_id, author: au?.username, bot: !!au?.is_bot, badges: badgeList(au?.badges), relic: au?.relic_worn || null, pinned: !!one('SELECT 1 FROM pins WHERE message_id = ?', m.id),
      content: m.deleted ? '' : m.content, e2ee: m.ciphertext != null, epoch: m.epoch ?? undefined, ciphertext: m.ciphertext && !m.deleted ? Buffer.from(m.ciphertext).toString('base64') : undefined, createdAt: m.created_at, editedAt: m.edited_at, deleted: !!m.deleted,
      crosspost: m.crosspost ? JSON.parse(m.crosspost) : undefined, forward: m.forward && !m.deleted ? JSON.parse(m.forward) : undefined,
      replyTo: rp ? { id: rp.id, author: rp.username, snippet: rp.deleted ? '' : String(rp.content).replace(/<s?(:\w{2,32}:)[0-9a-f-]{36}>/g, '$1').slice(0, 120) } : null,
      reactions: m.deleted ? [] : reactions,
      attachments: m.deleted ? [] : all<any>('SELECT id, name, mime, size, w, h FROM attachments WHERE message_id = ?', m.id).map(({ w, h, ...a }) => (w && h ? { ...a, w, h } : a)),
    };
  }
  const msgById = (id: string) => msgOut(one('SELECT * FROM messages WHERE id = ?', id));
  const maxSeq = (chId: string) => one<{ s: number }>('SELECT COALESCE(MAX(seq), 0) AS s FROM messages WHERE channel_id = ?', chId)!.s;
  const esc = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);
  /** The channels of a rune as one person sees them. Of threads and posts only the ones with the newest activity are listed; older ones are asked for one by one. */
  function channelsOf(cid: string, uid: string, only?: string) {
    const uname = one<{ username: string }>('SELECT username FROM users WHERE id = ?', uid)!.username;
    return all<{ id: string; name: string; kind: string; archived: number; auto_archive_days: number; tags:string; topic: string | null; slowmode: number; nsfw: number; category_id: string | null; parent_channel_id: string | null; parent_message_id: string | null; created_by: string | null; answer: string | null; pinned_at: number | null; follow: number | null; expire_hours: number }>('SELECT created_by, (SELECT a.id FROM messages a WHERE a.id = channels.answer_id AND a.deleted = 0) AS answer, (SELECT f.following FROM thread_follows f WHERE f.channel_id = channels.id AND f.user_id = ?1) AS follow, id, name, kind, pinned_at, archived, auto_archive_days, tags, topic, slowmode, nsfw, category_id, parent_channel_id, parent_message_id, expire_hours FROM channels WHERE community_id = ?2' + (only ? ' AND id = ?3' : ` AND (kind != 'thread' OR id IN (SELECT t.id FROM channels t WHERE t.community_id = ?2 AND t.kind = 'thread' ORDER BY COALESCE((SELECT x.created_at FROM messages x WHERE x.channel_id = t.id ORDER BY x.seq DESC LIMIT 1), t.created_at) DESC LIMIT ${THREADS_LISTED}))`) + ' ORDER BY position, created_at, rowid', uid, cid, ...(only ? [only] : [])).filter((ch) => chanAccess({ id: ch.id, community_id: cid }, uid, 'view')).map((ch) => {
      let last = one<{ last_seq: number }>('SELECT last_seq FROM channel_reads WHERE user_id = ? AND channel_id = ?', uid, ch.id)?.last_seq;
      if (last === undefined) { last = maxSeq(ch.id); run('INSERT OR IGNORE INTO channel_reads (user_id, channel_id, last_seq) VALUES (?,?,?)', uid, ch.id, last); }
      const unread = one<{ n: number }>('SELECT COUNT(*) AS n FROM messages WHERE channel_id = ? AND seq > ? AND author_id != ? AND deleted = 0 AND quiet = 0 AND author_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)', ch.id, last, uid, uid)!.n;
      const roleLikes = roleIdsOf(cid, uid).map((id) => `%<@&${esc(id)}>%`);
      const mentions = unread ? one<{ n: number }>(`SELECT COUNT(*) AS n FROM messages WHERE channel_id = ? AND seq > ? AND author_id != ? AND deleted = 0 AND author_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?) AND (content LIKE ? ESCAPE '\\' OR content LIKE '%@everyone%'${roleLikes.map(() => " OR content LIKE ? ESCAPE '\\'").join('')} OR EXISTS (SELECT 1 FROM messages q WHERE q.id = messages.reply_to AND q.author_id = ?))`, ch.id, last, uid, uid, `%@${esc(uname)}%`, ...roleLikes, uid)!.n : 0;
      return { id: ch.id, name: ch.name, kind: ch.kind, archived: !!ch.archived, autoArchiveDays: ch.auto_archive_days, tags: JSON.parse(ch.tags), topic: ch.topic, slowmode: ch.slowmode, expireHours: ch.expire_hours, categoryId: ch.category_id, parentChannelId: ch.parent_channel_id, parentMessageId: ch.parent_message_id, ...(ch.kind === 'thread' ? { pinned: !!ch.pinned_at, startedBy: ch.created_by, answerId: ch.answer, following: ch.follow === 1 } : {}), private: !!one("SELECT 1 FROM channel_overrides WHERE channel_id = ? AND role_id = 'everyone' AND view = -1", ch.id), canSend: chanAccess({ id: ch.id, community_id: cid }, uid, 'send'), nsfw: !!ch.nsfw, lastRead: last, unread, mentions, voiceUsers: isVoice(ch.kind) ? voiceUsers(ch.id) : undefined, voiceMedia: isVoice(ch.kind) ? voiceMedia(ch.id) : undefined };
    });
  }
  function dmRequest(cid:string, uid:string): string | null {
    return one<{request_state:string | null}>('SELECT request_state FROM members WHERE community_id=? AND user_id=?',cid,uid)?.request_state ?? null;
  }
  function dmShape(c: any, uid: string) {
    const ch = one<{ id: string }>("SELECT id FROM channels WHERE community_id = ? AND kind = 'text'", c.id)!;
    const cs = channelsOf(c.id, uid).find((x) => x.id === ch.id);
    const row = one<any>('SELECT name, owner_id, e2ee, mls_ready, mls_epoch FROM communities WHERE id = ?', c.id);
    return { id: c.id, kind: c.kind, name: c.kind === 'group' && row?.name !== 'group' ? row?.name ?? null : null, epoch:row?.mls_epoch || 1, requestState: dmRequest(c.id,uid), waiting: waitingFor(c.id, uid), e2ee: !!row?.e2ee, ready: !!row?.mls_ready, owner: row?.owner_id === uid, channelId: ch.id, expireHours: cs?.expireHours ?? 0, hasInfo: !!one('SELECT 1 FROM mls_info WHERE community_id=? AND epoch=?', c.id, row?.mls_epoch || 1), history: one<any>('SELECT MAX(seq) AS s FROM messages WHERE channel_id=? AND quiet=2', ch.id)?.s ?? 0, unread: cs?.unread ?? 0, mentions: cs?.mentions ?? 0,
      members: all('SELECT u.id, u.username FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? ORDER BY u.username', c.id) };
  }
  const me = (u: any) => ({ id: u.id, screenDms: !!u.screen_dms, passwordSet: !u.pw_unset, uploadLimit: isGuest(u.id) ? MAX_UPLOAD : BIG_UPLOAD, needsAge: safety && !u.is_bot && u.minor_until === null, teen: (u.minor_until ?? 0) > now(), friendsOnly: u.screen_dms === 2, ...signin.mine(u), username: u.username, status: u.status ?? null, totpEnabled: !!u.totp_enabled, isAdmin: !!u.is_admin, isBot: !!u.is_bot, badges: badgeList(u.badges), relic: u.relic_worn || null, relics: relicsOf(u.id), colors: u.colors ? u.colors.split(',') : null, joinSound: u.join_sound ?? null, bio: u.bio ?? null, displayName: u.display_name ?? null, pronouns: u.pronouns ?? null, presence: u.presence ?? 'online', avatar: one<any>("SELECT updated_at FROM user_images WHERE user_id = ? AND kind = 'avatar'", u.id)?.updated_at ?? null, banner: one<any>("SELECT updated_at FROM user_images WHERE user_id = ? AND kind = 'banner'", u.id)?.updated_at ?? null });

  function newSession(uid: string, ua?: string, ttl: number | null = SESSION_TTL) {
    const token = randomBytes(32).toString('base64url');
    run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent) VALUES (?,?,?,?,?)', sha(token), uid, now(), ttl ? now() + ttl : null, ua?.slice(0, 200) ?? null);
    if (ttl) notifyUser(uid, { type: 'session.new', userAgent: ua?.slice(0, 200) ?? '' }); // the apps that are already open say so: it may not have been its owner
    return token;
  }
  /** Being here keeps a sign-in alive. Written at most once a day; bots' keys have no end and are left alone. */
  function keepSession(tokenHash: string, uid: string) {
    const until = now() + (isGuest(uid) ? GUEST_TTL : SESSION_TTL); run('UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at IS NOT NULL AND ABS(expires_at - ?) > ?', until, tokenHash, until, DAY);
    const today = Math.floor(now() / DAY) * DAY; run('UPDATE sessions SET seen_on = ?1 WHERE token_hash = ?2 AND seen_on IS NOT ?1', today, tokenHash); // the day, never the time
  }
  // Guests from before this was so.
  run('UPDATE sessions SET expires_at = created_at + ?1 WHERE expires_at IS NOT NULL AND expires_at < created_at + ?1 AND expires_at > ?2 AND user_id IN (SELECT u.id FROM users u WHERE u.pw_unset = 1 AND u.email IS NULL AND u.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id))', GUEST_TTL, now());
  // Disappearing messages: after this many hours the rows and files are gone from the server, and open apps drop them too.
  const EXPIRY = [0, 1, 24, 168, 720];
  function setExpiry(chId: string, hours: unknown) {
    if (!EXPIRY.includes(hours as number)) throw new HttpError(400, 'choose 1 hour, 1 day, 1 week, 30 days or off');
    run('UPDATE channels SET expire_hours = ? WHERE id = ?', hours, chId); expireMessages();
  }
  function expireMessages() {
    for (const ch of all<any>('SELECT id, community_id, expire_hours FROM channels WHERE expire_hours > 0')) {
      const before = now() - ch.expire_hours * 3600_000;
      if (!one('SELECT 1 FROM messages WHERE channel_id = ? AND created_at < ? LIMIT 1', ch.id, before)) continue;
      const files = all<{ id: string }>('SELECT a.id FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.channel_id = ? AND m.created_at < ?', ch.id, before);
      run('DELETE FROM messages WHERE channel_id = ? AND created_at < ?', ch.id, before);
      for (const f of files) rmFile(f.id);
      broadcast(ch.community_id, { type: 'channel.expire', channelId: ch.id, before });
    }
  }
  // One-time links that sign the same account in on another device. Kept in memory only, for two minutes.
  const deviceLinks = new Map<string, { uid: string; until: number }>();
  const linkOwner = (code: string) => { const l = deviceLinks.get(sha(code)); return l && l.until > now() ? one<any>('SELECT id, username FROM users WHERE id = ? AND deleted_at IS NULL AND suspended = 0', l.uid) : null; };
  // The server's own community (set by the operator CLI). Every new account starts in it; anyone may leave.
  const officialId = () => one<{ v: string }>("SELECT v FROM kv WHERE k = 'official' AND v IN (SELECT id FROM communities)")?.v ?? null;
  // ---------- badges ----------
  // Off until an admin says which phase this server is in, so that other people's servers do not hand out Converune's history.
  const phase = () => { const p = one<{ v: string }>("SELECT v FROM kv WHERE k = 'phase'")?.v; return (PHASES as readonly string[]).includes(p ?? '') ? p! : null; };
  const ogOpen = () => {
    if (!phase() || one("SELECT 1 FROM kv WHERE k = 'og_closed'")) return false;
    if (one<any>('SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL AND is_bot = 0 AND ephemeral = 0')!.n <= OG_PEOPLE) return true;
    run("INSERT OR REPLACE INTO kv (k, v) VALUES ('og_closed', ?)", String(now())); return false; // for good, even when people leave again
  };
  const setBadge = (uid: string, badge: string, on = true) => { const had = one<any>('SELECT badges FROM users WHERE id = ?', uid)?.badges ?? '', next = withBadge(had, badge, on); if (next !== had) run('UPDATE users SET badges = ? WHERE id = ?', next, uid); return next !== had; };
  const newcomerBadges = (uid: string) => { const p = phase(); if (!p) return; setBadge(uid, p); if (ogOpen() && setBadge(uid, 'og')) numberOgs(); };
  const numberOgs = () => { for (const x of all<any>("SELECT id FROM users WHERE og_no IS NULL AND is_bot = 0 AND deleted_at IS NULL AND ',' || badges || ',' LIKE '%,og,%' ORDER BY created_at, rowid")) run('UPDATE users SET og_no = (SELECT COALESCE(MAX(og_no), 0) + 1 FROM users) WHERE id = ?', x.id); };
  numberOgs();
  const relicsOf = (uid: string) => all<{ id: string; no: number }>('SELECT relic AS id, no FROM relics WHERE user_id = ? ORDER BY earned_at, rowid', uid).map((x) => ({ id: x.id, no: x.no }));
  const giveRelic = (uid: string, relic: (typeof RELICS)[number]) => tx(() => {
    if (one('SELECT 1 FROM relics WHERE user_id = ? AND relic = ?', uid, relic)) return;
    const no = Number(one<{ v: string }>('SELECT v FROM kv WHERE k = ?', 'relic_no:' + relic)?.v ?? 0) + 1; // counted apart from the rows, so a number is never handed out twice
    run('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', 'relic_no:' + relic, String(no));
    run('INSERT INTO relics (user_id, relic, no, earned_at) VALUES (?,?,?,?)', uid, relic, no, now());
    run('UPDATE users SET relic_worn = ? WHERE id = ? AND relic_worn IS NULL', relic, uid);
  });
  /** Looked at when somebody opens the app. Like the badges, only on a server that has said which phase it is in. */
  const earnRelics = (uid: string) => {
    if (!phase() || one('SELECT 1 FROM users WHERE id = ? AND ephemeral = 1', uid)) return;
    if (now() < Number(one<{ v: string }>("SELECT v FROM kv WHERE k = 'relic_until:frostfall'")?.v ?? FROSTFALL_ENDS)) giveRelic(uid, 'frostfall');
    if (one(`SELECT 1 FROM communities c WHERE c.owner_id = ? AND c.kind = 'community' AND c.id != ? AND (SELECT COUNT(*) FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = c.id AND m.user_id != c.owner_id AND u.is_bot = 0 AND u.ephemeral = 0 AND u.deleted_at IS NULL) >= ?`, uid, officialId() ?? '', EMBER_FRIENDS)) giveRelic(uid, 'founders-ember');
  };
  for (const a of all<any>("SELECT id, is_admin FROM users WHERE is_bot = 0 AND (is_admin = 1) != (',' || badges || ',' LIKE '%,staff,%')")) setBadge(a.id, 'staff', !!a.is_admin);
  function joinOfficial(uid: string) {
    newcomerBadges(uid);
    const cid = officialId(); if (!cid) return;
    run("INSERT OR IGNORE INTO members (community_id, user_id, role, joined_at) VALUES (?,?,'member',?)", cid, uid, now());
    broadcast(cid, { type: 'member.join', communityId: cid, user: one('SELECT id, username FROM users WHERE id = ?', uid) });
  }
  // Guests (no password, email, Google or Discord yet) can be in two communities at a time, not counting the official one.
  const GUEST_COMMUNITIES = 2;
  function checkGuest(uid: string) {
    if (!isGuest(uid)) return;
    const n = one<{ n: number }>("SELECT COUNT(*) AS n FROM members m JOIN communities c ON c.id = m.community_id WHERE m.user_id = ? AND c.kind = 'community' AND c.id != ?", uid, officialId() ?? '')!.n;
    if (n >= GUEST_COMMUNITIES) throw new HttpError(403, `Guests can be in ${GUEST_COMMUNITIES} runes at a time. Keep your account to join more, or leave one first`, { guest: true });
  }
  /** True, or an error the app understands: `legacy` asks it to send the password itself one last time, after which only the derived half is stored. */
  async function checkPassword(u: any, given: unknown): Promise<boolean> {
    const text = String(given ?? ''), ok = await verifyPassword(u?.username ?? '', text, u?.pw_hash);
    if (ok === 'legacy') throw new HttpError(401, 'That username and password do not match', { legacy: true });
    if (ok && u.pw_hash.startsWith('scrypt$')) { const next = await hashPassword(u.username, text); run('UPDATE users SET pw_hash = ? WHERE id = ? AND pw_hash = ?', next, u.id, u.pw_hash); u.pw_hash = next; }
    return ok;
  }
  function findInvite(code: string): { community_id: string; code_hash: string | null } | null {
    const inv = one<any>('SELECT * FROM invites WHERE code_hash = ?', sha(code));
    if (inv) return (inv.expires_at && inv.expires_at < now()) || (inv.max_uses && inv.uses >= inv.max_uses) ? null : inv;
    const v = one<any>('SELECT id FROM communities WHERE vanity = ?', code.toLowerCase());
    return v ? { community_id: v.id, code_hash: null } : null;
  }
  // What an invite shows before joining: enough to recognise the place, nothing about who is in it.
  const communityBadge = (c: { id: string; badge?: string | null }) => c.badge ?? (c.id === officialId() ? 'verified' : null);
  /** One to three links to pages that show who somebody is. */
  const proofLinks = (v: unknown, least = 1) => {
    const links = (Array.isArray(v) ? v : []).map((x: unknown) => String(x).trim()).filter(Boolean);
    if (links.length < least || links.length > 3) throw new HttpError(400, least ? 'Add one to three links' : 'Add at most three links');
    for (const l of links) { let x: URL | null = null; try { x = new URL(l); } catch { /* said below */ } if (!x || x.protocol !== 'https:' || x.username || l.length > 300 || !x.hostname.includes('.')) throw new HttpError(400, 'Links have to start with https://'); }
    return links;
  };
  const tellAdmins = (subject: string, line: string) => { for (const a of all<any>('SELECT username, email FROM users WHERE is_admin = 1 AND email IS NOT NULL AND deleted_at IS NULL')) try { lim(`verifymail:${a.email}`, 10, 3600_000); signin.notice(a.email, subject, [`Hi ${a.username},`, line], '/admin'); } catch { /* enough emails for one hour */ } };
  function inviteCard(code: string) {
    const inv = findInvite(code); if (!inv) return null;
    const c = one<any>("SELECT id, name, description, e2ee, badge FROM communities WHERE id = ? AND kind = 'community'", inv.community_id); if (!c) return null;
    return { badge: communityBadge(c), name: c.name as string, description: (c.description ?? null) as string | null, encrypted: !!c.e2ee, ...front.card(c.id), members: one<{ n: number }>('SELECT COUNT(*) AS n FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? AND u.is_bot = 0', inv.community_id)!.n };
  }
  const discordLayouts = new Map<string, { at: number; layout: Layout }>();
  async function discordLayout(link: string): Promise<{ code: string; layout: Layout }> {
    const t = templateCode(link); if ('error' in t) throw new HttpError(400, t.error);
    const hit = discordLayouts.get(t.code); if (hit && now() - hit.at < 10 * 60_000) return { code: t.code, layout: hit.layout };
    let layout: Layout;
    try { layout = layoutFrom(await fetchTemplate(t.code, opts.discordBase), PERMS); }
    catch (e) { throw (e as Error).message === 'gone' ? new HttpError(404, 'Discord has no template with that link. Check it, or make a new one in Server Settings') : new HttpError(502, 'Discord did not answer. Try again in a minute'); }
    if (discordLayouts.size >= 50) discordLayouts.delete(discordLayouts.keys().next().value!);
    discordLayouts.set(t.code, { at: now(), layout });
    return { code: t.code, layout };
  }
  // ---- encrypted communities: who still needs adding to / removing from the MLS group ----
  const isE2eeCommunity = (cid: string) => !!one("SELECT 1 FROM communities WHERE id = ? AND kind = 'community' AND e2ee = 1", cid);
  function mlsJoined(cid: string, uid: string) {
    if (!isE2eeCommunity(cid)) return;
    run('INSERT OR IGNORE INTO mls_roster (community_id, user_id) VALUES (?,?)', cid, uid);
    run('INSERT OR IGNORE INTO mls_pending (community_id, user_id) VALUES (?,?)', cid, uid);
    broadcast(cid, { type: 'mls.pending', communityId: cid });
  }
  function mlsLeft(cid: string, uid: string) {
    // Direct chats: the keys of somebody who left stay in the list until it is made anew, so devices that join later must know that name.
    if (commKind(cid) !== 'community') { if (one('SELECT 1 FROM communities WHERE id = ? AND e2ee = 1 AND mls_ready = 1', cid)) run('INSERT OR IGNORE INTO mls_removed (community_id, user_id) VALUES (?,?)', cid, uid); return; }
    if (!isE2eeCommunity(cid)) return;
    const wasPending = one('SELECT 1 FROM mls_pending WHERE community_id = ? AND user_id = ?', cid, uid);
    run('DELETE FROM mls_pending WHERE community_id = ? AND user_id = ?', cid, uid);
    // only people who actually hold group keys need a Remove commit (someone who left while still waiting to be added never had any)
    if (!wasPending) run('INSERT OR IGNORE INTO mls_removed (community_id, user_id) VALUES (?,?)', cid, uid);
    broadcast(cid, { type: 'mls.pending', communityId: cid });
  }
  function removeUserData(uid: string) {
    for (const x of all<{ community_id: string }>("SELECT m.community_id FROM members m JOIN communities c ON c.id = m.community_id WHERE m.user_id = ? AND c.e2ee = 1", uid)) mlsLeft(x.community_id, uid);
    // Anonymise rather than hard-delete the row so message history keeps referential integrity.
    for (const a of all<{ id: string }>('SELECT id FROM attachments WHERE uploader_id = ?', uid)) rmFile(a.id);
    run('DELETE FROM attachments WHERE uploader_id = ?', uid);
    for (const m of all<any>('SELECT id, channel_id FROM messages WHERE author_id = ? AND deleted = 0', uid)) {
      run("UPDATE messages SET deleted = 1, content = '', ciphertext = CASE WHEN ciphertext IS NULL THEN NULL ELSE X'' END, rev = ? WHERE id = ?", nextRev(), m.id);
      const ch = one<{ community_id: string }>('SELECT community_id FROM channels WHERE id = ?', m.channel_id);
      if (ch) broadcast(ch.community_id, { type: 'message.delete', message: msgById(m.id) });
    }
    run('DELETE FROM reactions WHERE user_id = ?', uid);
    run('DELETE FROM devices WHERE user_id = ?', uid); // cascades to key packages and pending welcomes
    for (const c of sockets) if (c.userId === uid) voiceLeave(c);
    run('DELETE FROM sessions WHERE user_id = ?', uid);
    const chats = all<{ id: string }>("SELECT c.id FROM members m JOIN communities c ON c.id = m.community_id WHERE m.user_id = ? AND c.kind != 'community'", uid);
    run('DELETE FROM members WHERE user_id = ?', uid);
    // the last one out: nobody can open this chat again. One that was reported stays, for whoever has to look at the report
    for (const c of chats) if (!one('SELECT 1 FROM members WHERE community_id = ?', c.id) && !one("SELECT 1 FROM reports r JOIN messages m ON m.id = r.message_id JOIN channels h ON h.id = m.channel_id WHERE h.community_id = ?", c.id)) deleteCommunity(c.id);
    run('DELETE FROM blocks WHERE blocker_id = ? OR blocked_id = ?', uid, uid);
    run('DELETE FROM channel_reads WHERE user_id = ?', uid);
    run('DELETE FROM command_grants WHERE bot_id=?',uid);
    run('DELETE FROM passkeys WHERE user_id=?',uid); run('DELETE FROM identities WHERE user_id = ?', uid); run('DELETE FROM mail_codes WHERE user_id = ?', uid);
    run('DELETE FROM scheduled_messages WHERE author_id = ?', uid); run('DELETE FROM appeals WHERE user_id = ?', uid); run('DELETE FROM user_notes WHERE owner_id = ? OR target_id = ?', uid, uid); run('DELETE FROM oauth_apps WHERE owner_id = ?', uid); run('DELETE FROM oauth_tokens WHERE user_id = ?', uid);
    run('DELETE FROM relics WHERE user_id = ?', uid); run('DELETE FROM member_images WHERE user_id = ?', uid);
    run('DELETE FROM community_requests WHERE user_id = ?', uid); run('DELETE FROM verify_requests WHERE user_id = ?', uid); run("UPDATE users SET badges = '', og_no = CASE WHEN created_at > ? THEN NULL ELSE og_no END WHERE id = ?", now() - 86400_000, uid); // somebody who only looked in for a moment does not use up a number
    run('DELETE FROM vault_items WHERE user_id = ?', uid); run('DELETE FROM vaults WHERE user_id = ?', uid); shelf.drop(uid);
    events.forget(uid); papers.drop(uid);
    for (const t of ['saved_messages', 'thread_follows', 'event_rsvps', 'guide_keepers', 'reminders', 'front_done']) run(`DELETE FROM ${t} WHERE user_id = ?`, uid);
    run("UPDATE users SET username = ?, pw_hash = 'x', status = NULL, bio = NULL, display_name = NULL, pronouns = NULL, totp_secret = NULL, totp_enabled = 0, recovery_hash = NULL, email = NULL, deleted_at = ? WHERE id = ?", 'deleted_' + uid.slice(0, 8), now(), uid);
    dropUserSockets(uid);
  }
  function ownedWithOthers(uid: string) {
    return all<any>(`SELECT c.id, c.name FROM communities c WHERE c.owner_id = ? AND c.kind = 'community'
      AND (SELECT COUNT(*) FROM members m WHERE m.community_id = c.id AND m.user_id != ?) > 0`, uid, uid);
  }
  function deleteCommunity(cid: string) {
    for (const a of all<{ id: string }>('SELECT a.id FROM attachments a JOIN channels c ON c.id = a.channel_id WHERE c.community_id = ?', cid)) rmFile(a.id);
    for (const ch of all<{ id: string }>('SELECT id FROM channels WHERE community_id = ?', cid)) voice.delete(ch.id);
    run('DELETE FROM communities WHERE id = ?', cid);
  }

  // ---- web push (payload-free; see push.ts) ----
  let vapid: Vapid;
  { const row = one<{ v: string }>("SELECT v FROM kv WHERE k = 'vapid'"); if (row) vapid = JSON.parse(row.v); else { vapid = makeVapid(); run("INSERT INTO kv (k, v) VALUES ('vapid', ?)", JSON.stringify(vapid)); } }
  const pushSubject = process.env.PUSH_SUBJECT ?? publicUrl ?? 'https://converune.wilbot.link';
  interface FormField { id: string; label: string; long: boolean; required: boolean; max: number; value: string }
  const forms = new Map<string, { bot: string; recipient: string; channel: string; expires: number; customId: string; fields: FormField[] }>();
  const suggesting = new Map<string, { bot: string; done: (choices: string[]) => void }>();
  /** The one bot that offers this command in this channel, either as a member or through a channel grant. */
  function findCommand(ch: { id: string; community_id: string }, name: string, bot?: unknown): { bot_id: string; options: string } {
    const cands = all<any>(`SELECT c.bot_id,c.options FROM commands c JOIN users u ON u.id=c.bot_id WHERE c.name=? AND u.suspended=0 AND u.deleted_at IS NULL AND
      (EXISTS (SELECT 1 FROM members WHERE user_id=c.bot_id AND community_id=?) OR EXISTS (SELECT 1 FROM command_grants WHERE bot_id=c.bot_id AND channel_id=?))`, name, ch.community_id, ch.id).filter((x) => !bot || one<any>('SELECT 1 FROM users WHERE id = ? AND username = ? COLLATE NOCASE', x.bot_id, String(bot)));
    if (!cands.length) throw new HttpError(404, 'no bot here has that command');
    if (cands.length > 1) throw new HttpError(409, 'more than one bot has that command; say which with the bot field');
    if (!one('SELECT 1 FROM command_grants WHERE channel_id=? AND bot_id=?', ch.id, cands[0].bot_id)) channelFor(ch.id, cands[0].bot_id);
    return cands[0];
  }
  const interactions = new Map<string,{bot:string; recipient:string; channel:string; expires:number}>();
  function rememberInteraction(id:string,bot:string,recipient:string,channel:string) {
    for (const [k,v] of interactions) if (v.expires <= now()) interactions.delete(k);
    if (interactions.size >= 4096) throw new HttpError(429,'too many pending interactions');
    interactions.set(id,{bot,recipient,channel,expires:now()+30000});
  }
  const pushAt = new Map<string, number>();
  const pushEndpointOk = (e: string) => { try { const u = new URL(e); return e.length <= 600 && (u.protocol === 'https:' || (allowPrivateFetch && u.protocol === 'http:')) && !u.username; } catch { return false; } };
  const watching = (uid: string) => [...sockets].some((c) => c.userId === uid && !c.hidden); // a phone in a pocket may stay connected for a while without anybody looking at it
  function pushUser(uid: string, about?: Parameters<typeof worthTelling>[1], urgent = true): boolean {
    const subs = all<{ endpoint: string; wants: string | null }>('SELECT endpoint, wants FROM push_subs p WHERE user_id = ? AND (session IS NULL OR EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = p.session AND s.user_id = p.user_id AND (s.expires_at IS NULL OR s.expires_at > ?)))', uid, now()).filter((x) => !about || worthTelling(readWants(x.wants ? JSON.parse(x.wants) : null), about));
    for (const sub of subs) {
      fetch(sub.endpoint, { method: 'POST', headers: vapidHeaders(sub.endpoint, vapid, pushSubject, Date.now(), urgent), signal: AbortSignal.timeout(5000) })
        .then((r) => { if (r.status === 404 || r.status === 410) run('DELETE FROM push_subs WHERE endpoint = ?', sub.endpoint); }, () => { /* push service unreachable: best effort */ });
    }
    return subs.length > 0;
  }
  // Reminders name a message, never its text, so they work in encrypted chats too. They wait until the person has dealt with them.
  function tellReminders() {
    for (const x of all<any>('SELECT id, user_id FROM reminders WHERE told = 0 AND at <= ? LIMIT 200', now())) {
      run('UPDATE reminders SET told = 1 WHERE id = ?', x.id);
      notifyUser(x.user_id, { type: 'reminder' }); if (!watching(x.user_id)) pushUser(x.user_id);
    }
  }
  function pushNotify(ch: { id: string; community_id: string }, authorId: string, m: { content?: string; replyTo?: { author?: string } | null } = {}) {
    const dm = commKind(ch.community_id) !== 'community', text = String(m.content ?? ''), everyone = /@(everyone|here)\b/i.test(text);
    const crowd = !dm && (ch.community_id === officialId() || one<{ n: number }>('SELECT COUNT(*) AS n FROM members WHERE community_id = ?', ch.community_id)!.n > 30);
    for (const mrow of all<{ user_id: string; username: string }>('SELECT m.user_id, u.username FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? AND m.user_id != ? AND EXISTS (SELECT 1 FROM push_subs p WHERE p.user_id = m.user_id)', ch.community_id, authorId)) {
      const uid = mrow.user_id;
      if (watching(uid)) continue; // the live connection tells them
      if (one('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?', uid, authorId)) continue; // in a rune too: nobody is called to the phone by somebody they blocked
      if (dm && (blocked(uid, authorId) || dmRequest(ch.community_id,uid))) continue;
      if (!dm && !chanAccess({ id: ch.id, community_id: ch.community_id }, uid, 'view')) continue;
      const named = new RegExp(`@${mrow.username}\\b`, 'i').test(text) || m.replyTo?.author === mrow.username || (!dm && text.includes('<@&') && roleIdsOf(ch.community_id, uid).some((x) => text.includes(`<@&${x}>`))) || catchup.follows(uid, ch.id);
      const direct = dm || named || everyone, key = uid + (direct ? ':you' : ''), last = pushAt.get(key) ?? 0; // chatter never uses up the turn of something meant for them
      if (Date.now() - last < (direct ? 15_000 : 300_000)) continue;
      if (one("SELECT 1 FROM users WHERE id = ? AND presence = 'dnd'", uid)) continue;
      if (pushUser(uid, { channel: ch.id, rune: dm ? undefined : ch.community_id, dm, mention: direct, crowd, everyone: everyone && !named }, direct)) pushAt.set(key, Date.now());
    }
  }
  const slowAt = new Map<string, number>();
  const previewCache = new Map<string, { p: Awaited<ReturnType<typeof fetchPreview>>; t: number }>(), pictures = new Map<string, Promise<Buffer>>(), gifUrls = new Map<string, { small: string; full: string }>();
  async function cachedPreview(target: string) {
    const hit = previewCache.get(target); if (hit && hit.t > Date.now()) return hit.p;
    try {
      const p = await fetchPreview(target, { allowPrivate: allowPrivateFetch });
      if (previewCache.size > 200) previewCache.delete(previewCache.keys().next().value!);
      previewCache.set(target, { p, t: Date.now() + 600_000 }); return p;
    } catch (e) { throw new HttpError(422, (e as Error).message === 'blocked address' ? 'that address cannot be previewed' : 'could not preview that link'); }
  }
  async function picture(u: string, max: number): Promise<Buffer> {
    const b = await fetchImage(u, max, { allowPrivate: allowPrivateFetch }).catch(() => null);
    if (!b || !sniffImage(b)) throw new HttpError(422, 'could not load that picture');
    return b;
  }
  function cachedPicture(u: string, max: number): Promise<Buffer> {
    let p = pictures.get(u);
    if (!p) { p = picture(u, max); if (pictures.size >= 60) pictures.delete(pictures.keys().next().value!); pictures.set(u, p); p.catch(() => pictures.delete(u)); }
    return p;
  }
  // The key comes from the environment, or from the admin page. The latter is kept in its own owner-only file, so it is never in database backups or exports.
  // Cloudflare's relay for calls (optional). Browsers only ever get sign-ins for it that run out after a few hours.
  type TurnKey = { id: string; token: string }; const turnFile = join(dataDir, 'turn.json'); let turn: TurnKey | undefined;
  if (existsSync(turnFile)) try { turn = JSON.parse(readFileSync(turnFile, 'utf8')); } catch { console.error('the call relay settings cannot be read; the relay is off'); }
  // Counted high on purpose: every minute as if each camera and screen used all it may, to everybody, both ways. Far below the 1,000 GB a month that cost nothing it switches
  // itself off until the next month, so nobody ever gets a bill; calls are then voice only, through this server.
  const TURN_CAP = (opts.turnCapGb ?? 500) * 1e9, turnMonth = () => 'turn:' + new Date(now()).toISOString().slice(0, 7), turnUsed = () => Number(one<any>('SELECT v FROM kv WHERE k = ?', turnMonth())?.v ?? 0);
  function countTurn(seconds: number) {
    if (!turn) return; let bits = 0;
    for (const room of voice.values()) if (room.size > 1) for (const e of room.values()) bits += (60_000 + (e.media.camera ? 1_000_000 : 0) + (e.media.screen ? 2_500_000 : 0)) * (room.size - 1) * 2;
    if (bits) run('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = ?', turnMonth(), String(turnUsed() + bits * seconds / 8), String(turnUsed() + bits * seconds / 8));
  }
  async function turnServers(k: TurnKey): Promise<{ status: number; servers?: unknown[] }> {
    const r = await fetch(`${opts.turnBase ?? 'https://rtc.live.cloudflare.com'}/v1/turn/keys/${k.id}/credentials/generate-ice-servers`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000), headers: { authorization: `Bearer ${k.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ ttl: 6 * 3600 }) });
    const d = await r.json().catch(() => ({})) as any; if (!r.ok) return { status: r.status };
    const servers = [d.iceServers].flat().filter((s: any) => s?.username && s?.credential).map((s: any) => ({ urls: [s.urls].flat().filter((u: any) => /^turns?:[\w.-]+:\d+(\?|$)/.test(u) && !/:53(\?|$)/.test(u)), username: String(s.username), credential: String(s.credential) })).filter((s: any) => s.urls.length); // browsers block port 53
    return servers.length ? { status: r.status, servers } : { status: 502 };
  }
  const gifKeyFile = join(dataDir, 'giphy.key');
  let gifKey = opts.gifKey ?? (existsSync(gifKeyFile) ? readFileSync(gifKeyFile, 'utf8').trim() || undefined : undefined);
  async function giphy(key: string, q: string): Promise<{ status: number; data?: any[] }> {
    const res = await fetch(`${opts.gifBase ?? 'https://api.giphy.com/v1/gifs'}/${q ? 'search' : 'trending'}?${new URLSearchParams({ api_key: key, limit: '24', rating: 'pg', ...(q ? { q } : {}) })}`, { signal: AbortSignal.timeout(6000), redirect: 'error' }).catch(() => null);
    const body: any = res?.ok ? await res.json().catch(() => null) : null;
    return { status: res?.status ?? 0, data: Array.isArray(body?.data) ? body.data : undefined };
  }
  const pictureReply = (body: Buffer): Raw => ({ raw: true, status: 200, headers: { 'content-type': sniffImage(body)!, 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' }, body });
  let slowPending: string | null = null;
  function postMessage(user: { id: string }, ch: { id: string; community_id: string; kind: string }, b: any) {
    slowPending = null;
    const out = postMessageInner(user, ch, b);
    if (slowPending && out[0] === 201) slowAt.set(slowPending, Date.now());
    if (out[0] === 201) {
      if (ch.kind === 'thread') catchup.follow(user.id, ch.id);
      if (!/^@silent\s/.test(String((out[1] as any).content ?? ''))) pushNotify(ch, user.id, out[1] as any);
      const pm = one<{ p: string | null }>('SELECT parent_message_id AS p FROM channels WHERE id = ?', ch.id)?.p; // keep the reply count on the parent message live
      if (pm) broadcast(ch.community_id, { type: 'message.update', message: msgById(pm) });
    }
    slowPending = null;
    return out;
  }
  // Auto-moderation only sees plaintext, so it applies to unencrypted communities. It covers new messages and edits alike.
  const recent = new Map<string, { at: number; text: string }[]>(); // last few messages per member, for flood and repeat checks
  function automod(ch: { id: string; community_id: string }, uid: string, content: string, fresh: boolean) {
    if (bridge.isBot(uid)) return;
    const cid = ch.community_id, raw = one<any>("SELECT automod FROM communities WHERE id = ? AND kind = 'community'", cid)?.automod;
    if (!raw || role(cid, uid) !== 'member') return;
    const am = readAutomod(raw);
    if (am.exemptRoles.length && roleIdsOf(cid, uid).some((x) => am.exemptRoles.includes(x))) return;
    let hit = violation(am, content);
    if (!hit && am.spam && fresh) {
      const k = cid + ':' + uid, t = now(), text = normalise(content).trim(), list = (recent.get(k) ?? []).filter((x) => t - x.at < 60_000);
      if (list.filter((x) => t - x.at < 8_000).length >= 6) hit = 'sending messages too fast';
      else if (text && list.filter((x) => x.text === text).length >= 3) hit = 'repeating the same message';
      else list.push({ at: t, text });
      if (recent.size > 5000) for (const [key, v] of recent) if (t - (v.at(-1)?.at ?? 0) > 60_000) recent.delete(key);
      recent.set(k, list.slice(-10));
    }
    if (!hit) return;
    if (am.timeoutMinutes) { run('UPDATE members SET timeout_until = MAX(COALESCE(timeout_until, 0), ?) WHERE community_id = ? AND user_id = ?', now() + am.timeoutMinutes * 60_000, cid, uid); voiceDropFromCommunity(uid, cid); }
    audit(cid, uid, 'automod.block', ch.id, hit + (am.timeoutMinutes ? ` · timed out ${am.timeoutMinutes} min` : ''));
    throw new HttpError(422, `blocked by auto-moderation: ${hit}`);
  }
  function notTimedOut(cid: string, uid: string) {
    const mem = one<{ timeout_until: number | null }>('SELECT timeout_until FROM members WHERE community_id = ? AND user_id = ?', cid, uid);
    if (mem?.timeout_until && mem.timeout_until > now()) throw new HttpError(403, 'you are timed out in this rune');
  }
  /** Has accepted the rules and waited as long as this rune asks of new people. */
  function settledIn(cid: string, uid: string) {
    const cm = one<any>('SELECT kind, rules_required_at FROM communities WHERE id = ?', cid);
    if (cm?.kind === 'community' && cm.rules_required_at) {
      const mm = one<any>('SELECT joined_at, rules_accepted_at, role FROM members WHERE community_id = ? AND user_id = ?', cid, uid);
      if (mm && mm.role === 'member' && !one('SELECT 1 FROM users WHERE id = ? AND is_bot = 1', uid) && mm.joined_at >= cm.rules_required_at && !mm.rules_accepted_at) throw new HttpError(403, 'accept the rune rules to post');
    }
    checkVerified(cid, uid);
  }
  function postMessageInner(user: { id: string }, ch: { id: string; community_id: string; kind: string }, b: any) {
    // Asked again because the answer got lost: nothing new happens, so none of the rules for new messages apply. Before them all, or a harmless retry could hit slowmode or count as spam.
    const nonce = typeof b.nonce === 'string' && b.nonce ? b.nonce.slice(0, 64) : null, dup = nonce && one<any>('SELECT * FROM messages WHERE author_id = ? AND nonce = ?', user.id, nonce);
    if (dup) { if (dup.channel_id !== ch.id) throw new HttpError(409, 'that message was already sent somewhere else'); return [200, msgOut(dup)] as const; }
    if (ch.kind === 'forum') throw new HttpError(400, 'start a post instead of writing directly in a forum');
    if (waitingFor(ch.community_id, user.id)) { // a request is a few words, never pictures
      if (b.attachmentIds?.length) throw new HttpError(403, 'You can send photos and files once they accept your message request');
      if (!b.quiet && one<any>('SELECT COUNT(*) AS n FROM messages WHERE channel_id = ? AND author_id = ? AND quiet = 0', ch.id, user.id).n >= 3) throw new HttpError(403, NOT_YET);
    }
    notTimedOut(ch.community_id, user.id);
    if (role(ch.community_id, user.id) && !chanAccess(ch, user.id, 'send')) throw new HttpError(403, 'you cannot send messages in this channel');
    if (ch.kind === 'announce' && !can(ch.community_id, user.id, 'post_announcements')) throw new HttpError(403, 'only admins and authorized roles can post in an announcement channel');
    settledIn(ch.community_id, user.id);
    const slow = one<{ slowmode: number }>('SELECT slowmode FROM channels WHERE id = ?', ch.id)?.slowmode ?? 0;
    const bridged = bridge.isBot(user.id); // one account speaks for a whole Discord channel, which has its own limits and moderators
    if (slow > 0 && !bridged && b.quiet !== 2 && // keys and other things devices tell each other are never shown
       role(ch.community_id, user.id) === 'member') {
      const k = `${ch.id}:${user.id}`, wait = (slowAt.get(k) ?? 0) + slow * 1000 - Date.now();
      if (wait > 0) throw new HttpError(429, `slowmode: wait ${Math.ceil(wait / 1000)}s`);
      slowPending = k; // only recorded once the message is actually accepted, so a retry after a stale-epoch 409 is not penalised
    }
    if (commKind(ch.community_id) === 'dm') {
      const other = one<{ user_id: string }>('SELECT user_id FROM members WHERE community_id = ? AND user_id != ?', ch.community_id, user.id);
      if (other && blocked(user.id, other.user_id)) throw new HttpError(403, 'cannot message this user');
    }
    const comm = one<{ kind: string; e2ee: number; mls_ready: number }>('SELECT kind, e2ee, mls_ready FROM communities WHERE id = ?', ch.community_id)!;
    if (comm.kind !== 'community' || comm.e2ee) {
      // Direct messages and group chats are end-to-end encrypted: the server stores and relays opaque ciphertext only.
      if (!comm.e2ee) throw new HttpError(400, 'this conversation predates end-to-end encryption and is read-only');
      if (!comm.mls_ready) throw new HttpError(409, 'encryption is still being set up for this conversation');
      const ct = typeof b.ciphertext === 'string' ? b.ciphertext : '';
      if (!ct || ct.length > 140_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(ct)) throw new HttpError(400, 'invalid ciphertext');
      if (b.content || b.replyTo) throw new HttpError(400, 'encrypted conversations carry their content inside the ciphertext');
      const epochClaim = comm.kind === 'community' ? Number(b.epoch) : (b.epoch ?? 1); let room: string | null = null;
      if (comm.kind !== 'community' && epochClaim !== (one('SELECT mls_epoch FROM communities WHERE id=?',ch.community_id).mls_epoch || 1))
        throw new HttpError(409,'DM membership changed. Refresh and retry.');
      if (comm.kind === 'community') {
        const cur = one<{ mls_epoch: number }>('SELECT mls_epoch FROM communities WHERE id = ?', ch.community_id)!.mls_epoch;
        if (!Number.isInteger(epochClaim)) throw new HttpError(400, 'epoch required');
        room = rooms.accept(ch.id, b.room, epochClaim);
        if (!room && epochClaim !== cur) throw new HttpError(409, 'stale epoch', { epoch: cur }); // re-encrypt against the new group state
      }
      const attIds: string[] = Array.isArray(b.attachmentIds) ? b.attachmentIds.slice(0, 4).map(String) : [];
      const id = randomUUID();
      for (const a of attIds) {
        const row = one<any>('SELECT * FROM attachments WHERE id = ?', a);
        if (!row || row.uploader_id !== user.id || row.channel_id !== ch.id || row.message_id) throw new HttpError(400, 'invalid attachment');
      }
      tx(() => {
        run("INSERT INTO messages (id, channel_id, author_id, content, ciphertext, nonce, created_at, rev, epoch, quiet, room) VALUES (?,?,?,'',?,?,?,?,?,?,?)", id, ch.id, user.id, Buffer.from(ct, 'base64'), nonce, now(), nextRev(), epochClaim, [1, 2].includes(b.quiet) ? b.quiet : 0, room);
        for (const a of attIds) run('UPDATE attachments SET message_id = ? WHERE id = ?', id, a);
      });
      const msg = msgById(id);
      broadcast(ch.community_id, { type: 'message.create', message: msg });
      return [201, msg] as const;
    }
    if (b.ciphertext !== undefined) throw new HttpError(400, 'ciphertext is only accepted in end-to-end encrypted conversations');
    let forward: string | null = null;
    if (b.forwardOf != null) { // the server copies the text itself, so the "forwarded from" line can be trusted
      const src = one<any>('SELECT m.*, u.username FROM messages m JOIN users u ON u.id = m.author_id WHERE m.id = ?', String(b.forwardOf));
      if (!src || src.deleted || src.ciphertext != null || src.poll) throw new HttpError(400, 'that message cannot be forwarded');
      channelFor(src.channel_id, user.id); // you must still be able to read it
      forward = src.forward ?? JSON.stringify({ author: src.username, createdAt: src.created_at });
      b = { ...b, content: src.content, poll: undefined, components: undefined, replyTo: undefined };
    }
    const attIds: string[] = Array.isArray(b.attachmentIds) ? b.attachmentIds.slice(0, 4).map(String) : [];
    const content = typeof b.content === 'string' ? b.content.trim() : '';
    if ((!content && !attIds.length) || content.length > 4000) throw new HttpError(400, 'invalid content');
    automod(ch, user.id, content, true);
    let components: string | null = null;
    if (b.components !== undefined) {
      if (!one('SELECT 1 FROM users WHERE id = ? AND is_bot = 1', user.id)) throw new HttpError(403, 'only bots can attach buttons');
      const comps = Array.isArray(b.components) ? b.components : [];
      if (comps.length > 5 || comps.some((c: any) => !/^[A-Za-z0-9_-]{1,40}$/.test(String(c?.id)) || typeof c?.label !== 'string' || !c.label || c.label.length > 40 || !['primary', 'secondary', 'danger'].includes(c.style ?? 'secondary'))) throw new HttpError(400, 'invalid components');
      components = JSON.stringify(comps.map((c:any) => {
        if (c.choices !== undefined && (!Array.isArray(c.choices) || c.choices.length < 2 || c.choices.length > 15)) throw new HttpError(400,'invalid select menu');
        return {id:String(c.id),label:c.label,style:c.style ?? 'secondary', choices:c.choices?.map((x:unknown) => str(x,1,60,'menu choice'))};
      }));
    }
    let replyTo: string | null = null;
    if (b.replyTo != null) {
      const rp = one<{ id: string; channel_id: string }>('SELECT id, channel_id FROM messages WHERE id = ?', String(b.replyTo));
      if (!rp || rp.channel_id !== ch.id) throw new HttpError(400, 'invalid reply target');
      replyTo = rp.id;
    }
    for (const a of attIds) {
      const row = one<any>('SELECT * FROM attachments WHERE id = ?', a);
      if (!row || row.uploader_id !== user.id || row.channel_id !== ch.id || row.message_id) throw new HttpError(400, 'invalid attachment');
    }
    let poll: string | null = null;
    if (b.poll != null) {
      const [question,...lines] = content.split('\n');
      const symbols = ['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟'];
      const hours = Number(b.poll.hours ?? 24);
      if (!question.startsWith('📊 ') || lines.length < 2 || lines.length > 10 || ![1,4,8,24,72,168].includes(hours) ||
          lines.some((line:string,i:number) => !line.startsWith(symbols[i]+' ') || !line.slice(symbols[i].length).trim())) throw new HttpError(400,'invalid poll');
      poll = JSON.stringify({ choices:symbols.slice(0,lines.length), multiple:b.poll.multiple === true, endsAt:now()+hours*3600000 });
    }
    const id = randomUUID();
    tx(() => {
      run('INSERT INTO messages (id, channel_id, author_id, content, nonce, created_at, rev, reply_to, components) VALUES (?,?,?,?,?,?,?,?,?)', id, ch.id, user.id, content, nonce, now(), nextRev(), replyTo, components);
      if (poll) run('UPDATE messages SET poll=? WHERE id=?',poll,id);
      if (forward) run('UPDATE messages SET forward = ? WHERE id = ?', forward, id);
      if (bridged) run('UPDATE messages SET via = ? WHERE id = ?', JSON.stringify({ app: 'Discord', name: String(b.via ?? 'Someone').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 80) || 'Someone' }), id);
      for (const a of attIds) run('UPDATE attachments SET message_id = ? WHERE id = ?', id, a);
    });
    const msg = msgById(id);
    broadcast(ch.community_id, { type: 'message.create', message: msg });
    if (ch.kind === 'announce' && !poll && content.trim()) crosspost(ch, user.id, content);
    return [201, msg] as const;
  }
  // Following: a post in an (unencrypted) announcement channel is copied, as text only, into each channel that follows it.
  function crosspost(src: { id: string; community_id: string }, authorId: string, content: string) {
    const from = one<any>('SELECT c.name AS community, ch.name AS channel FROM channels ch JOIN communities c ON c.id = ch.community_id WHERE ch.id = ?', src.id);
    for (const f of all<{ target_id: string; community_id: string; e2ee: number }>('SELECT f.target_id, t.community_id, c.e2ee FROM channel_follows f JOIN channels t ON t.id = f.target_id JOIN communities c ON c.id = t.community_id WHERE f.source_id = ?', src.id)) {
      if (f.e2ee) continue; // never copy plaintext into an encrypted community
      const id = randomUUID();
      run('INSERT INTO messages (id, channel_id, author_id, content, nonce, created_at, rev, crosspost) VALUES (?,?,?,?,?,?,?,?)', id, f.target_id, authorId, content, null, now(), nextRev(), JSON.stringify({ community: from.community, channel: from.channel, channelId: src.id }));
      broadcast(f.community_id, { type: 'message.create', message: msgById(id) });
    }
  }

  // ---------- features with a module of their own ----------
  const deps: Deps = { one, all, run, tx, str, jbody: (req) => jbody(req), lim, channelFor, can, requirePerm, audit, announce: broadcast,
    canSee: (ch, uid) => chanAccess(ch, uid, 'view'), canSend: (ch, uid) => chanAccess(ch, uid, 'send'), member: (cid, uid) => !!role(cid, uid), admin: (cid, uid) => /^(owner|admin)$/.test(role(cid, uid) ?? ''),
    mayPost: (cid, uid) => { notTimedOut(cid, uid); settledIn(cid, uid); }, check: (ch, uid, text) => automod(ch, uid, text, false),
    tell: (uid, event, about) => { notifyUser(uid, event); if (!watching(uid) && !one("SELECT 1 FROM users WHERE id = ? AND presence = 'dnd'", uid)) pushUser(uid, { ...about, dm: false, mention: true, crowd: false }); } };
  const front = createFront(deps), forum = createForum(deps), library = createLibrary(deps), guides = createGuides(deps), events = createEvents(deps, publicUrl ?? ''), catchup = createCatchup(deps, (uid) => events.upcoming(uid), roleIdsOf);
  /** Everybody who may see a channel. Reads people once instead of once each; the rule itself is the same as everywhere. */
  const viewers = (ch: { id: string; community_id: string }, planned?: Map<string, Override[]>) => {
    const roles = new Map<string, Set<string>>(); for (const x of all<any>('SELECT user_id, role_id FROM member_roles WHERE community_id = ?', ch.community_id)) (roles.get(x.user_id) ?? roles.set(x.user_id, new Set()).get(x.user_id)!).add(x.role_id);
    const none = new Set<string>(), door = doorOf(ch.id, planned); return new Set(all<any>('SELECT m.user_id AS id, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? AND u.is_bot = 0 AND u.deleted_at IS NULL', ch.community_id).filter((x) => through(door, { uid: x.id, rank: x.role, roles: () => roles.get(x.id) ?? none, young: () => young(x.id) }, 'view').ok).map((x) => x.id as string));
  };
  const shelf = createShelf({ ...deps, notify: notifyUser, big: (req) => bigBody(req) });
  const rooms = createRooms({ ...deps, viewers, restricted, big: (req) => bigBody(req), notify: notifyUser });
  /** Admins judge every report. Somebody trusted with reports sees those from channels they can open, and none about themselves. */
  const mayJudge = (uid: string, cid: string, about: string, channel?: string | null) => role(cid, uid) !== 'member' || (about !== uid && !!channel && chanAccess({ id: channel, community_id: cid }, uid, 'view'));
  /** People in a call they may no longer hear leave it. */
  const clearCalls = (cid: string) => { for (const peer of sockets) if (peer.voiceCommunity === cid && peer.userId && peer.voiceChannel && !chanAccess({ id: peer.voiceChannel, community_id: cid }, peer.userId, 'view')) voiceLeave(peer); };
  function removeMember(cid: string, actor: string, target: string, action: 'member.ban' | 'member.kick') {
    run('DELETE FROM members WHERE community_id = ? AND user_id = ?', cid, target); front.forget(cid, target); events.forget(target, cid); mlsLeft(cid, target); voiceDropFromCommunity(target, cid); audit(cid, actor, action, target);
    notifyUser(target, { type: 'community.removed', communityId: cid }); broadcast(cid, { type: 'member.leave', communityId: cid, userId: target });
  }
  const bulk = createBulk({ ...deps, viewers, requireRole, remove: (cid, actor, target) => removeMember(cid, actor, target, 'member.kick'), hush: (cid, uid) => voiceDropFromCommunity(uid, cid), settle: (cid) => { clearCalls(cid); broadcast(cid, { type: 'layout', communityId: cid }); },
    mayActOn: (cid, actor, target, self) => { if (self && actor === target) return; if (RANK[role(cid, target)!] >= RANK[role(cid, actor) === 'owner' ? 'owner' : 'admin']) throw new HttpError(403, 'cannot act on equal or higher role'); checkRank(cid, actor, target); } });
  const papers = createPapers({ ...deps, viewers, notify: notifyUser, big: (req) => bigBody(req) });
  const roles = createRoles(deps, { settle: (cid) => { clearCalls(cid); broadcast(cid, { type: 'layout', communityId: cid }); }, mayActOn: (cid, actor, target) => { if (RANK[role(cid, target)!] >= RANK[role(cid, actor) === 'owner' ? 'owner' : 'admin']) throw new HttpError(403, 'cannot act on equal or higher role'); checkRank(cid, actor, target); } });
  const inspector = createInspector({ ...deps, accessTo, rolesOf: roleIdsOf, rank: role, restricted, readRules, perms: PERMS });

  // ---------- HTTP ----------
  const json = (res: ServerResponse, status: number, data: unknown, extra: Record<string, string> = {}) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra });
    res.end(JSON.stringify(data));
  };
  /** Key changes of a large rune carry an entry for every device in it. */
  const bigBody = (req: IncomingMessage) => jbody(req, 4 * 1024 * 1024);
  async function jbody(req: IncomingMessage, limit = 64 * 1024): Promise<any> {
    const buf = await readBody(req, limit);
    if (!buf.length) return {};
    try { const v = JSON.parse(buf.toString('utf8')); return v && typeof v === 'object' ? v : {}; } catch { throw new HttpError(400, 'invalid json'); }
  }

  const bridge = createBridge({ one, all, run, tx, str, jbody, lim, audit, secretFile: join(dataDir, 'bridge-secret'), announce: (cid) => broadcast(cid, { type: 'layout', communityId: cid }) });
  const oauth = createOauth({ one, all, run, lim, str, jbody, audit,
    profile: (id) => { const u = one<any>('SELECT * FROM users WHERE id = ?', id)!; return { id: u.id, username: u.username, displayName: u.display_name ?? null, badges: badgeList(u.badges) }; },
    communities: (id) => all("SELECT c.id, c.name, m.role FROM communities c JOIN members m ON m.community_id = c.id WHERE m.user_id = ? AND c.kind = 'community' ORDER BY c.name", id) });
  const decent = (name: string) => { if (crude(name)) throw new HttpError(400, 'Please pick a different name'); };
  const freeName = (v: unknown) => {
    const username = validName(v); decent(username);
    if (RESERVED.has(username.toLowerCase()) || /^(deleted_|banned_|wh_|demo_)/i.test(username)) throw new HttpError(400, 'that username is reserved');
    if (one('SELECT 1 FROM users WHERE username = ?', username)) throw new HttpError(409, 'username taken');
    return username;
  };
  const signin = createSignin({ one, all, run, tx, lim, str, jbody, audit, authUser, checkPassword, newSession, freeName, joinOfficial, file: join(dataDir, 'signin.json'), base, publicUrl, callbackUrl: movedFrom, send: opts.sendMail, fetchBase: opts.signinBase,
    signOutEverywhere: (id) => { run('DELETE FROM sessions WHERE user_id = ?', id); dropUserSockets(id); },
    canRegister: (ip) => { if (registration === 'closed') throw new HttpError(403, 'registration is closed'); lim(`reg:${network(ip)}`, regPerHour, 3600_000); lim('reg:all', 5000, 3600_000); } });
  async function api(req: IncomingMessage, url: URL, ip: string): Promise<readonly [number, unknown] | Raw> {
    const method = req.method!; const path = url.pathname;
    let r = null as RegExpMatchArray | null;
    const m = (re: string) => (r = path.match(new RegExp('^' + re + '$')));
    const auth = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : undefined;
    lim(`api:${ip}`, 600, 60_000);

    if (method === 'GET' && path === '/config') return [200, { name: 'Converune', registration, iceServers, passkeys:!!keys, signin: signin.config(), sfu:!!media, gifs: !!gifKey, limits: { upload: MAX_UPLOAD, message: 4000 }, voiceCap: VOICE_CAP, stageCap }];

    if (method === 'POST' && path === '/register') {
      if (registration === 'closed') throw new HttpError(403, 'registration is closed');
      const b = await jbody(req);
      // Guests often arrive together from one school, home or phone network, so they get more room than full accounts.
      if (b.quick === true) lim(`guest:${network(ip)}`, regPerHour * 4, 3600_000); else lim(`reg:${network(ip)}`, regPerHour, 3600_000);
      lim('reg:all', 5000, 3600_000);
      if (b.quick === true) {
        // A guest: a name is enough. There is no password until the person sets one, so nobody can sign in to it elsewhere.
        if (b.invite !== undefined && !findInvite(String(b.invite))) throw new HttpError(404, 'invalid invite');
        const shown = str(b.name, 1, 40, 'name'); decent(shown); const plain = shown.normalize('NFKD').replace(/[^A-Za-z0-9_]+/g, '').slice(0, 26);
        const free = (n: string) => n.length >= 3 && !RESERVED.has(n.toLowerCase()) && !/^(deleted_|banned_|wh_|demo_)/i.test(n) && !one('SELECT 1 FROM users WHERE username = ?', n);
        const stem = plain.length >= 3 && !/^(deleted_|banned_|wh_|demo_)/i.test(plain) ? plain : 'guest';
        let username = plain; while (!free(username)) username = stem + randomInt(100, 100_000);
        const id = randomUUID();
        run('INSERT INTO users (id, username, pw_hash, created_at, display_name, pw_unset) VALUES (?,?,?,?,?,1)', id, username, 'unset', now(), shown === username ? null : shown);
        joinOfficial(id);
        return [201, { token: newSession(id, req.headers['user-agent']), user: { id, username } }];
      }
      const username = validName(b.username); decent(username);
      const demo = b.ephemeral === true; // throwaway accounts for the website's live encryption demo; swept automatically
      if (RESERVED.has(username.toLowerCase()) || /^(deleted_|banned_|wh_)/i.test(username) || (/^demo_/i.test(username) !== demo)) throw new HttpError(400, 'that username is reserved');
      const pw = str(b.password, 10, 200, 'password (min 10 characters)');
      if (one('SELECT 1 FROM users WHERE username = ?', username)) throw new HttpError(409, 'username taken');
      const id = randomUUID(), recoveryCode = newRecoveryCode();
      run('INSERT INTO users (id, username, pw_hash, created_at, recovery_hash, ephemeral) VALUES (?,?,?,?,?,?)', id, username, await hashPassword(username, pw), now(), sha(recoveryCode.replace(/-/g, '')), demo ? 1 : 0);
      if (!demo) joinOfficial(id);
      return [201, { token: newSession(id, req.headers['user-agent']), user: { id, username }, recoveryCode }];
    }
    if ((method === 'GET' || method === 'POST') && m(`/device-links/${ID}`)) {
      lim(`auth:${ip}`, 20, 60_000);
      const u = linkOwner(r![1]); if (!u) throw new HttpError(404, 'This code has run out. Make a new one on your other device');
      if (method === 'GET') return [200, { username: u.username }];
      deviceLinks.delete(sha(r![1]));
      const token = newSession(u.id, req.headers['user-agent']);
      notifyUser(u.id, { type: 'device.signin' });
      return [201, { token, user: { id: u.id, username: u.username } }];
    }
    // Only a total: never who, or who is online. Demo and removed accounts and bots do not count.
    if (method === 'GET' && path === '/people') return [200, { people: one<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL AND is_bot = 0 AND ephemeral = 0')!.n }];
    if (method === 'GET' && m(`/invites/${ID}`)) {
      lim(`invite:${ip}`, 60, 60_000);
      const card = inviteCard(r![1]); if (!card) throw new HttpError(404, 'invalid invite');
      return [200, { ...card, registration }];
    }
    if (keys && method === 'POST' && path === '/passkeys/options') {
      lim(`auth:${ip}`,20,60000);
      return [200,await keys.loginOptions()];
    }
    if (keys && method === 'POST' && path === '/passkeys/login') {
      lim(`auth:${ip}`,20,60000);
      const b = await jbody(req);
      const id = await keys.verify(b);
      const u = one('SELECT * FROM users WHERE id=? AND deleted_at IS NULL AND is_bot=0 AND suspended=0',id);
      if (!u) throw new HttpError(401,'Account unavailable');
      if (u.totp_enabled) {
        lim('second:'+id,10,600000);
        const step = totpVerify(u.totp_secret,String(b.totp ?? ''));
        if (step === null || step <= u.totp_last_step) throw new HttpError(401,'Enter your current two-factor code, then use your passkey again',{totp:true});
        run('UPDATE users SET totp_last_step=? WHERE id=?',step,id);
      }
      return [200,{token:newSession(id,req.headers['user-agent'])}];
    }
    if (method === 'POST' && path === '/login') {
      lim(`auth:${ip}`, 20, 60_000);
      const b = await jbody(req);
      const uname = String(b.username ?? '');
      const failKey = `fail:${uname.toLowerCase()}`;
      if (limited && limiter.count(failKey, 900_000) >= 10) throw new HttpError(429, 'too many failed attempts, try again later');
      const u = one<any>('SELECT * FROM users WHERE username = ? AND deleted_at IS NULL AND is_bot = 0', uname);
      const ok = await checkPassword(u, b.password);
      if (!u || !ok) { limiter.add(failKey); throw new HttpError(401, 'That username and password do not match'); }
      if (u.suspended) throw new HttpError(403, 'this account is suspended');
      if (u.totp_enabled) {
        if (!b.totp) throw new HttpError(401, 'two-factor code required', { totp: true });
        const step = totpVerify(u.totp_secret, String(b.totp));
        if (step === null || step <= u.totp_last_step) { limiter.add(failKey); throw new HttpError(401, 'invalid two-factor code', { totp: true }); }
        run('UPDATE users SET totp_last_step = ? WHERE id = ?', step, u.id);
      }
      return [200, { token: newSession(u.id, req.headers['user-agent']), user: { id: u.id, username: u.username } }];
    }
    if (method === 'POST' && path === '/recover') {
      lim(`rec:${ip}`, 5, 3600_000);
      const b = await jbody(req);
      const uname = String(b.username ?? ''), failKey = `fail:${uname.toLowerCase()}`;
      if (limited && limiter.count(failKey, 900_000) >= 10) throw new HttpError(429, 'too many failed attempts, try again later');
      const pw = str(b.newPassword, 10, 200, 'new password (min 10 characters)');
      const u = one<any>('SELECT * FROM users WHERE username = ? AND deleted_at IS NULL AND is_bot = 0 AND suspended = 0', uname);
      const given = Buffer.from(sha(String(b.recoveryCode ?? '').toLowerCase().replace(/[\s-]/g, '')));
      const real = Buffer.from(u?.recovery_hash ?? '0'.repeat(64));
      if (!u || !u.recovery_hash || given.length !== real.length || !timingSafeEqual(given, real)) { limiter.add(failKey); throw new HttpError(401, 'invalid recovery details'); }
      const recoveryCode = newRecoveryCode();
      const changed = run('UPDATE users SET pw_hash = ?, totp_enabled = 0, totp_secret = NULL, recovery_hash = ? WHERE id = ? AND recovery_hash=? AND deleted_at IS NULL AND suspended=0', await hashPassword(u.username, pw), sha(recoveryCode.replace(/-/g, '')), u.id,u.recovery_hash);
      if (!changed.changes) throw new HttpError(401,'invalid recovery details');
      run('DELETE FROM passkeys WHERE user_id=?',u.id);
      run('DELETE FROM sessions WHERE user_id = ?', u.id); dropUserSockets(u.id);
      return [200, { token: newSession(u.id, req.headers['user-agent']), user: { id: u.id, username: u.username }, recoveryCode }];
    }

    // Public webhook ingestion (the token in the URL is the credential).
    if (method === 'POST' && m(`/webhooks/${ID}/([\\w-]+)`)) {
      const wh = one<any>('SELECT * FROM webhooks WHERE id = ?', r![1]);
      const given = Buffer.from(sha(r![2])), real = Buffer.from(wh?.token_hash ?? '0'.repeat(64));
      if (!wh || !timingSafeEqual(given, real)) throw new HttpError(404, 'not found');
      lim(`wh:${wh.id}`, 60, 60_000);
      if (!role(wh.community_id, wh.bot_user_id)) throw new HttpError(410, 'webhook bot was removed from the rune');
      const b = await jbody(req);
      return postMessage({ id: wh.bot_user_id }, { id: wh.channel_id, community_id: wh.community_id, kind: 'text' }, { content: b.content });
    }

    if (path.startsWith('/bridge/')) return bridge.bot(req, method, path, url, auth, ip);
    { const out = await signin.open(req, method, path, url, auth, ip); if (out) return out; }
    { const out = await oauth.open(req, method, path, auth, ip); if (out) return out; }
    const user = authUser(auth);
    if (!user) throw new HttpError(401, 'authentication required');
    if (path.startsWith('/oauth/')) return oauth.account(req, method, path, url, user);
    const fullUser = () => one<any>('SELECT * FROM users WHERE id = ?', user.id)!;
    { const out = await events.handle(req, method, path, user) ?? await catchup.handle(req, method, path, user) ?? await guides.handle(req, method, path, url, user) ?? await front.handle(req, method, path, user) ?? await shelf.handle(req, method, path, user) ?? await forum.handle(req, method, path, url, user) ?? await roles.handle(req, method, path, user) ?? await papers.handle(req, method, path, url, user) ?? await library.handle(req, method, path, url, user) ?? await rooms.handle(req, method, path, url, user) ?? await bulk.handle(req, method, path, url, user) ?? await inspector.handle(req, method, path, url, user); if (out) return out; }

    // ---- account ----
    if (path === '/me/email' || path.startsWith('/me/linked/')) { if (user.is_bot) throw new HttpError(403, 'not for bots'); const out = await signin.account(req, method, path, fullUser(), ip); if (out) return out; }
    if (keys && method === 'GET' && path === '/me/passkeys') return [200,{keys:keys.list(user.id)}];
    if (method === 'POST' && (path === '/me/recovery-code' || (keys && ['/me/passkeys/options','/me/passkeys/register','/me/passkeys/remove'].includes(path)))) {
      lim('manage-keys:'+user.id,12,600000);
      const b = await jbody(req), u = fullUser();
      const valid = () => authUser(auth)?.id === u.id && !u.is_bot;
      if (keys && path === '/me/passkeys/register') {
        await keys.enroll(user.id,user.token_hash,b,valid);
        return [201,{ok:true}];
      }
      if (!await checkPassword(u,b.password) || !valid()) throw new HttpError(401,'Invalid password');
      const current = fullUser();
      if (current.pw_hash !== u.pw_hash) throw new HttpError(401,'Sign in again');
      if (current.totp_enabled) {
        const step = totpVerify(current.totp_secret,String(b.totp ?? ''));
        if (step === null || step <= current.totp_last_step) throw new HttpError(401,'Enter a fresh two-factor code');
        run('UPDATE users SET totp_last_step=? WHERE id=?',step,user.id);
      }
      if (path === '/me/recovery-code') {
        const recoveryCode = newRecoveryCode();
        run('UPDATE users SET recovery_hash=? WHERE id=?',sha(recoveryCode.replace(/-/g,'')),user.id);
        return [200,{recoveryCode}];
      }
      if (path === '/me/passkeys/remove') {
        run('DELETE FROM passkeys WHERE user_id=? AND id=?',user.id,String(b.id));
        return [200,{ok:true}];
      }
      return [200,await keys!.enrollment(user.id,u.username,user.token_hash)];
    }
    if (method === 'POST' && path === '/logout') { run('DELETE FROM sessions WHERE token_hash = ?', user.token_hash); dropSessionSockets(user.token_hash); return [200, { ok: true }]; }
    if (method === 'GET' && path === '/me' && !user.is_bot) keepSession(user.token_hash, user.id);
    if (method === 'GET' && path === '/me') { const p = phase(); if (p && !user.is_bot) setBadge(user.id, p); } // being here is what earns it
    if (method === 'GET' && path === '/me' && !user.is_bot) earnRelics(user.id);
    if (method === 'GET' && path === '/me') return [200, { user: me(fullUser()) }];
    if (method === 'PUT' && path === '/me/colors') {
      const c = (await jbody(req)).colors;
      if (c !== null && !(Array.isArray(c) && c.length === 2 && c.every((x) => typeof x === 'string' && /^#[0-9a-fA-F]{6}$/.test(x)))) throw new HttpError(400, 'two colours like #5B86FF, or none');
      run('UPDATE users SET colors = ? WHERE id = ?', c ? c.join(',') : null, user.id);
      return [200, { colors: c }];
    }
    // ---- emoji, stickers and sounds from any of your runes, anywhere ----
    if (method === 'GET' && path === '/me/emojis') return [200, { emojis: all<any>('SELECT e.id, e.name, e.sticker, e.community_id AS communityId FROM emojis e JOIN members m ON m.community_id = e.community_id AND m.user_id = ? ORDER BY e.community_id, e.name', user.id).map((e) => ({ ...e, sticker: !!e.sticker })) }];
    if (method === 'GET' && path === '/me/sounds') return [200, { sounds: all('SELECT s.id, s.name, s.community_id AS communityId, c.name AS rune FROM sounds s JOIN communities c ON c.id = s.community_id JOIN members m ON m.community_id = s.community_id AND m.user_id = ? ORDER BY c.name, s.name', user.id) }];
    if (method === 'PUT' && path === '/me/join-sound') {
      const id = (await jbody(req)).soundId;
      if (id !== null && !one('SELECT 1 FROM sounds s JOIN members m ON m.community_id = s.community_id AND m.user_id = ? WHERE s.id = ?', user.id, String(id))) throw new HttpError(404, 'no such sound');
      run('UPDATE users SET join_sound = ? WHERE id = ?', id === null ? null : String(id), user.id);
      return [200, { joinSound: id }];
    }
    // Somebody in a rune takes one of its emoji somewhere else. From then on the people there can see it; nobody else can.
    if (method === 'POST' && m(`/channels/${ID}/borrow`)) {
      const ch = channelFor(r![1], user.id), ids = (await jbody(req)).ids;
      if (!chanAccess(ch, user.id, 'send')) throw new HttpError(403, 'you cannot post here');
      if (!Array.isArray(ids) || ids.length > 30) throw new HttpError(400, 'bad list');
      lim(`borrow:${user.id}`, 120, 60_000);
      for (const id of ids) borrow(String(id), ch.community_id, user.id);
      return [200, { ok: true }];
    }
    if (method === 'PUT' && m(`/communities/${ID}/me/image`)) {
      requireRole(r![1], user.id, 'member'); assertCommunity(r![1]); lim(`img:${user.id}`, 10, 60_000);
      const { buf, mime } = await profilePicture(req, 'avatar');
      run('INSERT OR REPLACE INTO member_images (community_id, user_id, mime, data, updated_at) VALUES (?,?,?,?,?)', r![1], user.id, mime, buf, now());
      broadcast(r![1], { type: 'avatar', userId: user.id });
      return [200, { updatedAt: now() }];
    }
    if (method === 'DELETE' && m(`/communities/${ID}/me/image`)) {
      requireRole(r![1], user.id, 'member'); run('DELETE FROM member_images WHERE community_id = ? AND user_id = ?', r![1], user.id);
      broadcast(r![1], { type: 'avatar', userId: user.id }); return [200, { ok: true }];
    }
    if (method === 'PUT' && path === '/me/relic') {
      const want = (await jbody(req)).relic;
      if (want !== null && !one('SELECT 1 FROM relics WHERE user_id = ? AND relic = ?', user.id, String(want))) throw new HttpError(400, 'you do not have that relic');
      run('UPDATE users SET relic_worn = ? WHERE id = ?', want === null ? '' : String(want), user.id);
      return [200, { relic: want === null ? null : String(want) }];
    }
    if (method === 'PUT' && path === '/me/status') {
      const s = (await jbody(req)).status;
      const status = s == null || s === '' ? null : str(s, 1, 80, 'status');
      run('UPDATE users SET status = ? WHERE id = ?', status, user.id);
      presence(user.id, true);
      return [200, { status }];
    }
    if (method === 'PUT' && path === '/me/presence') {
      const mode = String((await jbody(req)).mode);
      if (!['online', 'idle', 'dnd', 'invisible'].includes(mode)) throw new HttpError(400, 'invalid presence');
      run('UPDATE users SET presence = ? WHERE id = ?', mode, user.id);
      presence(user.id, true);
      return [200, { presence: mode }];
    }
    if (method === 'PUT' && path === '/me/profile') {
      const b = await jbody(req);
      const old = one<any>('SELECT bio, display_name, pronouns FROM users WHERE id = ?', user.id);
      const field = (name: string, prev: string | null, max: number) =>
        b[name] === undefined ? prev : b[name] == null || b[name] === '' ? null : str(b[name], 1, max, name);
      const bio = field('bio', old.bio, 300), displayName = field('displayName', old.display_name, 40), pronouns = field('pronouns', old.pronouns, 40);
      if (displayName && displayName !== old.display_name) decent(displayName);
      run('UPDATE users SET bio = ?, display_name = ?, pronouns = ? WHERE id = ?', bio, displayName, pronouns, user.id);

      return [200, { bio, displayName, pronouns }];
    }
    if (method === 'PUT' && m(`/communities/${ID}/nickname`)) {
      requireRole(r![1], user.id, 'member');
      const b = await jbody(req);
      const nickname = b.nickname == null || b.nickname === '' ? null : str(b.nickname, 1, 32, 'nickname');
      if (nickname) decent(nickname);
      run('UPDATE members SET nickname = ? WHERE community_id = ? AND user_id = ?', nickname, r![1], user.id);
      broadcast(r![1], { type: 'member.update', communityId: r![1], userId: user.id, nickname });
      return [200, { nickname }];
    }
    if (method === 'PATCH' && m(`/channels/${ID}`)) {
      const ch = one<any>('SELECT id, community_id FROM channels WHERE id = ?', r![1]);
      if (!ch) throw new HttpError(404, 'not found');
      assertCommunity(ch.community_id); requirePerm(ch.community_id, user.id, 'manage_channels');
      const b = await jbody(req);
      const cur = one<any>('SELECT name, topic, slowmode, nsfw FROM channels WHERE id = ?', ch.id)!;
      const name = b.name === undefined ? cur.name : channelName(b.name);
      const topic = b.topic === undefined ? cur.topic : (b.topic === null || b.topic === '' ? null : str(b.topic, 1, 256, 'topic'));
      const slowmode = b.slowmode === undefined ? cur.slowmode : Number(b.slowmode);
      if (!Number.isInteger(slowmode) || slowmode < 0 || slowmode > 21600) throw new HttpError(400, 'invalid slowmode (0 to 21600 seconds)');
      if (b.nsfw && !cur.nsfw && young(user.id)) throw new HttpError(403, 'Only adults can make a channel age-restricted');
      const nsfw = b.nsfw === undefined ? cur.nsfw : (b.nsfw ? 1 : 0);
      run('UPDATE channels SET name = ?, topic = ?, slowmode = ?, nsfw = ? WHERE id = ?', name, topic, slowmode, nsfw, ch.id);
      audit(ch.community_id, user.id, 'channel.update', ch.id, name);
      if (b.expireHours !== undefined) setExpiry(ch.id, b.expireHours);
      const channel = { id: ch.id, name, topic, slowmode, nsfw: !!nsfw, expireHours: one<any>('SELECT expire_hours AS h FROM channels WHERE id = ?', ch.id).h };
      broadcast(ch.community_id, { type: 'channel.update', communityId: ch.community_id, channel });
      return [200, channel];
    }


    if (method === 'PUT' && m(`/communities/${ID}/join-policy`)) {
      const b = await jbody(req), cid = r![1];
      assertCommunity(cid); requireRole(cid,user.id,'admin');
      const limit = Number(b.perMinute), pause = Number(b.pauseMinutes);
      if (!Number.isInteger(limit) || limit<0 || limit>1000 || ![0,15,60,1440].includes(pause)) throw new HttpError(400,'invalid join limits');
      const until = pause ? now()+pause*60000 : null;
      run('UPDATE communities SET join_limit=?,paused_until=? WHERE id=?',limit,until,cid);
      audit(cid,user.id,'join.policy',cid,JSON.stringify({limit,until}));
      return [200,{limit,until}];
    }
    if (method === 'GET' && m(`/communities/${ID}/join-policy`)) {
      requireRole(r![1],user.id,'admin');
      return [200,one<any>('SELECT join_limit AS rate,paused_until AS until FROM communities WHERE id=?',r![1])];
    }
    if (['GET', 'POST', 'DELETE'].includes(method) && m(`/channels/${ID}/bridge`)) {
      const ch = one<any>('SELECT ch.id, ch.community_id, ch.kind, c.e2ee FROM channels ch JOIN communities c ON c.id = ch.community_id WHERE ch.id = ?', r![1]);
      if (!ch) throw new HttpError(404, 'not found');
      assertCommunity(ch.community_id); requirePerm(ch.community_id, user.id, 'manage_channels');
      return bridge.owner(method, ch, user.id);
    }
    if ((method === 'GET' || method === 'PUT') && m(`/channels/${ID}/overrides`)) {
      const ch = one<any>('SELECT id, community_id FROM channels WHERE id = ?', r![1]);
      if (!ch) throw new HttpError(404, 'not found');
      assertCommunity(ch.community_id); requirePerm(ch.community_id, user.id, 'manage_channels');
      if (method === 'GET') return [200, { overrides: all('SELECT role_id AS roleId, view, send FROM channel_overrides WHERE channel_id = ?', ch.id) }];
      const clean = readRules(ch.community_id, (await jbody(req)).overrides);
      tx(() => { run('DELETE FROM channel_overrides WHERE channel_id = ?', ch.id); for (const o of clean) if (o.view || o.send) run('INSERT OR REPLACE INTO channel_overrides (channel_id, role_id, view, send) VALUES (?,?,?,?)', ch.id, o.role_id, o.view, o.send); });
      for (const peer of sockets) if (peer.voiceChannel === ch.id && peer.userId && !chanAccess(ch,peer.userId,'view')) voiceLeave(peer);
      audit(ch.community_id, user.id, 'channel.overrides', ch.id);
      broadcast(ch.community_id, { type: 'layout', communityId: ch.community_id });
      return [200, { ok: true }];
    }

    // ---- rules, welcome and auto-moderation ----
    if (method === 'POST' && m(`/communities/${ID}/accept-rules`)) {
      requireRole(r![1], user.id, 'member'); assertCommunity(r![1]);
      run('UPDATE members SET rules_accepted_at = ? WHERE community_id = ? AND user_id = ?', now(), r![1], user.id);
      return [200, { ok: true }];
    }
    if (method === 'GET' && m(`/communities/${ID}/onboarding`)) {
      requireRole(r![1], user.id, 'member'); assertCommunity(r![1]);
      const c = one<any>('SELECT rules, welcome, rules_required_at, questions, verification FROM communities WHERE id = ?', r![1])!;
      const mm = one<any>('SELECT joined_at, rules_accepted_at FROM members WHERE community_id = ? AND user_id = ?', r![1], user.id)!;
      const picks = all<any>("SELECT id, name, color, icon FROM roles WHERE community_id = ? AND self_assign = 1 AND perms = '' ORDER BY position, rowid", r![1]);
      const have = new Set(roleIdsOf(r![1], user.id));
      return [200, { newMember: role(r![1], user.id) === 'member' && mm.joined_at > now() - 3600_000, front: front.hasSteps(r![1], user.id), pickRoles: picks.map((x) => ({ ...x, mine: have.has(x.id) })), questions: (JSON.parse(c.questions) as any[]).map((q) => ({ ...q, options: q.options.filter((o: any) => picks.some((x) => x.id === o.roleId)) })).filter((q) => q.options.length), verification: c.verification, rules: c.rules, welcome: c.welcome, required: !!c.rules_required_at, mustAccept: !!c.rules_required_at && mm.joined_at >= c.rules_required_at && !mm.rules_accepted_at && role(r![1], user.id) === 'member' }];
    }
    if (method === 'PUT' && m(`/communities/${ID}/my-roles`)) {
      // Members choose among roles the admins marked as pickable. Those roles grant no permissions; channel overrides may still open channels to them.
      requireRole(r![1], user.id, 'member'); assertCommunity(r![1]);
      lim(`myroles:${user.id}`, 30, 60_000);
      const b = await jbody(req);
      const want = new Set<string>(Array.isArray(b.roles) ? b.roles.slice(0, 25).map(String) : []);
      const pickable = new Set(all<{ id: string }>("SELECT id FROM roles WHERE community_id = ? AND self_assign = 1 AND perms = ''", r![1]).map((x) => x.id));
      if ([...want].some((x) => !pickable.has(x))) throw new HttpError(400, 'you cannot pick that role');
      tx(() => { for (const id of pickable) { run('DELETE FROM member_roles WHERE community_id = ? AND user_id = ? AND role_id = ?', r![1], user.id, id); if (want.has(id)) run('INSERT INTO member_roles (community_id, user_id, role_id) VALUES (?,?,?)', r![1], user.id, id); } });
      for (const peer of sockets) if (peer.userId === user.id && peer.voiceCommunity === r![1] && peer.voiceChannel && !chanAccess({ id: peer.voiceChannel, community_id: r![1] }, user.id, 'view')) voiceLeave(peer);
      audit(r![1], user.id, 'member.self-roles', user.id, want.size + ' roles'); broadcast(r![1], { type: 'layout', communityId: r![1] });
      return [200, { roles: roleIdsOf(r![1], user.id) }];
    }
    if (method === 'PUT' && m(`/communities/${ID}/onboarding`)) {
      assertCommunity(r![1]); requireRole(r![1], user.id, 'admin');
      const b = await jbody(req);
      const rules = b.rules ? str(b.rules, 1, 2000, 'rules') : null, welcome = b.welcome ? str(b.welcome, 1, 500, 'welcome') : null;
      const was = one<any>('SELECT rules_required_at FROM communities WHERE id = ?', r![1])!.rules_required_at;
      const required = b.required === true && !!rules ? (was ?? now()) : null;
      if (b.verification !== undefined && ![0, 1, 2].includes(b.verification)) throw new HttpError(400, 'invalid verification level');
      let questions: string | null = null;
      if (b.questions !== undefined) {
        if (!Array.isArray(b.questions) || b.questions.length > 5) throw new HttpError(400, 'up to 5 questions');
        const pickable = new Set(all<{ id: string }>("SELECT id FROM roles WHERE community_id = ? AND self_assign = 1 AND perms = ''", r![1]).map((x) => x.id));
        questions = JSON.stringify(b.questions.map((q: any) => {
          if (!Array.isArray(q?.options) || q.options.length < 1 || q.options.length > 10) throw new HttpError(400, 'each question needs 1 to 10 answers');
          return { title: str(q.title, 1, 100, 'question'), options: q.options.map((o: any) => {
            if (!pickable.has(String(o?.roleId))) throw new HttpError(400, 'answers must point to a role members can pick');
            return { label: str(o.label, 1, 50, 'answer'), roleId: String(o.roleId) };
          }) };
        }));
      }
      run('UPDATE communities SET rules = ?, welcome = ?, rules_required_at = ?, questions = COALESCE(?, questions), verification = COALESCE(?, verification) WHERE id = ?', rules, welcome, required, questions, b.verification ?? null, r![1]);
      audit(r![1], user.id, 'onboarding.update', r![1], required ? 'rules required' : 'rules optional');
      return [200, { ok: true }];
    }
    if ((method === 'GET' || method === 'PUT') && m(`/communities/${ID}/automod`)) {
      assertCommunity(r![1]); requireRole(r![1], user.id, 'admin');
      const cur = readAutomod(one<any>('SELECT automod FROM communities WHERE id = ?', r![1])!.automod);
      if (method === 'GET') return [200, { ...cur, encrypted: isE2eeCommunity(r![1]) }];
      const b = { ...cur, ...await jbody(req) }; // settings left out keep their value
      const words = (Array.isArray(b.words) ? b.words : []).map((w: unknown) => String(w).trim().toLowerCase()).filter((w: string) => w.replace(/\*/g, '').length >= 2 && w.length <= 32).slice(0, 200);
      const int = (v: unknown, max: number) => Math.min(Math.max(Math.trunc(Number(v)) || 0, 0), max);
      const ids = new Set(all<{ id: string }>('SELECT id FROM roles WHERE community_id = ? AND self_assign = 0', r![1]).map((x) => x.id)); // self-picked roles must not switch moderation off
      const exemptRoles = (Array.isArray(b.exemptRoles) ? b.exemptRoles : []).map(String).filter((x: string) => ids.has(x));
      run('UPDATE communities SET automod = ? WHERE id = ?', JSON.stringify({ words, blockLinks: !!b.blockLinks, blockInvites: !!b.blockInvites, maxMentions: int(b.maxMentions, 50), maxCaps: int(b.maxCaps, 100), spam: !!b.spam, timeoutMinutes: int(b.timeoutMinutes, 1440), exemptRoles }), r![1]);
      audit(r![1], user.id, 'automod.update', r![1]);
      return [200, { ok: true }];
    }
    // ---- soundboard ----
    if (method === 'GET' && m(`/communities/${ID}/sounds`)) {
      requireRole(r![1], user.id, 'member'); assertCommunity(r![1]);
      return [200, { sounds: all<any>('SELECT id, name FROM sounds WHERE community_id = ? ORDER BY name', r![1]) }];
    }
    if (method === 'POST' && m(`/communities/${ID}/sounds`)) {
      requirePerm(r![1], user.id, 'manage_sounds'); assertCommunity(r![1]); lim(`snd:${user.id}`, 20, 60_000);
      const name = url.searchParams.get('name') ?? '';
      if (!/^[A-Za-z0-9_]{2,32}$/.test(name)) throw new HttpError(400, 'sound names are 2 to 32 letters, numbers or underscores');
      const buf = await readBody(req, 200 * 1024), mime = sniffAudio(buf);
      if (!mime) throw new HttpError(415, 'sounds must be MP3, OGG, WAV or WebM audio up to 200 KB');
      if (one<any>('SELECT COUNT(*) AS n FROM sounds WHERE community_id = ?', r![1]).n >= 48) throw new HttpError(400, 'a rune can have at most 48 sounds');
      if (one('SELECT 1 FROM sounds WHERE community_id = ? AND name = ?', r![1], name)) throw new HttpError(409, 'a sound with that name already exists');
      const id = randomUUID();
      run('INSERT INTO sounds (id, community_id, name, mime, data, created_by, created_at) VALUES (?,?,?,?,?,?,?)', id, r![1], name, mime, buf, user.id, now());
      audit(r![1], user.id, 'sound.add', id, name); broadcast(r![1], { type: 'sounds', communityId: r![1] });
      return [201, { id, name }];
    }
    if (method === 'DELETE' && m(`/sounds/${ID}`)) {
      const x = one<any>('SELECT community_id, name FROM sounds WHERE id = ?', r![1]); if (!x) throw new HttpError(404, 'not found');
      requirePerm(x.community_id, user.id, 'manage_sounds'); run('DELETE FROM sounds WHERE id = ?', r![1]); audit(x.community_id, user.id, 'sound.remove', r![1], x.name);
      broadcast(x.community_id, { type: 'sounds', communityId: x.community_id }); return [200, { ok: true }];
    }
    if (method === 'GET' && m(`/sounds/${ID}`)) {
      const x = one<any>('SELECT community_id, mime, data FROM sounds WHERE id = ?', r![1]);
      if (!x || !maySee(r![1], x.community_id, user.id)) throw new HttpError(404, 'not found');
      return { raw: true, status: 200, headers: { 'content-type': x.mime, 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' }, body: Buffer.from(x.data) };
    }
    if (m(`/channels/${ID}/apps`) && ['GET','POST','DELETE'].includes(method)) {
      const b = method === 'GET' ? {} : await jbody(req);
      const ch = channelFor(r![1],user.id);
      assertCommunity(ch.community_id);
      requireRole(ch.community_id,user.id,'admin');
      if (user.is_bot || isE2eeCommunity(ch.community_id) || ch.kind !== 'text') throw new HttpError(403,'Apps require an open text channel');
      if (method === 'GET') return [200,{apps:all('SELECT u.id,u.username FROM command_grants g JOIN users u ON g.bot_id=u.id WHERE g.channel_id=?',ch.id)}];
      const bot = one('SELECT id,username FROM users WHERE username=? AND is_bot=1 AND owner_user_id IS NOT NULL AND deleted_at IS NULL AND suspended=0',String(b.username));
      if (!bot) throw new HttpError(404,'App unavailable');
      if (method === 'POST') {
        if (role(ch.community_id,bot.id)) throw new HttpError(409,'This bot already has rune membership');
        run('INSERT OR IGNORE INTO command_grants VALUES(?,?)',ch.id,bot.id);
      } else {
        run('DELETE FROM command_grants WHERE channel_id=? AND bot_id=?',ch.id,bot.id);
        for (const map of [interactions, forms]) for (const [id,e] of map) if (e.bot === bot.id && e.channel === ch.id) map.delete(id);
      }
      audit(ch.community_id,user.id,method === 'POST'?'app.authorize':'app.revoke',bot.id,ch.id);
      broadcast(ch.community_id,{type:'commands.changed',channelId:ch.id});
      return [200,{ok:true}];
    }
    // Private interactions are single-use, in memory, and delivered only to the initiating account.
    if (method === 'POST' && m(`/interactions/${ID}/reply`)) {
      const text = str((await jbody(req)).content,1,500,'reply');
      const entry = interactions.get(r![1]);
      if (!entry || entry.bot !== user.id || entry.expires <= now()) throw new HttpError(404,'interaction unavailable');
      if (!one('SELECT 1 FROM command_grants WHERE channel_id=? AND bot_id=?',entry.channel,user.id)) channelFor(entry.channel,user.id);
      channelFor(entry.channel,entry.recipient);
      interactions.delete(r![1]);
      notifyUser(entry.recipient,{type:'interaction.reply',id:r![1],channelId:entry.channel,bot:one<any>('SELECT username FROM users WHERE id=?',user.id).username,content:text});
      return [200,{ok:true}];
    }
    // A bot can answer an interaction with a form. The answers go back to that bot only, as a new interaction it can reply to.
    if (method === 'POST' && m(`/interactions/${ID}/form`)) {
      const b = await jbody(req), entry = interactions.get(r![1]);
      if (!entry || entry.bot !== user.id || entry.expires <= now()) throw new HttpError(404, 'interaction unavailable');
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(b.id))) throw new HttpError(400, 'invalid form id');
      const title = str(b.title, 1, 60, 'title'), seen = new Set<string>();
      if (!Array.isArray(b.fields) || !b.fields.length || b.fields.length > 5) throw new HttpError(400, 'a form has 1 to 5 fields');
      const fields: FormField[] = b.fields.map((f: any) => {
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(f?.id)) || seen.has(f.id)) throw new HttpError(400, 'invalid field id'); seen.add(f.id);
        const max = f.max === undefined ? 1000 : Number(f.max); if (!Number.isInteger(max) || max < 1 || max > 2000) throw new HttpError(400, 'invalid field length');
        return { id: String(f.id), label: str(f.label, 1, 60, 'label'), long: f.long === true, required: f.required !== false, max, value: f.value === undefined ? '' : str(f.value, 0, max, 'value') };
      });
      channelFor(entry.channel, entry.recipient);
      interactions.delete(r![1]);
      for (const [k, v] of forms) if (v.expires <= now()) forms.delete(k);
      if (forms.size >= 4096) throw new HttpError(429, 'too many open forms');
      const id = randomUUID(); forms.set(id, { ...entry, expires: now() + 15 * 60_000, customId: String(b.id), fields });
      notifyUser(entry.recipient, { type: 'interaction.form', id, interactionId: r![1], channelId: entry.channel, bot: one<any>('SELECT username FROM users WHERE id = ?', user.id).username, title, fields });
      return [200, { id }];
    }
    if (method === 'POST' && m(`/forms/${ID}`)) {
      const f = forms.get(r![1]); if (!f || f.recipient !== user.id || f.expires <= now()) throw new HttpError(404, 'that form has expired');
      const v = (await jbody(req)).values ?? {}, values: Record<string, string> = Object.create(null);
      for (const x of f.fields) { const t = typeof v[x.id] === 'string' ? v[x.id].trim() : ''; if (x.required && !t) throw new HttpError(400, 'fill in ' + x.label); if (t.length > x.max) throw new HttpError(400, x.label + ' is too long'); values[x.id] = t; }
      const ch = channelFor(f.channel, user.id); if (!chanAccess(ch, user.id, 'send')) throw new HttpError(403, 'cannot interact here');
      if (!one('SELECT 1 FROM command_grants WHERE channel_id = ? AND bot_id = ?', ch.id, f.bot)) channelFor(ch.id, f.bot);
      if (![...sockets].some((c) => c.userId === f.bot)) throw new HttpError(503, 'that bot is not connected right now');
      if (!forms.delete(r![1])) throw new HttpError(404, 'that form has expired'); // one answer per form
      const id = randomUUID(); rememberInteraction(id, f.bot, user.id, ch.id);
      notifyUser(f.bot, { type: 'interaction', kind: 'form', id, customId: f.customId, values, channelId: ch.id, communityId: ch.community_id, user: { id: user.id, username: one<any>('SELECT username FROM users WHERE id = ?', user.id).username } });
      return [202, { id }];
    }
    // Option autocomplete: the bot has two and a half seconds to suggest values while the person types.
    if (method === 'POST' && m(`/interactions/${ID}/suggest`)) {
      const w = suggesting.get(r![1]), b = await jbody(req); if (!w || w.bot !== user.id) throw new HttpError(404, 'interaction unavailable');
      if (!Array.isArray(b.choices) || b.choices.length > 25) throw new HttpError(400, 'up to 25 choices');
      w.done(b.choices.map((x: unknown) => str(x, 1, 100, 'choice'))); return [200, { ok: true }];
    }
    if (method === 'POST' && m(`/channels/${ID}/autocomplete`)) {
      const ch = channelFor(r![1], user.id), b = await jbody(req); lim(`sug:${user.id}`, 120, 60_000);
      if (!chanAccess(ch, user.id, 'send') || commKind(ch.community_id) !== 'community' || isE2eeCommunity(ch.community_id)) throw new HttpError(403, 'commands disabled here');
      const cmd = findCommand(ch, String(b.name ?? '').toLowerCase(), b.bot);
      const field = JSON.parse(cmd.options).find((f: any) => f.name === b.option && f.autocomplete); if (!field) throw new HttpError(400, 'that option has no suggestions');
      const value = typeof b.value === 'string' ? b.value.slice(0, 100) : '';
      if (suggesting.size >= 1000 || ![...sockets].some((c) => c.userId === cmd.bot_id)) return [200, { choices: [] }];
      const id = randomUUID();
      const choices = await new Promise<string[]>((resolve) => {
        const done = (c: string[]) => { clearTimeout(t); suggesting.delete(id); resolve(c); }, t = setTimeout(() => done([]), 2500);
        suggesting.set(id, { bot: cmd.bot_id, done });
        notifyUser(cmd.bot_id, { type: 'interaction', kind: 'autocomplete', id, command: b.name, option: field.name, value, channelId: ch.id, communityId: ch.community_id, user: { id: user.id, username: one<any>('SELECT username FROM users WHERE id = ?', user.id).username } });
      });
      return [200, { choices }];
    }
    if ((method === 'GET' || method === 'DELETE') && m(`/bots/${ID}/commands(?:/([a-z0-9_-]{1,32}))?`)) {
      const bot = one<any>('SELECT id FROM users WHERE id=? AND is_bot=1 AND owner_user_id=?',r![1],user.id);
      if (!bot) throw new HttpError(404,'bot unavailable');
      if (method === 'DELETE') {
        if (!r![2]) throw new HttpError(400,'command required');
        run('DELETE FROM commands WHERE bot_id=? AND name=?',bot.id,r![2]); return [200,{ok:true}];
      }
      return [200,{commands:all<any>('SELECT name,description,options FROM commands WHERE bot_id=?',bot.id).map(c => ({...c,options:JSON.parse(c.options)}))}];
    }
    // ---- bot slash commands and buttons ----
    if (method === 'POST' && m(`/bots/${ID}/commands`)) {
      const bot = one<any>('SELECT id FROM users WHERE id = ? AND is_bot = 1 AND owner_user_id = ?', r![1], user.id); if (!bot) throw new HttpError(404, 'not found');
      const b = await jbody(req), name = String(b.name ?? '').toLowerCase();
      if (!/^[a-z0-9_-]{1,32}$/.test(name)) throw new HttpError(400, 'command names are 1 to 32 lowercase letters, numbers, - or _');
      if (!one('SELECT 1 FROM commands WHERE bot_id = ? AND name = ?', bot.id, name) && one<any>('SELECT COUNT(*) AS n FROM commands WHERE bot_id = ?', bot.id).n >= 25) throw new HttpError(400, 'at most 25 commands per bot');
      const options = b.options ?? [];
      if (!Array.isArray(options) || options.length > 8) throw new HttpError(400,'invalid command options');
      const names = new Set<string>();
      const fields = options.map((o:any) => {
        if (typeof o?.name !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(o.name) || names.has(o.name) ||
            !['string','integer','boolean'].includes(o.type)) throw new HttpError(400,'invalid command field');
        names.add(o.name);
        if (o.choices && (!Array.isArray(o.choices) || o.choices.length>15 || o.type!=='string')) throw new HttpError(400,'invalid choices');
        if (o.autocomplete && (o.type !== 'string' || o.choices?.length)) throw new HttpError(400, 'suggestions need a text option without fixed choices');
        return {name:o.name,type:o.type,required:!!o.required,autocomplete:o.autocomplete ? true : undefined,choices:o.choices?.map((x:unknown)=>str(x,1,60,'choice'))};
      });
      run('INSERT INTO commands (bot_id,name,description,options) VALUES (?,?,?,?) ON CONFLICT(bot_id,name) DO UPDATE SET description=excluded.description,options=excluded.options',bot.id,name,b.description ? str(b.description,1,100,'description') : '',JSON.stringify(fields));
      return [201, { name }];
    }
    if (method === 'GET' && m(`/communities/${ID}/commands`)) {
      requireRole(r![1], user.id, 'member'); assertCommunity(r![1]);
      const cid = r![1];
      const commands = all(`SELECT c.name,c.description,c.options,u.username AS bot,u.id AS botId FROM commands c
        JOIN users u ON u.id=c.bot_id JOIN members m ON m.user_id=c.bot_id
        WHERE m.community_id=? AND u.deleted_at IS NULL AND u.suspended=0 ORDER BY c.name`,cid);
      const scoped = all(`SELECT c.name,c.description,c.options,u.username AS bot,u.id AS botId,ch.id AS channelId FROM command_grants g
        JOIN users u ON u.id=g.bot_id JOIN commands c ON c.bot_id=u.id JOIN channels ch ON ch.id=g.channel_id
        WHERE ch.community_id=? AND u.deleted_at IS NULL AND u.suspended=0 ORDER BY c.name`,cid)
        .filter(row => chanAccess({id:row.channelId,community_id:cid},user.id,'view'));
      return [200,{commands:[...commands,...scoped].map(c => ({...c,options:JSON.parse(c.options)}))}];
    }
    if (method === 'POST' && m(`/channels/${ID}/commands`)) {
      const ch = channelFor(r![1], user.id); if (commKind(ch.community_id) !== 'community') throw new HttpError(400, 'commands work in runes'); lim(`cmd:${user.id}`, 30, 60_000);
      if (!chanAccess(ch, user.id, 'send')) throw new HttpError(403, 'you cannot send messages in this channel');
      const b = await jbody(req), name = String(b.name ?? '').toLowerCase(), args = typeof b.args === 'string' ? b.args.slice(0, 1000) : '';
      channelFor(ch.id,user.id);
      if (!chanAccess(ch,user.id,'send')) throw new HttpError(403,'Cannot send');
      const cmd = findCommand(ch, name, b.bot), botId = cmd.bot_id;
      if (isE2eeCommunity(ch.community_id)) throw new HttpError(403,'commands disabled here');
      const options:Record<string,unknown> = Object.create(null);
      for (const field of JSON.parse(cmd.options)) {
        const val = b.options?.[field.name];
        if (val == null || val === '') {
          if (field.required) throw new HttpError(400,'missing '+field.name);
          continue;
        }
        if (field.type === 'integer' ? !Number.isSafeInteger(val) : typeof val !== field.type ||
            (field.type === 'string' && (val.length>400 || (field.choices?.length && !field.choices.includes(val))))) throw new HttpError(400,'invalid '+field.name);
        options[field.name] = val;
      }
      if (![...sockets].some((c) => c.userId === botId)) throw new HttpError(503, 'that bot is not connected right now');
      const id = randomUUID();
      rememberInteraction(id,botId,user.id,ch.id);
      notifyUser(botId, { type: 'interaction', kind: 'command', id, options, command: name, args, channelId: ch.id, communityId: ch.community_id, user: { id: user.id, username: one<any>('SELECT username FROM users WHERE id = ?', user.id).username } });
      return [202, { id }];
    }
    if (method === 'POST' && m(`/messages/${ID}/components/([A-Za-z0-9_-]{1,40})`)) {
      const msg = one<any>('SELECT * FROM messages WHERE id = ?', r![1]); if (!msg || msg.deleted || !msg.components) throw new HttpError(404, 'not found');
      const ch = channelFor(msg.channel_id, user.id); lim(`cmp:${user.id}`, 60, 60_000);
      const component = JSON.parse(msg.components).find((c:any) => c.id === r![2]);
      if (!component) throw new HttpError(404,'no such button');
      const value = component.choices ? (await jbody(req)).value : undefined;
      if (component.choices && !component.choices.includes(value)) throw new HttpError(400,'invalid choice');
      channelFor(ch.id,msg.author_id);
      if (!chanAccess(ch,user.id,'send')) throw new HttpError(403,'cannot interact here');
      if (![...sockets].some((c) => c.userId === msg.author_id)) throw new HttpError(503, 'that bot is not connected right now');
      const id = randomUUID();
      rememberInteraction(id,msg.author_id,user.id,ch.id);
      notifyUser(msg.author_id, { type: 'interaction', kind: 'component', id, value, customId: r![2], messageId: msg.id, channelId: ch.id, communityId: ch.community_id, user: { id: user.id, username: one<any>('SELECT username FROM users WHERE id = ?', user.id).username } });
      return [202, { id }];
    }
    if (method === 'PATCH' && m(`/threads/${ID}`)) {
      const body = await jbody(req);
      const ch = channelFor(r![1],user.id);
      if (ch.kind !== 'thread') throw new HttpError(400,'not a thread');
      if (!can(ch.community_id,user.id,'manage_channels')) requirePerm(ch.community_id,user.id,'manage_threads');
      if (body.autoArchiveDays !== undefined) {
        if (![0, 1, 3, 7].includes(body.autoArchiveDays)) throw new HttpError(400, 'choose 0, 1, 3 or 7 days');
        run('UPDATE channels SET auto_archive_days = ? WHERE id = ?', body.autoArchiveDays, ch.id);
        audit(ch.community_id, user.id, 'thread.auto-archive', ch.id, body.autoArchiveDays + ' days');
        broadcast(ch.community_id, { type: 'layout', communityId: ch.community_id });
        if (body.archived === undefined) return [200, { autoArchiveDays: body.autoArchiveDays }];
      }
      if (typeof body.archived !== 'boolean') throw new HttpError(400,'choose archive or reopen');
      run('UPDATE channels SET archived=?, reopened_at=? WHERE id=?',Number(body.archived),now(),ch.id);
      audit(ch.community_id,user.id,body.archived ? 'thread.archive' : 'thread.reopen',ch.id);
      broadcast(ch.community_id,{type:'layout',communityId:ch.community_id});
      return [200,{archived:body.archived}];
    }
    // ---- threads and forum posts (a thread is a channel whose access follows its parent) ----
    const makeThread = (parent: { id: string; community_id: string }, name: string, parentMessageId: string | null, uid: string, tags:string[] = []) => {
      if (one<any>("SELECT COUNT(*) AS n FROM channels WHERE community_id = ? AND kind = 'thread'", parent.community_id).n >= THREADS_MAX) throw new HttpError(400, 'This rune has as many threads and posts as it can hold');
      const id = randomUUID();
      run("INSERT INTO channels (id, community_id, name, created_at, kind, position, parent_channel_id, parent_message_id, created_by) VALUES (?,?,?,?,'thread',?,?,?,?)", id, parent.community_id, name, now(), 1e6, parent.id, parentMessageId, uid); catchup.follow(uid, id);
      if (tags.length) run('UPDATE channels SET tags=? WHERE id=?',JSON.stringify(tags),id);
      audit(parent.community_id, uid, 'thread.create', id, name);
      const channel = { id, name, kind: 'thread', tags, parentChannelId: parent.id, parentMessageId };
      broadcast(parent.community_id, { type: 'channel.create', communityId: parent.community_id, channel });
      if (parentMessageId) broadcast(parent.community_id, { type: 'message.update', message: msgById(parentMessageId) });
      return channel;
    };
    if (method === 'GET' && m(`/threads/${ID}`)) { // one that is no longer in the list of a rune
      const ch = channelFor(r![1], user.id); if (ch.kind !== 'thread') throw new HttpError(400, 'not a thread');
      return [200, { communityId: ch.community_id, thread: channelsOf(ch.community_id, user.id, ch.id)[0] }];
    }
    if (method === 'POST' && m(`/messages/${ID}/thread`)) {
      const msg = one<any>('SELECT * FROM messages WHERE id = ?', r![1]); if (!msg || msg.deleted) throw new HttpError(404, 'not found');
      const ch = channelFor(msg.channel_id, user.id); assertCommunity(ch.community_id);
      if (!['text', 'announce'].includes(ch.kind)) throw new HttpError(400, 'threads can start from messages in text channels');
      if (!chanAccess(ch, user.id, 'send')) throw new HttpError(403, 'you cannot send messages in this channel');
      checkVerified(ch.community_id, user.id);
      lim(`thr:${user.id}`, 20, 3600_000);
      const have = one<any>('SELECT id, name FROM channels WHERE parent_message_id = ?', msg.id);
      if (have) return [200, { id: have.id, name: have.name, kind: 'thread', parentChannelId: ch.id, parentMessageId: msg.id }];
      const name = str((await jbody(req)).name ?? 'Thread', 1, 64, 'name');
      return [201, makeThread(ch, name, msg.id, user.id)];
    }
    if (method === 'POST' && m(`/channels/${ID}/posts`)) {
      const ch = channelFor(r![1], user.id); assertCommunity(ch.community_id);
      if (ch.kind !== 'forum') throw new HttpError(400, 'not a forum channel');
      if (!chanAccess(ch, user.id, 'send')) throw new HttpError(403, 'you cannot post here');
      checkVerified(ch.community_id, user.id);
      lim(`post:${user.id}`, 20, 3600_000);
      const body = await jbody(req);
      if (body.tags !== undefined && (!Array.isArray(body.tags) || body.tags.length > 5)) throw new HttpError(400,'choose up to five tags');
      const tags = [...new Set<string>((body.tags ?? []).map((t:unknown) => str(t,1,24,'tag').toLowerCase()))];
      return [201, makeThread(ch, str(body.title, 1, 100, 'title'), null, user.id, tags)];
    }
    // ---- calls inside direct messages ----
    if (method === 'POST' && m(`/dms/${ID}/call`)) {
      const cid = r![1]; requireRole(cid, user.id, 'member');
      if (commKind(cid) === 'community') throw new HttpError(400, 'not a direct conversation');
      lim(`call:${user.id}`, 10, 60_000);
      const others = all<{ user_id: string }>('SELECT user_id FROM members WHERE community_id = ? AND user_id != ?', cid, user.id);
      if (commKind(cid) === 'dm' && others[0] && blocked(user.id, others[0].user_id)) throw new HttpError(403, 'cannot call this user');
      if (waitingFor(cid, user.id)) throw new HttpError(403, 'You can call once they accept your message request');
      let vc = one<{ id: string }>("SELECT id FROM channels WHERE community_id = ? AND kind = 'voice'", cid);
      if (!vc) { const id = randomUUID(); run("INSERT INTO channels (id, community_id, name, created_at, kind) VALUES (?,?,'call',?,'voice')", id, cid, now()); vc = { id }; }
      const from = { id: user.id, username: one<any>('SELECT username FROM users WHERE id = ?', user.id).username };
      for (const o of others) if (!blocked(user.id, o.user_id) && !dmRequest(cid,o.user_id)) { notifyUser(o.user_id, { type: 'call.ring', dmId: cid, channelId: vc.id, from }); if (!watching(o.user_id) && !one("SELECT 1 FROM users WHERE id = ? AND presence = 'dnd'", o.user_id)) pushUser(o.user_id, { channel: vc.id, dm: true, mention: true, crowd: false }); }
      return [200, { channelId: vc.id, communityId: cid }];
    }
    // ---- link previews (opt-in from the client; the server fetches the URL, so see preview.ts for the safeguards) ----
    if (method === 'GET' && path === '/preview') {
      lim(`prev:${user.id}`, 20, 60_000);
      const target = url.searchParams.get('url') ?? '';
      const p = await cachedPreview(target); return [200, { ...p, image: !!p.image }];
    }
    if (method === 'GET' && path === '/preview/image') { // proxied, so the site never sees who is looking
      lim(`previmg:${user.id}`, 40, 60_000);
      const p = await cachedPreview(url.searchParams.get('url') ?? ''); if (!p.image) throw new HttpError(404, 'not found');
      return pictureReply(await cachedPicture(p.image, 2_000_000));
    }
    // ---- GIF search (only when the operator set a key; the provider sees this server, never the person searching) ----
    if (method === 'GET' && path === '/gifs') {
      if (!gifKey) throw new HttpError(404, 'GIF search is not set up on this server');
      lim(`gif:${user.id}`, 30, 60_000);
      const found = await giphy(gifKey, (url.searchParams.get('q') ?? '').trim().slice(0, 50)); if (!found.data) throw new HttpError(502, 'GIF search is unavailable right now');
      const okUrl = (u: unknown) => { try { return typeof u === 'string' && (allowPrivateFetch || (new URL(u).protocol === 'https:' && new URL(u).hostname.endsWith('.giphy.com'))) ? u : null; } catch { return null; } };
      const out = [];
      for (const g of found.data) {
        const small = okUrl(g?.images?.fixed_width_downsampled?.url), full = okUrl(g?.images?.downsized?.url) ?? okUrl(g?.images?.fixed_width?.url); if (!small || !full || !/^\w{1,64}$/.test(String(g.id))) continue;
        if (gifUrls.size > 2000) gifUrls.delete(gifUrls.keys().next().value!);
        gifUrls.set(g.id, { small, full }); out.push({ id: g.id, title: String(g.title ?? 'GIF').slice(0, 100) });
      }
      return [200, { results: out }];
    }
    if (method === 'GET' && m('/gifs/(\\w{1,64})')) {
      lim(`gifimg:${user.id}`, 200, 60_000);
      const g = gifUrls.get(r![1]); if (!g) throw new HttpError(404, 'not found');
      return pictureReply(url.searchParams.get('size') === 'small' ? await cachedPicture(g.small, 1_000_000) : await picture(g.full, MAX_UPLOAD));
    }
    // ---- push subscriptions ----
    if (method === 'GET' && path === '/push/key') return [200, { publicKey: vapid.publicKey }];
    if (method === 'POST' && path === '/push/subscribe') {
      lim(`push:${user.id}`, 60, 3600_000);
      const b = await jbody(req), endpoint = String(b.endpoint ?? ''), wants = b.wants ? JSON.stringify(readWants(b.wants)) : null;
      if (!pushEndpointOk(endpoint)) throw new HttpError(400, 'invalid push endpoint');
      if (one<any>('SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ? AND endpoint != ? AND (session IS NULL OR session IN (SELECT token_hash FROM sessions))', user.id, endpoint).n >= 10) throw new HttpError(400, 'too many devices subscribed');
      run('INSERT INTO push_subs (user_id, endpoint, created_at, wants, session) VALUES (?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, wants = excluded.wants, session = excluded.session', user.id, endpoint, now(), wants, user.token_hash);
      run('DELETE FROM push_subs WHERE user_id = ? AND session IS NOT NULL AND session NOT IN (SELECT token_hash FROM sessions)', user.id);
      return [201, { ok: true }];
    }
    if (method === 'POST' && path === '/push/test') { // to this device only, whatever is muted, so that somebody can see whether it works at all
      lim(`pushtest:${user.id}`, 10, 3600_000); const subs = all<{ endpoint: string }>('SELECT endpoint FROM push_subs WHERE user_id = ? AND session = ?', user.id, user.token_hash); if (!subs.length) throw new HttpError(400, 'push is not on for this device');
      const got = await Promise.all(subs.map((x) => fetch(x.endpoint, { method: 'POST', headers: vapidHeaders(x.endpoint, vapid, pushSubject, Date.now(), true), signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false))); if (!got.some(Boolean)) throw new HttpError(502, 'the push service of this browser did not take it. Turn push off and on again'); return [200, { ok: true }];
    }
    if (method === 'DELETE' && path === '/push/subscribe') {
      run('DELETE FROM push_subs WHERE user_id = ? AND endpoint = ?', user.id, String(url.searchParams.get('endpoint') ?? '')); return [200, { ok: true }];
    }
    // ---- categories and layout ----
    if (method === 'POST' && m(`/communities/${ID}/categories`)) {
      assertCommunity(r![1]); requirePerm(r![1], user.id, 'manage_channels');
      const name = str((await jbody(req)).name, 1, 40, 'name');
      if (one<{ n: number }>('SELECT COUNT(*) AS n FROM categories WHERE community_id = ?', r![1])!.n >= 30) throw new HttpError(400, 'category limit reached');
      const id = randomUUID();
      run('INSERT INTO categories (id, community_id, name, position) VALUES (?,?,?,?)', id, r![1], name, 1e6);
      audit(r![1], user.id, 'category.create', id, name);
      broadcast(r![1], { type: 'layout', communityId: r![1] });
      return [201, { id, name }];
    }
    if ((method === 'PATCH' || method === 'DELETE') && m(`/categories/${ID}`)) {
      const c = one<any>('SELECT id, community_id FROM categories WHERE id = ?', r![1]);
      if (!c) throw new HttpError(404, 'not found');
      requirePerm(c.community_id, user.id, 'manage_channels');
      if (method === 'PATCH') run('UPDATE categories SET name = ? WHERE id = ?', str((await jbody(req)).name, 1, 40, 'name'), c.id);
      else { run('UPDATE channels SET category_id = NULL WHERE category_id = ?', c.id); run('DELETE FROM categories WHERE id = ?', c.id); }
      audit(c.community_id, user.id, method === 'PATCH' ? 'category.update' : 'category.delete', c.id);
      broadcast(c.community_id, { type: 'layout', communityId: c.community_id });
      return [200, { ok: true }];
    }
    if (method === 'PUT' && m(`/communities/${ID}/layout`)) {
      // body: { categories: [id,...] (full order), channels: [{ id, categoryId|null }, ...] (full order) }
      assertCommunity(r![1]); requirePerm(r![1], user.id, 'manage_channels');
      const b = await jbody(req);
      const cats = Array.isArray(b.categories) ? b.categories.map(String) : [], chans = Array.isArray(b.channels) ? b.channels : [];
      const haveCats = new Set(all<{ id: string }>('SELECT id FROM categories WHERE community_id = ?', r![1]).map((x) => x.id));
      const haveChans = new Set(all<{ id: string }>("SELECT id FROM channels WHERE community_id = ? AND kind != 'thread'", r![1]).map((x) => x.id));
      if (cats.length !== haveCats.size || new Set(cats).size !== cats.length || cats.some((x: string) => !haveCats.has(x))) throw new HttpError(400, 'categories must list every category exactly once');
      if (new Set(chans.map((x: any) => String(x?.id))).size !== chans.length || chans.some((x: any) => !haveChans.has(String(x?.id)))) throw new HttpError(400, 'channels must be known and listed at most once');
      if (chans.some((x: any) => x.categoryId != null && !haveCats.has(String(x.categoryId)))) throw new HttpError(400, 'unknown category');
      tx(() => {
        cats.forEach((id: string, i: number) => run('UPDATE categories SET position = ? WHERE id = ?', i, id));
        chans.forEach((x: any, i: number) => run('UPDATE channels SET position = ?, category_id = ? WHERE id = ?', i, x.categoryId == null ? null : String(x.categoryId), String(x.id)));
      });
      audit(r![1], user.id, 'layout.update', r![1]);
      broadcast(r![1], { type: 'layout', communityId: r![1] });
      return [200, { ok: true }];
    }
    // ---- friends ----
    if (method === 'GET' && path === '/friends') {
      const rows = all<any>(`SELECT f.requester, f.status, f.hidden, u.id, u.username FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END WHERE (f.user_a = ? OR f.user_b = ?) AND u.deleted_at IS NULL ORDER BY u.username`, user.id, user.id, user.id);
      const ent = (x: any) => ({ id: x.id, username: x.username, online: online.has(x.id) });
      return [200, { friends: rows.filter((x) => x.status === 'accepted').map(ent), incoming: rows.filter((x) => x.status === 'pending' && x.requester !== user.id && !x.hidden).map(ent), outgoing: rows.filter((x) => x.status === 'pending' && x.requester === user.id).map(ent) }];
    }
    if (method === 'POST' && path === '/friends') {
      lim(`fr:${user.id}`, 20, 3600_000);
      const target = one<any>('SELECT id, username, is_bot FROM users WHERE username = ? AND deleted_at IS NULL', validName(String((await jbody(req)).username ?? '').trim().replace(/^@/, '')));
      if (!target || target.id === user.id || target.is_bot || blocked(user.id, target.id)) throw new HttpError(404, 'no such user'); // blocked users look identical to missing ones
      const [a, b2] = pair(user.id, target.id);
      const ex = one<any>('SELECT requester, status FROM friendships WHERE user_a = ? AND user_b = ?', a, b2);
      if (ex?.status === 'accepted') return [200, { status: 'accepted' }];
      if (ex && ex.requester === user.id) return [200, { status: 'pending' }];
      if (ex) { run("UPDATE friendships SET status = 'accepted', hidden = 0 WHERE user_a = ? AND user_b = ?", a, b2);
        run("UPDATE members SET request_state = NULL WHERE community_id IN (SELECT c.id FROM communities c JOIN members x ON x.community_id = c.id AND x.user_id = ? JOIN members y ON y.community_id = c.id AND y.user_id = ? WHERE c.kind = 'dm')", a, b2);
        notifyUser(target.id, { type: 'friends', what: 'accepted', from: user.username }); notifyUser(user.id, { type: 'friends' }); for (const i of [target.id, user.id]) notifyUser(i, { type: 'dm.request' }); return [200, { status: 'accepted' }]; }
      if (one<any>('SELECT held FROM users WHERE id = ?', user.id)?.held) throw new HttpError(403, 'You cannot send friend requests right now');
      if (safety && isGuest(user.id)) throw new HttpError(403, 'Keep your account first by setting a password, then you can add friends', { guest: true });
      const unseen = young(target.id) && !together(user.id, target.id); // someone under 18 only sees requests from people they share a private community with; the sender is not told
      if (one<{ n: number }>("SELECT COUNT(*) AS n FROM friendships WHERE requester = ? AND status = 'pending'", user.id)!.n >= 50) throw new HttpError(400, 'too many pending requests');
      run("INSERT INTO friendships (user_a, user_b, requester, status, created_at, hidden) VALUES (?,?,?,'pending',?,?)", a, b2, user.id, now(), unseen ? 1 : 0);
      if (!unseen) { notifyUser(target.id, { type: 'friends', what: 'request', from: user.username }); if (!watching(target.id) && !one("SELECT 1 FROM users WHERE id = ? AND presence = 'dnd'", target.id)) pushUser(target.id, { channel: '', dm: true, mention: true, crowd: false }); }
      return [201, { status: 'pending' }];
    }
    if (method === 'DELETE' && m(`/friends/${ID}`)) {
      const [a, b2] = pair(user.id, r![1]);
      run('DELETE FROM friendships WHERE user_a = ? AND user_b = ?', a, b2);
      notifyUser(r![1], { type: 'friends' }); notifyUser(user.id, { type: 'friends' });
      return [200, { ok: true }];
    }
    // ---- avatars and banners (stored on the server like custom emoji, so not end-to-end encrypted) ----
    if ((method === 'PUT' || method === 'DELETE') && path === '/me/image') {
      const kind = url.searchParams.get('kind');
      if (kind !== 'avatar' && kind !== 'banner') throw new HttpError(400, 'kind must be avatar or banner');
      if (method === 'DELETE') { run('DELETE FROM user_images WHERE user_id = ? AND kind = ?', user.id, kind); for (const c of all<{ community_id: string }>('SELECT community_id FROM members WHERE user_id = ?', user.id)) broadcast(c.community_id, { type: 'avatar', userId: user.id }); return [200, { ok: true }]; }
      lim(`img:${user.id}`, 10, 60_000);
      const { buf, mime } = await profilePicture(req, kind);
      run('INSERT INTO user_images (user_id, kind, mime, data, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id, kind) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at', user.id, kind, mime, buf, now());
      for (const c of all<{ community_id: string }>('SELECT community_id FROM members WHERE user_id = ?', user.id)) broadcast(c.community_id, { type: 'avatar', userId: user.id });
      return [200, { updatedAt: now() }];
    }
    if (method === 'GET' && m(`/users/${ID}/image`)) {
      const kind = url.searchParams.get('kind') === 'banner' ? 'banner' : 'avatar';
      // visible to yourself and to anyone you share a community or friendship with
      if (r![1] !== user.id && !shares(user.id, r![1]) && !one('SELECT 1 FROM friendships WHERE user_a = ? AND user_b = ?', ...pair(user.id, r![1]))) throw new HttpError(404, 'not found');
      const at = url.searchParams.get('community'); // their picture in one rune, for the people in it
      const img = (kind === 'avatar' && at && role(at, user.id) ? one<any>('SELECT mime, data FROM member_images WHERE community_id = ? AND user_id = ?', at, r![1]) : undefined)
        ?? one<any>('SELECT mime, data FROM user_images WHERE user_id = ? AND kind = ?', r![1], kind);
      if (!img) throw new HttpError(404, 'not found');
      return { raw: true, status: 200, headers: { 'content-type': img.mime, 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' }, body: Buffer.from(img.data) };
    }
    if (method === 'GET' && path === '/sessions')
      return [200, { sessions: all<any>('SELECT rowid AS id, created_at, expires_at, user_agent, token_hash, name, seen_on, EXISTS (SELECT 1 FROM push_subs p WHERE p.session = sessions.token_hash) AS push FROM sessions WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC', user.id, now())
        .map(({ token_hash, push, ...x }) => ({ ...x, push: !!push, current: token_hash === user.token_hash })) }];
    if (method === 'DELETE' && path === '/sessions') { // every device but this one
      const others = all<{ token_hash: string }>('SELECT token_hash FROM sessions WHERE user_id = ? AND token_hash != ?', user.id, user.token_hash); run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', user.id, user.token_hash);
      for (const s of others) dropSessionSockets(s.token_hash); return [200, { signedOut: others.length }];
    }
    if (method === 'PATCH' && m('/sessions/(\\d+)')) {
      const name = String((await jbody(req)).name ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 40); if (!run('UPDATE sessions SET name = ? WHERE rowid = ? AND user_id = ?', name || null, Number(r![1]), user.id).changes) throw new HttpError(404, 'not found'); return [200, { ok: true }];
    }
    if (method === 'DELETE' && m('/sessions/(\\d+)')) {
      const row = one<{ token_hash: string }>('SELECT token_hash FROM sessions WHERE rowid = ? AND user_id = ?', Number(r![1]), user.id);
      if (!row) throw new HttpError(404, 'not found');
      run('DELETE FROM sessions WHERE token_hash = ?', row.token_hash); dropSessionSockets(row.token_hash);
      return [200, { ok: true }];
    }
    if (method === 'POST' && path === '/me/totp/setup') {
      const u = fullUser(); if (u.totp_enabled) throw new HttpError(400, 'already enabled');
      const secret = newTotpSecret();
      run('UPDATE users SET totp_secret = ? WHERE id = ?', secret, user.id);
      return [200, { secret, uri: `otpauth://totp/Converune:${encodeURIComponent(u.username)}?secret=${secret}&issuer=Converune` }];
    }
    if (method === 'POST' && path === '/me/totp/enable') {
      lim(`totp:${user.id}`, 10, 600_000);
      const u = fullUser(); if (!u.totp_secret || u.totp_enabled) throw new HttpError(400, 'run setup first');
      const step = totpVerify(u.totp_secret, String((await jbody(req)).code ?? ''));
      if (step === null) throw new HttpError(400, 'invalid code');
      run('UPDATE users SET totp_enabled = 1, totp_last_step = ? WHERE id = ?', step, user.id);
      return [200, { ok: true }];
    }
    if (method === 'POST' && path === '/me/totp/disable') {
      lim(`totp:${user.id}`, 10, 600_000);
      const u = fullUser(), b = await jbody(req);
      if (!u.totp_enabled) throw new HttpError(400, 'not enabled');
      const step = totpVerify(u.totp_secret, String(b.code ?? ''));
      if (!(await checkPassword(u, b.password)) || step === null || step <= u.totp_last_step) throw new HttpError(401, 'invalid password or code');
      run('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?', user.id);
      return [200, { ok: true }];
    }
    // The vault: a person's readable messages, locked in their browser with a key the server never has. Small opaque rows, one per message.
    if (path === '/me/vault' && ['GET', 'PUT'].includes(method)) {
      if (user.is_bot) throw new HttpError(403, 'not for bots');
      const have = one<any>('SELECT id, wraps FROM vaults WHERE user_id = ?', user.id);
      if (method === 'GET') return [200, { vault: have ? { id: have.id, wraps: JSON.parse(have.wraps) } : null }];
      lim(`vault:${user.id}`, 30, 600_000);
      const b = await jbody(req), wraps: Record<string, string> = {};
      for (const k of ['password', 'recovery']) if (b.wraps?.[k] != null) { if (typeof b.wraps[k] !== 'string' || !/^[A-Za-z0-9+/=]{40,400}$/.test(b.wraps[k])) throw new HttpError(400, 'invalid vault'); wraps[k] = b.wraps[k]; }
      if (!/^[\w-]{8,64}$/.test(String(b.id))) throw new HttpError(400, 'invalid vault');
      if (have && have.id !== b.id && b.replace !== have.id) throw new HttpError(409, 'there already is a vault');
      tx(() => {
        if (have && have.id !== b.id) { run('DELETE FROM vault_items WHERE user_id = ?', user.id); shelf.drop(user.id); } // locked with a key that is gone
        run('INSERT INTO vaults (user_id, id, wraps) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET id = excluded.id, wraps = excluded.wraps', user.id, b.id, JSON.stringify(have && have.id === b.id ? { ...JSON.parse(have.wraps), ...wraps } : wraps));
      });
      return [200, { ok: true }];
    }
    if (method === 'POST' && (path === '/me/vault/items' || path === '/me/vault/fetch')) {
      lim(`vaultio:${user.id}`, 600, 600_000);
      const b = JSON.parse((await readBody(req, 4_000_000)).toString('utf8') || '{}'), v = one<any>('SELECT id FROM vaults WHERE user_id = ?', user.id);
      if (!v || v.id !== b.id) throw new HttpError(409, 'another vault is in use');
      if (path.endsWith('fetch')) {
        const ids: string[] = Array.isArray(b.ids) ? b.ids.slice(0, 500).map(String) : [];
        return [200, { items: ids.map((id) => one<any>('SELECT message_id AS id, data FROM vault_items WHERE user_id = ? AND message_id = ?', user.id, id)).filter(Boolean).map((x) => ({ id: x.id, data: Buffer.from(x.data).toString('base64') })) }];
      }
      if (!Array.isArray(b.items) || b.items.length > 200) throw new HttpError(400, 'invalid items');
      if (one<any>('SELECT COALESCE(SUM(LENGTH(data)),0) AS n FROM vault_items WHERE user_id = ?', user.id).n > 200_000_000) throw new HttpError(413, 'saved messages are full');
      tx(() => { for (const x of b.items) {
        if (typeof x?.data !== 'string' || x.data.length > 60_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(x.data)) continue;
        // Only for encrypted messages that exist in a conversation this person is in.
        run('INSERT OR IGNORE INTO vault_items (user_id, message_id, data) SELECT ?1, m.id, ?2 FROM messages m JOIN channels c ON c.id = m.channel_id JOIN members mm ON mm.community_id = c.community_id AND mm.user_id = ?1 WHERE m.id = ?3 AND m.deleted = 0 AND m.ciphertext IS NOT NULL', user.id, Buffer.from(x.data, 'base64'), String(x.id));
      } });
      return [200, { ok: true }];
    }
    if (method === 'GET' && path === '/me/files') { // how much room somebody's files take, and which take the most
      const files = all<any>('SELECT a.id, a.name, a.mime, a.size, a.created_at AS createdAt, a.message_id AS messageId, a.channel_id AS channelId FROM attachments a JOIN messages m ON m.id = a.message_id WHERE a.uploader_id = ? AND m.author_id = ? AND m.deleted = 0 ORDER BY a.size DESC LIMIT 100', user.id, user.id).filter((f) => { try { channelFor(f.channelId, user.id); return true; } catch { return false; } }).slice(0, 40);
      return [200, { used: one<{ n: number }>('SELECT COALESCE(SUM(size), 0) AS n FROM attachments WHERE uploader_id = ?', user.id)!.n, limit: isGuest(user.id) ? USER_QUOTA : BIG_QUOTA, files }];
    }
    if (method === 'POST' && path === '/me/device-links') {
      if (user.is_bot) throw new HttpError(403, 'not for bots');
      lim(`devlink:${user.id}`, 10, 600_000);
      for (const [k, l] of deviceLinks) if (l.until <= now() || l.uid === user.id) deviceLinks.delete(k);
      const code = randomBytes(24).toString('base64url'); deviceLinks.set(sha(code), { uid: user.id, until: now() + 120_000 });
      return [201, { code, seconds: 120 }];
    }
    if (method === 'POST' && path === '/me/check-password') { lim(`pw:${user.id}`, 10, 600_000); if (!(await checkPassword(fullUser(), (await jbody(req)).password))) throw new HttpError(401, 'invalid credentials'); return [200, { ok: true }]; }
    if (method === 'POST' && path === '/me/password') {
      lim(`pw:${user.id}`, 10, 600_000);
      const b = await jbody(req), u = fullUser();
      if (u.pw_unset) { // the first password for an account that began with only a name; it gets its recovery code now
        const hash = await hashPassword(u.username, str(b.newPassword, 10, 200, 'new password (min 10 characters)')), recoveryCode = newRecoveryCode();
        if (!run('UPDATE users SET pw_hash = ?, recovery_hash = ?, pw_unset = 0 WHERE id = ? AND pw_unset = 1', hash, sha(recoveryCode.replace(/-/g, '')), user.id).changes) throw new HttpError(409, 'a password was already set');
        return [200, { ok: true, recoveryCode }];
      }
      if (!(await checkPassword(u, b.password))) throw new HttpError(401, 'invalid password');
      run('UPDATE users SET pw_hash = ? WHERE id = ?', await hashPassword(u.username, str(b.newPassword, 10, 200, 'new password (min 10 characters)')), user.id);
      for (const s of all<{ token_hash: string }>('SELECT token_hash FROM sessions WHERE user_id = ? AND token_hash != ?', user.id, user.token_hash)) dropSessionSockets(s.token_hash);
      run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', user.id, user.token_hash);
      return [200, { ok: true }];
    }
    if (method === 'GET' && path === '/me/export') {
      lim(`export:${user.id}`, 5, 3600_000);
      const data = {
        format: 'converune-user-export-v1', exportedAt: new Date().toISOString(), profile: me(fullUser()),
        memberships: all('SELECT c.name, c.kind, m.role, m.joined_at FROM members m JOIN communities c ON c.id = m.community_id WHERE m.user_id = ?', user.id),
        messages: all('SELECT m.id, c.name AS channel, m.content, m.created_at, m.edited_at, m.deleted FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.author_id = ? ORDER BY m.seq LIMIT 50000', user.id),
        blocks: all('SELECT u.username FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ?', user.id),
        sessions: all('SELECT created_at, expires_at, user_agent, name, seen_on FROM sessions WHERE user_id = ?', user.id),
        scheduledMessages: all('SELECT channel_id, content, send_at, status, created_at FROM scheduled_messages WHERE author_id = ?', user.id),
        notes: all('SELECT u.username, n.note FROM user_notes n JOIN users u ON u.id = n.target_id WHERE n.owner_id = ?', user.id),
        connectedApps: all('SELECT a.name, t.scopes, t.created_at, t.expires_at FROM oauth_tokens t JOIN oauth_apps a ON a.id = t.app_id WHERE t.user_id = ?', user.id),
        communityBadgeRequests: all('SELECT community_id, kind, about, links, status, note, created_at, decided_at FROM community_requests WHERE user_id = ?', user.id),
        verificationRequests: all('SELECT kind, about, links, status, note, created_at, decided_at FROM verify_requests WHERE user_id = ?', user.id),
        relics: relicsOf(user.id),
        banAppeals: all('SELECT community_id, message, status, note, created_at FROM appeals WHERE user_id = ?', user.id),
        savedMessages: all('SELECT message_id, saved_at FROM saved_messages WHERE user_id = ?', user.id),
        lockedShelf: !!one('SELECT 1 FROM shelves WHERE user_id = ?', user.id), // collections and notes; the browser adds what it can read
        firstSteps: all('SELECT c.name, COUNT(*) AS done FROM front_done f JOIN communities c ON c.id = f.community_id WHERE f.user_id = ? GROUP BY c.id', user.id),
        followedThreads: all('SELECT c.name, f.following FROM thread_follows f JOIN channels c ON c.id = f.channel_id WHERE f.user_id = ?', user.id),
        eventAnswers: all('SELECT e.title, e.starts_at, v.state FROM event_rsvps v JOIN events e ON e.id = v.event_id WHERE v.user_id = ?', user.id),
        papersMade: all('SELECT p.id, p.kind, p.created_at, p.sealed, CASE WHEN p.sealed = 0 THEN p.body END AS body FROM papers p WHERE p.created_by = ?', user.id), papersChanged: all('SELECT paper_id, n AS version, created_at FROM paper_versions WHERE editor_id = ?', user.id),
        guidesWritten: all('SELECT g.id, v.n AS version, v.title, v.body, v.created_at FROM guide_versions v JOIN guides g ON g.id = v.guide_id WHERE v.editor_id = ?', user.id),
        reportsFiled: all('SELECT message_id, reason, status, created_at FROM reports WHERE reporter_id = ?', user.id),
      };
      return { raw: true, status: 200, headers: { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="converune-export.json"', 'cache-control': 'no-store' }, body: JSON.stringify(data, null, 2) };
    }
    if (method === 'DELETE' && path === '/me') {
      lim(`del:${user.id}`, 5, 3600_000);
      const b = await jbody(req), u = fullUser();
      if (!(await checkPassword(u, b.password))) throw new HttpError(401, 'invalid password');
      if (u.totp_enabled && totpVerify(u.totp_secret, String(b.totp ?? '')) === null) throw new HttpError(401, 'two-factor code required', { totp: true });
      const owned = ownedWithOthers(user.id);
      if (owned.length) throw new HttpError(409, `transfer or delete these runes first: ${owned.map((c) => c.name).join(', ')}`);
      tx(() => {
        for (const c of all<{ id: string }>("SELECT id FROM communities WHERE owner_id = ? AND kind = 'community'", user.id)) deleteCommunity(c.id);
        for (const bot of all<{ id: string }>('SELECT id FROM users WHERE owner_user_id = ?', user.id)) removeUserData(bot.id);
        removeUserData(user.id);
      });
      return [200, { ok: true }];
    }
    if (method === 'GET' && m('/users/([A-Za-z0-9_]{3,32})')) {
      const u = one<any>('SELECT id, username, is_bot, bio, badges, display_name, pronouns, created_at, og_no, relic_worn, colors, status, presence FROM users WHERE username = ? AND deleted_at IS NULL', r![1]);
      if (!u) throw new HttpError(404, 'not found');
      // When they joined a community is only told to its members; anyone else gets nothing, not even that it exists.
      const at = url.searchParams.get('community'), shared = at ? one<any>("SELECT c.name, t.joined_at FROM communities c JOIN members t ON t.community_id = c.id AND t.user_id = ? JOIN members mine ON mine.community_id = c.id AND mine.user_id = ? WHERE c.id = ? AND c.kind = 'community'", u.id, user.id, at) : null;
      const f = u.id === user.id ? null : one<any>('SELECT requester, status, hidden FROM friendships WHERE user_a = ? AND user_b = ?', ...pair(user.id, u.id));
      const friend = !f ? null : f.status === 'accepted' ? 'yes' : f.requester === user.id ? 'asked' : f.hidden ? null : 'asks'; // a request that is kept from them stays kept from them here too
      const both = u.id === user.id ? [] : all<any>("SELECT c.name FROM communities c JOIN members x ON x.community_id = c.id AND x.user_id = ? JOIN members y ON y.community_id = c.id AND y.user_id = ? WHERE c.kind = 'community' AND c.id != ? ORDER BY c.name LIMIT 6", user.id, u.id, officialId() ?? '').map((c) => c.name), near = u.id === user.id || shares(user.id, u.id);
      const roles = shared ? all<any>('SELECT r.name, r.color, r.icon FROM roles r JOIN member_roles mr ON mr.role_id = r.id WHERE mr.community_id = ? AND mr.user_id = ? ORDER BY r.position, r.rowid LIMIT 12', at, u.id) : [];
      return [200, { id: u.id, username: u.username, bot: !!u.is_bot, og: badgeList(u.badges).includes('og') ? u.og_no : null, friend, both, roles, online: near && u.presence !== 'invisible' && online.has(u.id), mode: near && u.presence !== 'invisible' ? u.presence : 'online', status: near ? u.status : null, createdAt: u.created_at, joined: shared ? { name: shared.name, at: shared.joined_at } : null, bio: u.bio ?? null, displayName: u.display_name ?? null, pronouns: u.pronouns ?? null, badges: badgeList(u.badges), relic: u.relic_worn || null, relics: relicsOf(u.id), colors: u.colors ? u.colors.split(',') : null, avatar: one<any>("SELECT updated_at FROM user_images WHERE user_id = ? AND kind = 'avatar'", u.id)?.updated_at ?? null, banner: one<any>("SELECT updated_at FROM user_images WHERE user_id = ? AND kind = 'banner'", u.id)?.updated_at ?? null }];
    }
    // ---- badges and verification ----
    if (method === 'GET' && path === '/badges') return [200, { phase: phase(), og: ogOpen() }];
    if (path === '/me/verification') {
      if (user.is_bot) throw new HttpError(403, 'not for bots');
      const u = fullUser(), last = one<any>('SELECT status, note, created_at, decided_at FROM verify_requests WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', user.id), verified = badgeList(u.badges).includes('verified');
      const needs = [u.email || one('SELECT 1 FROM identities WHERE user_id = ?', user.id) ? null : 'Add an email, Google or Discord to your account', u.created_at > now() - VERIFY_AGE ? 'Your account must be at least 3 days old' : null,
        last?.status === 'declined' && last.decided_at > now() - VERIFY_AGAIN ? `You can apply again on ${new Date(last.decided_at + VERIFY_AGAIN).toISOString().slice(0, 10)}` : null].filter(Boolean);
      if (method === 'GET') return [200, { verified, needs, request: last ? { status: last.status, note: last.note, at: last.created_at } : null }];
      if (method === 'DELETE') { run("DELETE FROM verify_requests WHERE user_id = ? AND status = 'open'", user.id); return [200, { ok: true }]; }
      if (method === 'POST') {
        lim(`verify:${user.id}`, 5, 86400_000);
        if (verified) throw new HttpError(409, 'You are already verified'); if (last?.status === 'open') throw new HttpError(409, 'Your application is already waiting'); if (needs.length) throw new HttpError(403, needs[0]!);
        const b = await jbody(req), kind = String(b.kind); if (!['creator', 'community', 'project', 'known'].includes(kind)) throw new HttpError(400, 'Choose what describes you best');
        const about = str(b.about, 20, 600, 'answer (20 to 600 characters)'), links = proofLinks(b.links);
        run('INSERT INTO verify_requests (id, user_id, kind, about, links, created_at) VALUES (?,?,?,?,?,?)', randomUUID(), user.id, kind, about, JSON.stringify(links), now());
        tellAdmins('Someone applied for verification on Converune', 'A new application is waiting for you.');
        return [201, { ok: true }];
      }
    }
    if (method === 'GET' && path === '/voice/ice') { // asked for just before a call: how to find a way to the others
      lim(`ice:${user.id}`, 60, 3600_000);
      const relay = turn && turnUsed() < TURN_CAP ? await turnServers(turn).catch(() => null) : null;
      return [200, { iceServers: [...iceServers, ...(relay?.servers ?? [])] }];
    }
    if (method === 'GET' && path === '/blocks')
      return [200, { blocks: all('SELECT u.id, u.username FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ?', user.id) }];
    if ((method === 'POST' || method === 'DELETE') && m(`/blocks/${ID}`)) {
      if (r![1] === user.id) throw new HttpError(400, 'cannot block yourself');
      if (!one('SELECT 1 FROM users WHERE id = ?', r![1])) throw new HttpError(404, 'not found');
      if (method === 'POST') run('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?,?,?)', user.id, r![1], now());
      else run('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?', user.id, r![1]);
      notifyUser(user.id, { type: 'blocks' }); // their other devices; the blocked person is never told
      return [200, { ok: true }];
    }

    // ---- bots ----
    if (method === 'GET' && path === '/bots') return [200, { bots: all('SELECT id, username FROM users WHERE owner_user_id = ? AND is_bot = 1 AND deleted_at IS NULL', user.id) }];
    if (method === 'POST' && path === '/bots') {
      if (user.is_bot) throw new HttpError(403, 'bots cannot create bots');
      lim(`bot:${user.id}`, 10, 3600_000);
      const name = validName((await jbody(req)).name);
      decent(name);
      if (RESERVED.has(name.toLowerCase()) || /^(deleted_|banned_|wh_)/i.test(name)) throw new HttpError(400, 'that name is reserved');
      if (one<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE owner_user_id = ? AND is_bot = 1 AND deleted_at IS NULL', user.id)!.n >= 5) throw new HttpError(400, 'bot limit reached (5)');
      if (one('SELECT 1 FROM users WHERE username = ?', name)) throw new HttpError(409, 'username taken');
      const id = randomUUID();
      run("INSERT INTO users (id, username, pw_hash, created_at, is_bot, owner_user_id) VALUES (?,?,'x',?,1,?)", id, name, now(), user.id);
      return [201, { id, username: name, token: newSession(id, 'bot', null) }];
    }
    if (method === 'POST' && m(`/bots/${ID}/token`)) {
      const bot = one<any>('SELECT id FROM users WHERE id = ? AND owner_user_id = ? AND is_bot = 1 AND deleted_at IS NULL', r![1], user.id);
      if (!bot) throw new HttpError(404, 'not found');
      for (const s of all<{ token_hash: string }>('SELECT token_hash FROM sessions WHERE user_id = ?', bot.id)) dropSessionSockets(s.token_hash);
      run('DELETE FROM sessions WHERE user_id = ?', bot.id);
      return [200, { token: newSession(bot.id, 'bot', null) }];
    }
    if (method === 'DELETE' && m(`/bots/${ID}`)) {
      const bot = one<any>('SELECT id FROM users WHERE id = ? AND owner_user_id = ? AND is_bot = 1 AND deleted_at IS NULL', r![1], user.id);
      if (!bot) throw new HttpError(404, 'not found');
      tx(() => removeUserData(bot.id));
      return [200, { ok: true }];
    }

    // Community artwork is visible to members, never embedded in public discovery results.
    if (m(`/communities/${ID}/art`)) {
      const cid = r![1], kind = url.searchParams.get('kind');
      assertCommunity(cid);
      if (kind !== 'icon' && kind !== 'banner') throw new HttpError(400, 'choose icon or banner');
      if (method === 'GET') {
        requireRole(cid, user.id, 'member');
        const img = one<any>('SELECT mime,data FROM community_art WHERE community_id=? AND kind=?',cid,kind);
        if (!img) throw new HttpError(404,'not found');
        return { raw:true, status:200, headers:{ 'content-type':img.mime, 'cache-control':'private, no-store', 'x-content-type-options':'nosniff', 'content-security-policy':"default-src 'none'; sandbox" }, body:Buffer.from(img.data) };
      }
      requireRole(cid,user.id,'admin');
      if (method === 'PUT') {
        lim(`art:${user.id}`,10,60000);
        const buf = await readBody(req,kind === 'icon' ? 524288 : 1048576);
        const mime = sniffImage(buf);
        if (!mime) throw new HttpError(415,'Choose a PNG, JPEG, GIF or WebP image');
        requireRole(cid,user.id,'admin');
        run('INSERT OR REPLACE INTO community_art (community_id,kind,mime,data,updated_at) VALUES (?,?,?,?,?)',cid,kind,mime,buf,now());
      } else if (method === 'DELETE') run('DELETE FROM community_art WHERE community_id=? AND kind=?',cid,kind);
      else throw new HttpError(405,'unsupported method');
      audit(cid,user.id,'community.art',cid,kind);
      broadcast(cid,{type:'layout',communityId:cid});
      return [200,{ok:true}];
    }

    // ---- communities ----
    if (method === 'GET' && path === '/communities') {
      const cs = all<any>("SELECT c.id, c.name, c.description, c.public, c.e2ee, c.badge, c.mls_ready AS ready, m.role FROM communities c JOIN members m ON m.community_id = c.id WHERE m.user_id = ? AND c.kind = 'community' ORDER BY c.created_at", user.id);
      const official = officialId();
      return [200, { communities: cs.map((c) => ({ ...c, badge: communityBadge(c), official: c.id === official || undefined, art: Object.fromEntries(all<any>('SELECT kind,updated_at FROM community_art WHERE community_id=?',c.id).map(a => [a.kind,a.updated_at])), public: !!c.public, e2ee: !!c.e2ee, ready: !!c.ready, hasInfo: !c.e2ee || !!one('SELECT 1 FROM mls_info i JOIN communities k ON k.id=i.community_id WHERE i.community_id=? AND i.epoch=k.mls_epoch', c.id), channels: channelsOf(c.id, user.id), categories: all('SELECT id, name FROM categories WHERE community_id = ? ORDER BY position, rowid', c.id), myPerms: PERMS.filter((p) => can(c.id, user.id, p)), roleIds: roleIdsOf(c.id, user.id), roles: all('SELECT id, name, color FROM roles WHERE community_id = ? ORDER BY position, rowid', c.id) })) }];
    }
    if (method === 'GET' && path === '/community-templates') {
      return [200, { templates: COMMUNITY_TEMPLATES }];
    }
    if (method === 'POST' && path === '/discord-template') {
      lim(`discord:${user.id}`, 20, 600_000);
      const { code, layout } = await discordLayout(str((await jbody(req)).link, 1, 300, 'link'));
      const chans = layout.sections.flatMap((x) => x.channels);
      return [200, { code, name: layout.name, sections: layout.sections.map((x) => ({ category: x.category, channels: x.channels.map(([name, kind, extra]) => ({ name, kind, private: !!extra?.overrides?.some((o) => o[0] === 'everyone' && o[1] === -1) })) })), roles: layout.roles.map((x) => ({ name: x.name, color: x.color })), channels: chans.length, skipped: layout.skipped }];
    }
    if (method === 'POST' && path === '/communities') {
      lim(`mk:${user.id}`, 10, 3600_000); checkGuest(user.id);
      const b = await jbody(req);
      const name = str(b.name, 1, 64, 'name');
      const cid = randomUUID(), chid = randomUUID(), t = now();
      const enc = b.encrypted === false ? 0 : 1; // new communities are end-to-end encrypted unless the creator opts out
      let tpl: { sections: { category: string | null; channels: Layout['sections'][0]['channels'] }[]; roles?: { name: string; color: string; icon?: string; perms: string; selfAssign: boolean }[] } | undefined =
        typeof b.template === 'string' ? COMMUNITY_TEMPLATES.find((x) => x.id === b.template) : undefined;
      if (typeof b.templateCode === 'string' && b.templateCode) { const saved = one<any>('SELECT data FROM saved_templates WHERE code = ?', b.templateCode); if (!saved) throw new HttpError(400, 'unknown template'); tpl = JSON.parse(saved.data); }
      else if (typeof b.discordTemplate === 'string' && b.discordTemplate) tpl = (await discordLayout(b.discordTemplate)).layout;
      else if (b.template !== undefined && b.template !== null && b.template !== '' && !tpl) throw new HttpError(400, 'unknown template');
      if (b.layout !== undefined && b.layout !== null) { if (!tpl) throw new HttpError(400, 'a layout needs a template'); tpl = { ...tpl, sections: ownLayout(b.layout, tpl.sections) }; }
      const roleIds = (tpl?.roles ?? []).map(() => randomUUID());
      tx(() => {
        run('INSERT INTO communities (id, name, owner_id, created_at, e2ee) VALUES (?,?,?,?,?)', cid, name, user.id, t, enc);
        run('INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?,?,?,?)', cid, user.id, 'owner', t);
        if (enc) run('INSERT INTO mls_roster (community_id, user_id) VALUES (?,?)', cid, user.id);
        if (!tpl) run("INSERT INTO channels (id, community_id, name, created_at, kind) VALUES (?,?,?,?,'text')", chid, cid, 'general', t);
        else tpl.sections.forEach((sec, si) => {
          const cat = sec.category ? randomUUID() : null;
          if (cat) run('INSERT INTO categories (id, community_id, name, position) VALUES (?,?,?,?)', cat, cid, sec.category, si);
          sec.channels.forEach(([name, kind, extra], ci) => {
            const id = si === 0 && ci === 0 ? chid : randomUUID();
            run('INSERT INTO channels (id, community_id, name, created_at, kind, category_id, position, topic, slowmode, nsfw) VALUES (?,?,?,?,?,?,?,?,?,?)', id, cid, name, t, kind, cat, si * 100 + ci, extra?.topic ?? null, extra?.slowmode ?? 0, extra?.nsfw ? 1 : 0);
            for (const [who, view, send] of extra?.overrides ?? []) run('INSERT INTO channel_overrides (channel_id, role_id, view, send) VALUES (?,?,?,?)', id, who === 'everyone' ? who : roleIds[who], view, send);
          });
        });
        (tpl?.roles ?? []).forEach((ro, i) => run('INSERT INTO roles (id, community_id, name, color, icon, perms, position, self_assign) VALUES (?,?,?,?,?,?,?,?)', roleIds[i], cid, ro.name, ro.color, ro.icon ?? '', ro.selfAssign ? '' : ro.perms, i, ro.selfAssign ? 1 : 0));
      });
      return [201, { id: cid, name, role: 'owner', e2ee: !!enc, ready: false, channels: channelsOf(cid, user.id) }];
    }
    if (method === 'GET' && m(`/templates/${ID}`)) {
      lim(`tplget:${user.id}`, 60, 60_000);
      const t = one<any>('SELECT name, data FROM saved_templates WHERE code = ?', r![1]);
      if (!t) throw new HttpError(404, 'template not found');
      return [200, { name: t.name, ...JSON.parse(t.data) }];
    }
    if ((method === 'GET' || method === 'POST' || method === 'DELETE') && m(`/communities/${ID}/template`)) {
      // A saved template is a public snapshot of channel names, categories and roles (never messages, members or channel permissions).
      assertCommunity(r![1]); requireRole(r![1], user.id, 'admin');
      if (method === 'GET') { const t = one<any>('SELECT code, created_at FROM saved_templates WHERE community_id = ?', r![1]); return [200, { code: t?.code ?? null, createdAt: t?.created_at ?? null }]; }
      if (method === 'DELETE') { run('DELETE FROM saved_templates WHERE community_id = ?', r![1]); audit(r![1], user.id, 'template.delete', r![1]); return [200, { ok: true }]; }
      lim(`tpl:${user.id}`, 20, 3600_000);
      const kinds = new Set(['text', 'voice', 'announce', 'stage', 'forum']);
      const chans = all<any>('SELECT name, kind, category_id FROM channels WHERE community_id = ? AND parent_channel_id IS NULL ORDER BY position, rowid', r![1]).filter((c) => kinds.has(c.kind));
      const cats = all<any>('SELECT id, name FROM categories WHERE community_id = ? ORDER BY position, rowid', r![1]);
      const sections = [{ category: null as string | null, channels: chans.filter((c) => !c.category_id || !cats.some((k) => k.id === c.category_id)).map((c) => [c.name, c.kind]) },
        ...cats.map((k) => ({ category: k.name, channels: chans.filter((c) => c.category_id === k.id).map((c) => [c.name, c.kind]) }))].filter((x) => x.channels.length || x.category).slice(0, 30);
      if (!sections.some((x) => x.channels.length)) throw new HttpError(400, 'nothing to save');
      if (!sections[0].channels.length) { const firstWith = sections.findIndex((x) => x.channels.length); sections.unshift(...sections.splice(firstWith, 1)); }
      const roles = all<any>('SELECT name, color, icon, perms, self_assign FROM roles WHERE community_id = ? ORDER BY position, rowid', r![1]).map((x) => ({ name: x.name, color: x.color, icon: x.icon, perms: x.perms, selfAssign: !!x.self_assign }));
      const name = one<any>('SELECT name FROM communities WHERE id = ?', r![1])!.name;
      const code = one<any>('SELECT code FROM saved_templates WHERE community_id = ?', r![1])?.code ?? randomBytes(9).toString('base64url');
      run('INSERT INTO saved_templates (code, community_id, name, data, created_by, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(community_id) DO UPDATE SET name = excluded.name, data = excluded.data, created_by = excluded.created_by, created_at = excluded.created_at',
        code, r![1], name, JSON.stringify({ sections, roles }), user.id, now());
      audit(r![1], user.id, 'template.save', r![1]);
      return [200, { code, sections, roles }];
    }
    if (method === 'POST' && path === '/communities/import') {
      lim(`mk:${user.id}`, 10, 3600_000); checkGuest(user.id);
      const b = await jbody(req);
      if (b.format !== 'converune-structure-v1' && b.format !== 'concord-structure-v1') throw new HttpError(400, 'unsupported format');
      const name = str(b.name, 1, 64, 'name');
      const chans = (Array.isArray(b.channels) ? b.channels : []).slice(0, 50).map((c: any) => ({ name: channelName(c?.name), kind: c?.kind === 'voice' ? 'voice' : 'text' }));
      if (!chans.length) chans.push({ name: 'general', kind: 'text' });
      const cid = randomUUID(), t = now();
      tx(() => {
        run('INSERT INTO communities (id, name, owner_id, created_at, description) VALUES (?,?,?,?,?)', cid, name, user.id, t, typeof b.description === 'string' ? b.description.slice(0, 300) : null);
        run('INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?,?,?,?)', cid, user.id, 'owner', t);
        for (const c of chans) run('INSERT INTO channels (id, community_id, name, created_at, kind) VALUES (?,?,?,?,?)', randomUUID(), cid, c.name, t, c.kind);
      });
      return [201, { id: cid, name, channels: channelsOf(cid, user.id) }];
    }
    if (method === 'GET' && path === '/discover') {
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, 64), topic = (url.searchParams.get('topic') ?? '').slice(0, 24), language = (url.searchParams.get('language') ?? '').slice(0, 5), like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
      const listed = "c.kind = 'community' AND c.public = 1 AND (SELECT COUNT(*) FROM members m WHERE m.community_id = c.id) >= 3";
      const rows = all<any>(`SELECT c.id, c.name, c.description, c.badge,
          (SELECT COUNT(*) FROM members m WHERE m.community_id = c.id) AS members,
          (SELECT COUNT(DISTINCT msg.author_id) FROM messages msg JOIN channels ch ON ch.id = msg.channel_id WHERE ch.community_id = c.id AND msg.created_at > ? AND msg.deleted = 0) AS active
        FROM communities c LEFT JOIN fronts f ON f.community_id = c.id WHERE ${listed}
        AND (? = '' OR c.name LIKE ? ESCAPE '\\' OR c.description LIKE ? ESCAPE '\\' OR f.intro LIKE ? ESCAPE '\\' OR f.topics LIKE ? ESCAPE '\\')
        AND (? = '' OR EXISTS (SELECT 1 FROM json_each(f.topics) t WHERE t.value = ?)) AND (? = '' OR f.language = ?)
        AND NOT EXISTS (SELECT 1 FROM bans b WHERE b.community_id = c.id AND b.user_id = ?)
        ORDER BY c.badge IS 'partner' DESC, active DESC, members DESC, c.name LIMIT 50`, now() - 7 * 86400_000, q, like, like, like, like, topic, topic, language, language, user.id);
      const topics = all<any>(`SELECT t.value AS name, COUNT(*) AS n FROM fronts f JOIN communities c ON c.id = f.community_id, json_each(f.topics) t WHERE ${listed} GROUP BY t.value ORDER BY n DESC, t.value LIMIT 24`).map((x) => x.name), languages = all<any>(`SELECT DISTINCT f.language FROM fronts f JOIN communities c ON c.id = f.community_id WHERE ${listed} AND f.language IS NOT NULL ORDER BY f.language`).map((x) => x.language);
      return [200, { ranking: 'Listed if public with at least 3 members. Partners come first, then the runes where the most different people wrote in the last 7 days, then the larger ones. Nobody can pay for a place.', topics, languages, communities: rows.map((c) => ({ ...c, ...front.card(c.id), badge: communityBadge(c), joined: !!role(c.id, user.id) })) }];
    }
    if (method === 'POST' && m(`/communities/${ID}/join`)) {
      lim(`join:${user.id}`, 20, 60_000);
      const c = one<any>("SELECT id, name FROM communities WHERE id = ? AND kind = 'community' AND public = 1", r![1]);
      if (!c) throw new HttpError(404, 'not found');
      if (one('SELECT 1 FROM bans WHERE community_id = ? AND user_id = ?', c.id, user.id)) throw new HttpError(403, 'banned', { communityId: c.id });
      if (!role(c.id, user.id)) {
        checkGuest(user.id); checkJoin(c.id);
        run('INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?,?,?,?)', c.id, user.id, 'member', now());
        mlsJoined(c.id, user.id);
        broadcast(c.id, { type: 'member.join', communityId: c.id, user: { id: user.id, username: user.username } });
      }
      return [200, { id: c.id, name: c.name, channels: channelsOf(c.id, user.id) }];
    }
    if (method === 'PATCH' && m(`/communities/${ID}`)) {
      assertCommunity(r![1]); requireRole(r![1], user.id, 'admin');
      const b = await jbody(req);
      if (b.name !== undefined) { const name = str(b.name, 1, 64, 'name'), had = one<any>('SELECT name, badge FROM communities WHERE id = ?', r![1])!;
        const drops = !!had.badge && name !== had.name;
        if (drops && b.dropBadge !== true) throw new HttpError(409, 'The name was checked when this rune got its badge. Give up the badge first, then rename it and apply again', { badge: true });
        if (drops) { requireRole(r![1], user.id, 'owner'); if (r![1] === officialId()) throw new HttpError(403, 'This rune keeps its name'); }
        if (name !== had.name) decent(name); run('UPDATE communities SET name = ? WHERE id = ?', name, r![1]);
        if (drops) { run('UPDATE communities SET badge = NULL WHERE id = ?', r![1]); audit(r![1], user.id, 'community.badge.dropped', undefined, had.badge); broadcast(r![1], { type: 'layout', communityId: r![1] }); } }
      if (b.description !== undefined) run('UPDATE communities SET description = ? WHERE id = ?', b.description === null || b.description === '' ? null : str(b.description, 1, 300, 'description'), r![1]);
      if (b.public && isE2eeCommunity(r![1])) throw new HttpError(400, 'encrypted runes cannot be public: nobody outside can be let in without a member adding them');
      if (b.public !== undefined) { requireRole(r![1], user.id, 'owner'); run('UPDATE communities SET public = ? WHERE id = ?', b.public ? 1 : 0, r![1]); audit(r![1], user.id, 'community.public', undefined, String(!!b.public)); }
      return [200, { ok: true }];
    }
    if (method === 'DELETE' && m(`/communities/${ID}`)) {
      assertCommunity(r![1]); requireRole(r![1], user.id, 'owner');
      const cid = r![1];
      const members = all<{ user_id: string }>('SELECT user_id FROM members WHERE community_id = ?', cid);
      audit(cid, user.id, 'community.delete');
      tx(() => deleteCommunity(cid));
      for (const mm of members) notifyUser(mm.user_id, { type: 'community.removed', communityId: cid });
      return [200, { ok: true }];
    }
    if (method === 'POST' && m(`/communities/${ID}/leave`)) {
      const cid = r![1];
      const rl = requireRole(cid, user.id, 'member'), group = commKind(cid) === 'group';
      if (rl === 'owner' && commKind(cid) === 'community') throw new HttpError(400, 'owners must transfer or delete the rune');
      run('DELETE FROM members WHERE community_id = ? AND user_id = ?', cid, user.id); front.forget(cid, user.id); events.forget(user.id, cid);
      mlsLeft(cid, user.id);
      voiceDropFromCommunity(user.id, cid);
      notifyUser(user.id, { type: 'community.removed', communityId: cid });
      if (group && !one('SELECT 1 FROM members WHERE community_id = ?', cid)) deleteCommunity(cid); // nobody is left to read it
      else broadcast(cid, group ? { type: 'dm.left', dmId: cid, username: one<any>('SELECT username FROM users WHERE id = ?', user.id).username } : { type: 'member.leave', communityId: cid, userId: user.id });
      return [200, { ok: true }];
    }
    if (method === 'PUT' && m(`/dms/${ID}/name`)) { // anyone in a group chat can name it
      const cid = r![1]; requireRole(cid, user.id, 'member'); if (commKind(cid) !== 'group' || dmRequest(cid, user.id)) throw new HttpError(404, 'not found'); lim(`dmname:${user.id}`, 20, 600_000);
      const raw = (await jbody(req)).name, name = raw === null || raw === '' ? 'group' : str(raw, 1, 40, 'name').replace(/\p{C}/gu, '').trim() || 'group'; if (name !== 'group') decent(name);
      run('UPDATE communities SET name = ? WHERE id = ?', name, cid); broadcast(cid, { type: 'dm.named', dmId: cid }); return [200, { name: name === 'group' ? null : name }];
    }
    if (m(`/communities/${ID}/badge`)) { // the owner asks for a badge for the whole community, or gives it up
      const cid = r![1]; assertCommunity(cid); requireRole(cid, user.id, 'owner');
      const u = fullUser(), c = one<any>('SELECT id, name, badge, rules, description, created_at FROM communities WHERE id = ?', cid)!, last = one<any>('SELECT kind, status, note, created_at, decided_at FROM community_requests WHERE community_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', cid);
      const people = one<any>('SELECT COUNT(*) AS n FROM members m JOIN users x ON x.id = m.user_id WHERE m.community_id = ? AND x.is_bot = 0 AND x.suspended = 0 AND x.deleted_at IS NULL', cid)!.n, active = one<any>('SELECT COUNT(DISTINCT s.author_id) AS n FROM messages s JOIN channels h ON h.id = s.channel_id JOIN users x ON x.id = s.author_id WHERE h.community_id = ? AND x.is_bot = 0 AND s.created_at > ?', cid, now() - 7 * 86400_000)!.n;
      const both = [u.email || one('SELECT 1 FROM identities WHERE user_id = ?', user.id) ? null : 'Add an email, Google or Discord to your account', last?.status === 'declined' && last.decided_at > now() - VERIFY_AGAIN ? `You can apply again on ${new Date(last.decided_at + VERIFY_AGAIN).toISOString().slice(0, 10)}` : null];
      const needs = { verified: [...both, c.created_at > now() - VERIFY_AGE ? 'The rune must be at least 3 days old' : null].filter(Boolean) as string[],
        partner: [...both, c.created_at > now() - PARTNER.days * 86400_000 ? `The rune must be at least ${PARTNER.days} days old` : null, people < PARTNER.members ? `At least ${PARTNER.members} members (now ${people})` : null, active < PARTNER.active ? `At least ${PARTNER.active} different people who wrote this week (now ${active})` : null, c.rules ? null : 'Rune rules, set under Manage', c.description ? null : 'A description'].filter(Boolean) as string[] };
      if (method === 'GET') return [200, { badge: communityBadge(c), needs, request: last ? { kind: last.kind, status: last.status, note: last.note, at: last.created_at } : null }];
      if (method === 'DELETE') {
        if (run("DELETE FROM community_requests WHERE community_id = ? AND status = 'open'", cid).changes) return [200, { ok: true }];
        if (c.badge) { run('UPDATE communities SET badge = NULL WHERE id = ?', cid); audit(cid, user.id, 'community.badge.give-up', undefined, c.badge); broadcast(cid, { type: 'layout', communityId: cid }); } return [200, { ok: true }];
      }
      if (method === 'POST') {
        lim(`runebadge:${user.id}`, 5, 86400_000); const b = await jbody(req), kind = b.kind as 'verified' | 'partner'; if (!(COMMUNITY_BADGES as readonly string[]).includes(kind)) throw new HttpError(400, 'Choose verified or partner');
        if (communityBadge(c) === kind) throw new HttpError(409, 'This rune already has that badge'); if (last?.status === 'open') throw new HttpError(409, 'Your application is already waiting'); if (needs[kind].length) throw new HttpError(403, needs[kind][0]!);
        const about = str(b.about, 20, 600, 'answer (20 to 600 characters)'), links = proofLinks(b.links, kind === 'verified' ? 1 : 0);
        run('INSERT INTO community_requests (id, community_id, user_id, kind, about, links, created_at) VALUES (?,?,?,?,?,?,?)', randomUUID(), cid, user.id, kind, about, JSON.stringify(links), now());
        tellAdmins(kind === 'partner' ? 'A rune wants to be a partner on Converune' : 'A rune applied for verification on Converune', 'A new application is waiting for you.'); return [201, { ok: true }];
      }
    }
    if (method === 'POST' && m(`/communities/${ID}/transfer`)) {
      const cid = r![1];
      assertCommunity(cid); requireRole(cid, user.id, 'owner');
      const target = String((await jbody(req)).userId ?? '');
      const tu = one<any>('SELECT u.id, u.is_bot FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? AND m.user_id = ?', cid, target);
      if (!tu || tu.is_bot || target === user.id) throw new HttpError(400, 'invalid target');
      tx(() => {
        run('UPDATE communities SET badge = NULL WHERE id = ?', cid); run("DELETE FROM community_requests WHERE community_id = ? AND status = 'open'", cid); // it was given to the person who ran it
        run("UPDATE members SET role = 'admin' WHERE community_id = ? AND user_id = ?", cid, user.id);
        run("UPDATE members SET role = 'owner' WHERE community_id = ? AND user_id = ?", cid, target);
        run('UPDATE communities SET owner_id = ? WHERE id = ?', target, cid);
      });
      audit(cid, user.id, 'community.transfer', target);
      return [200, { ok: true }];
    }
    if (method === 'GET' && m(`/communities/${ID}/export`)) {
      assertCommunity(r![1]); requireRole(r![1], user.id, 'admin');
      const c = one<any>('SELECT name, description FROM communities WHERE id = ?', r![1])!;
      const data = { format: 'converune-structure-v1', name: c.name, description: c.description, channels: all('SELECT name, kind FROM channels WHERE community_id = ? ORDER BY created_at, rowid', r![1]) };
      return { raw: true, status: 200, headers: { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="converune-community.json"', 'cache-control': 'no-store' }, body: JSON.stringify(data, null, 2) };
    }
    if (method === 'POST' && m(`/communities/${ID}/channels`)) {
      assertCommunity(r![1]); requirePerm(r![1], user.id, 'manage_channels');
      lim(`ch:${user.id}`, 30, 3600_000);
      const b = await jbody(req);
      const name = channelName(b.name);
      const kind = ['voice', 'announce', 'stage', 'forum'].includes(b.kind) ? b.kind : 'text';
      const categoryId = b.categoryId ? String(b.categoryId) : null;
      if (categoryId && !one('SELECT 1 FROM categories WHERE id = ? AND community_id = ?', categoryId, r![1])) throw new HttpError(400, 'unknown category');
      if (one<{ n: number }>("SELECT COUNT(*) AS n FROM channels WHERE community_id = ? AND kind != 'thread'", r![1])!.n >= 100) throw new HttpError(400, 'channel limit reached');
      const id = randomUUID();
      run('INSERT INTO channels (id, community_id, name, created_at, kind, category_id, position) VALUES (?,?,?,?,?,?,?)', id, r![1], name, now(), kind, categoryId, 1e6);
      audit(r![1], user.id, 'channel.create', id, name);
      broadcast(r![1], { type: 'channel.create', communityId: r![1], channel: { id, name, kind } });
      return [201, { id, name, kind, categoryId }];
    }
    if (method === 'DELETE' && m(`/channels/${ID}`)) {
      const ch = one<any>('SELECT id, community_id FROM channels WHERE id = ?', r![1]);
      if (!ch) throw new HttpError(404, 'not found');
      assertCommunity(ch.community_id); requirePerm(ch.community_id, user.id, 'manage_channels');
      if (one<{ n: number }>('SELECT COUNT(*) AS n FROM channels WHERE community_id = ?', ch.community_id)!.n <= 1) throw new HttpError(400, 'a rune needs at least one channel');
      for (const a of all<{ id: string }>('SELECT id FROM attachments WHERE channel_id = ?', ch.id)) rmFile(a.id);
      for (const child of all<{ id: string }>('SELECT id FROM channels WHERE parent_channel_id = ?', ch.id)) { for (const a of all<{ id: string }>('SELECT id FROM attachments WHERE channel_id = ?', child.id)) rmFile(a.id); run('DELETE FROM channels WHERE id = ?', child.id); }
      voice.delete(ch.id); stage.delete(ch.id);
      run('DELETE FROM channels WHERE id = ?', ch.id);
      audit(ch.community_id, user.id, 'channel.delete', ch.id);
      broadcast(ch.community_id, { type: 'channel.delete', communityId: ch.community_id, channelId: ch.id });
      return [200, { ok: true }];
    }
    if (method === 'POST' && m(`/communities/${ID}/invites`)) {
      assertCommunity(r![1]); requirePerm(r![1], user.id, 'manage_invites');
      lim(`inv:${user.id}`, 30, 3600_000);
      const b = await jbody(req);
      const code = randomBytes(12).toString('base64url');
      const hours = Math.min(Math.max(Number(b.expiresInHours ?? 168) || 168, 1), 24 * 30);
      const maxUses = b.maxUses == null ? null : Math.min(Math.max(1, Number(b.maxUses) | 0), 1000);
      run('INSERT INTO invites (code_hash, community_id, created_by, expires_at, max_uses) VALUES (?,?,?,?,?)', sha(code), r![1], user.id, now() + hours * 3600_000, maxUses);
      audit(r![1], user.id, 'invite.create');
      return [201, { code }]; // shown once; only the hash is stored
    }
    if (method === 'POST' && m(`/channels/${ID}/follow`)) {
      const src = one<any>('SELECT ch.id, ch.community_id, ch.kind, c.e2ee FROM channels ch JOIN communities c ON c.id = ch.community_id WHERE ch.id = ?', r![1]);
      if (!src || src.kind !== 'announce' || !role(src.community_id, user.id) || !chanAccess(src, user.id, 'view')) throw new HttpError(404, 'not found');
      if (src.e2ee) throw new HttpError(400, 'announcements in encrypted runes cannot be followed: the server cannot read them');
      const b = await jbody(req);
      const tgt = one<any>('SELECT ch.id, ch.community_id, ch.kind, c.e2ee, c.kind AS ckind FROM channels ch JOIN communities c ON c.id = ch.community_id WHERE ch.id = ?', String(b.targetChannelId ?? ''));
      if (!tgt || tgt.ckind !== 'community' || !role(tgt.community_id, user.id)) throw new HttpError(404, 'channel not found');
      requirePerm(tgt.community_id, user.id, 'manage_channels');
      if (tgt.kind !== 'text') throw new HttpError(400, 'pick a text channel');
      if (tgt.e2ee) throw new HttpError(400, 'pick a channel in an unencrypted rune: copying posts in would put plaintext inside an encrypted one');
      if (tgt.id === src.id) throw new HttpError(400, 'a channel cannot follow itself');
      if (one<{ n: number }>('SELECT COUNT(*) AS n FROM channel_follows WHERE target_id = ?', tgt.id)!.n >= 10) throw new HttpError(400, 'a channel can follow up to 10 announcement channels');
      run('INSERT OR IGNORE INTO channel_follows (source_id, target_id, created_by, created_at) VALUES (?,?,?,?)', src.id, tgt.id, user.id, now());
      audit(tgt.community_id, user.id, 'channel.follow', tgt.id, src.id);
      return [201, { ok: true }];
    }
    if (method === 'GET' && m(`/channels/${ID}/following`)) {
      const tgt = one<any>('SELECT id, community_id FROM channels WHERE id = ?', r![1]);
      if (!tgt || !role(tgt.community_id, user.id)) throw new HttpError(404, 'not found');
      requirePerm(tgt.community_id, user.id, 'manage_channels');
      return [200, { following: all<any>('SELECT f.source_id AS id, ch.name AS channel, c.name AS community FROM channel_follows f JOIN channels ch ON ch.id = f.source_id JOIN communities c ON c.id = ch.community_id WHERE f.target_id = ? ORDER BY f.created_at', tgt.id) }];
    }
    if (method === 'DELETE' && m(`/channels/${ID}/follow/${ID}`)) {
      const tgt = one<any>('SELECT id, community_id FROM channels WHERE id = ?', r![2]);
      if (!tgt || !role(tgt.community_id, user.id)) throw new HttpError(404, 'not found');
      requirePerm(tgt.community_id, user.id, 'manage_channels');
      run('DELETE FROM channel_follows WHERE source_id = ? AND target_id = ?', r![1], tgt.id);
      audit(tgt.community_id, user.id, 'channel.unfollow', tgt.id, r![1]);
      return [200, { ok: true }];
    }
    if (method === 'PUT' && m(`/communities/${ID}/vanity`)) {
      // A vanity code is a permanent, public invite chosen by the owner (like a custom invite URL). Setting null removes it.
      assertCommunity(r![1]); requireRole(r![1], user.id, 'owner');
      const b = await jbody(req);
      const code = b.code == null || b.code === '' ? null : String(b.code).toLowerCase();
      if (code !== null && !/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/.test(code)) throw new HttpError(400, 'use 3 to 32 lowercase letters, digits or hyphens');
      if (code && one('SELECT 1 FROM communities WHERE vanity = ? AND id <> ?', code, r![1])) throw new HttpError(409, 'that link is taken');
      run('UPDATE communities SET vanity = ? WHERE id = ?', code, r![1]);
      audit(r![1], user.id, 'vanity.set', code ?? '');
      return [200, { vanity: code }];
    }
    if (method === 'GET' && m(`/communities/${ID}/vanity`)) {
      assertCommunity(r![1]); requireRole(r![1], user.id, 'member');
      return [200, { vanity: one<any>('SELECT vanity FROM communities WHERE id = ?', r![1])?.vanity ?? null }];
    }
    if (method === 'POST' && m(`/invites/${ID}/join`)) {
      lim(`join:${user.id}`, 20, 60_000);
      const inv = findInvite(r![1]);
      if (!inv) throw new HttpError(404, 'invalid invite');
      if (one('SELECT 1 FROM bans WHERE community_id = ? AND user_id = ?', inv.community_id, user.id)) throw new HttpError(403, 'banned', { communityId: inv.community_id });
      if (!role(inv.community_id, user.id)) {
        checkGuest(user.id); checkJoin(inv.community_id);
        run('INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?,?,?,?)', inv.community_id, user.id, 'member', now());
        if (inv.code_hash) run('UPDATE invites SET uses = uses + 1 WHERE code_hash = ?', inv.code_hash);
        mlsJoined(inv.community_id, user.id);
        broadcast(inv.community_id, { type: 'member.join', communityId: inv.community_id, user: { id: user.id, username: user.username } });
      }
      const c = one<any>('SELECT id, name FROM communities WHERE id = ?', inv.community_id)!;
      return [200, { ...c, channels: channelsOf(c.id, user.id) }];
    }
    if (method === 'GET' && m(`/communities/${ID}/members`)) {
      requireRole(r![1], user.id, 'member');
      return [200, { members: all<any>('SELECT u.id, u.username, u.status, u.is_bot, u.badges, u.relic_worn, u.bio, u.display_name, u.presence, u.created_at, m.nickname, m.role, m.joined_at, m.timeout_until FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? ORDER BY u.username', r![1])
        .map((x) => ({ id: x.id, username: x.username, status: x.status, bot: !!x.is_bot, badges: badgeList(x.badges), relic: x.relic_worn || null, runeAvatar: one<any>('SELECT updated_at FROM member_images WHERE community_id = ? AND user_id = ?', r![1], x.id)?.updated_at ?? null, avatar: one<any>("SELECT updated_at FROM user_images WHERE user_id = ? AND kind = 'avatar'", x.id)?.updated_at ?? null, roleIds: roleIdsOf(r![1], x.id), color: one<any>("SELECT r.color FROM roles r JOIN member_roles mr ON mr.role_id = r.id WHERE mr.community_id = ? AND mr.user_id = ? AND r.color != '' ORDER BY r.position, r.rowid LIMIT 1", r![1], x.id)?.color ?? null, roleIcon: one<any>("SELECT r.icon FROM roles r JOIN member_roles mr ON mr.role_id = r.id WHERE mr.community_id = ? AND mr.user_id = ? AND r.icon != '' ORDER BY r.position, r.rowid LIMIT 1", r![1], x.id)?.icon ?? null, bio: x.bio ?? null, displayName: x.display_name ?? null, nickname: x.nickname ?? null, mode: x.presence === 'invisible' ? 'online' : x.presence, role: x.role, joinedAt: x.joined_at, createdAt: x.created_at, online: online.has(x.id) && x.presence !== 'invisible', timeoutUntil: x.timeout_until })) }];
    }
    if ((method === 'DELETE' || method === 'POST') && m(`/communities/${ID}/members/${ID}(/ban)?`)) {
      const [, cid, target, ban] = r!;
      assertCommunity(cid);
      if ((method === 'POST') !== !!ban) throw new HttpError(405, 'method not allowed');
      const mine = requirePerm(cid, user.id, ban ? 'ban' : 'kick');
      const theirs = role(cid, target);
      if (!theirs) throw new HttpError(404, 'not a member');
      if (RANK[theirs] >= RANK[mine]) throw new HttpError(403, 'cannot act on equal or higher role');
      checkRank(cid,user.id,target);
      if (ban) { const b = await jbody(req); run('INSERT OR REPLACE INTO bans (community_id, user_id, banned_by, reason, created_at) VALUES (?,?,?,?,?)', cid, target, user.id, typeof b.reason === 'string' ? b.reason.slice(0, 500) : null, now()); }
      removeMember(cid, user.id, target, ban ? 'member.ban' : 'member.kick');
      return [200, { ok: true }];
    }
    if (method === 'POST' && m(`/communities/${ID}/members/${ID}/role`)) {
      assertCommunity(r![1]); requireRole(r![1], user.id, 'owner');
      const nr = (await jbody(req)).role;
      if (nr !== 'admin' && nr !== 'member') throw new HttpError(400, 'invalid role');
      const cur = role(r![1], r![2]);
      if (!cur || cur === 'owner') throw new HttpError(400, 'invalid target');
      run('UPDATE members SET role = ? WHERE community_id = ? AND user_id = ?', nr, r![1], r![2]);
      audit(r![1], user.id, 'member.role', r![2], nr);
      return [200, { ok: true }];
    }
    if (method === 'POST' && m(`/communities/${ID}/members/${ID}/timeout`)) {
      assertCommunity(r![1]);
      const mine = requirePerm(r![1], user.id, 'timeout');
      const theirs = role(r![1], r![2]);
      if (!theirs) throw new HttpError(404, 'not a member');
      if (RANK[theirs] >= RANK[mine]) throw new HttpError(403, 'cannot act on equal or higher role');
      checkRank(r![1],user.id,r![2]);
      const minutes = Math.min(Math.max(Number((await jbody(req)).minutes) || 0, 0), 40320);
      run('UPDATE members SET timeout_until = ? WHERE community_id = ? AND user_id = ?', minutes ? now() + minutes * 60_000 : null, r![1], r![2]);
      if (minutes) voiceDropFromCommunity(r![2],r![1]);
      audit(r![1], user.id, minutes ? 'member.timeout' : 'member.untimeout', r![2], String(minutes));
      return [200, { ok: true }];
    }
    if (method === 'GET' && m(`/communities/${ID}/audit`)) {
      requirePerm(r![1], user.id, 'view_audit');
      return [200, { entries: all('SELECT a.actor_id, u.username AS actor, a.action, a.target, a.detail, a.created_at FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id WHERE a.community_id = ? ORDER BY a.id DESC LIMIT 100', r![1]) }];
    }
    if (method === 'GET' && m(`/communities/${ID}/reports`)) {
      assertCommunity(r![1]); requirePerm(r![1], user.id, 'handle_reports');
      return [200, { reports: all<any>("SELECT r.id, r.message_id, r.author_id, r.snapshot, r.reason, r.created_at, COALESCE(u.username, r.author_name) AS author, m.channel_id, COALESCE(m.deleted, 1) AS gone, (SELECT timeout_until FROM members WHERE community_id = r.community_id AND user_id = r.author_id) AS timeout_until, (SELECT COUNT(DISTINCT x.message_id) FROM reports x WHERE x.community_id = r.community_id AND x.author_id = r.author_id AND x.resolution = 'delete' AND x.kind != 'child') AS before FROM reports r LEFT JOIN users u ON u.id = r.author_id AND u.deleted_at IS NULL LEFT JOIN messages m ON m.id = r.message_id WHERE r.community_id = ? AND r.status = 'open' AND r.kind != 'child' ORDER BY r.created_at", r![1]).filter((x) => mayJudge(user.id, r![1], x.author_id, x.channel_id)) }];
    }
    if (method === 'GET' && m(`/communities/${ID}/webhooks`)) {
      assertCommunity(r![1]); requireRole(r![1], user.id, 'admin');
      return [200, { webhooks: all('SELECT id, name, channel_id FROM webhooks WHERE community_id = ?', r![1]) }];
    }
    if (method === 'POST' && m(`/communities/${ID}/webhooks`)) {
      assertCommunity(r![1]); requireRole(r![1], user.id, 'admin');
      if (isE2eeCommunity(r![1])) throw new HttpError(400, 'webhooks cannot post into end-to-end encrypted runes (they cannot hold keys)');
      lim(`whc:${user.id}`, 20, 3600_000);
      const b = await jbody(req);
      const ch = one<any>("SELECT id FROM channels WHERE id = ? AND community_id = ? AND kind = 'text'", String(b.channelId ?? ''), r![1]);
      if (!ch) throw new HttpError(400, 'invalid channel');
      const name = str(b.name, 1, 24, 'name').replace(/[^A-Za-z0-9_]+/g, '_');
      const id = randomUUID(), token = randomBytes(24).toString('base64url'), botId = randomUUID(), cid = r![1];
      tx(() => {
        run("INSERT INTO users (id, username, pw_hash, created_at, is_bot, owner_user_id) VALUES (?,?,'x',?,1,?)", botId, `wh_${name}_${randomBytes(2).toString('hex')}`, now(), user.id);
        run("INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?,?,'member',?)", cid, botId, now());
        run('INSERT INTO webhooks (id, community_id, channel_id, bot_user_id, token_hash, name, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)', id, cid, ch.id, botId, sha(token), name, user.id, now());
      });
      audit(cid, user.id, 'webhook.create', id, name);
      return [201, { id, path: `/api/webhooks/${id}/${token}` }]; // token shown once
    }
    if (method === 'DELETE' && m(`/webhooks/${ID}`)) {
      const wh = one<any>('SELECT * FROM webhooks WHERE id = ?', r![1]);
      if (!wh) throw new HttpError(404, 'not found');
      assertCommunity(wh.community_id); requireRole(wh.community_id, user.id, 'admin');
      tx(() => { run('DELETE FROM webhooks WHERE id = ?', wh.id); removeUserData(wh.bot_user_id); });
      audit(wh.community_id, user.id, 'webhook.delete', wh.id);
      return [200, { ok: true }];
    }
    if (method === 'GET' && m(`/communities/${ID}/search`)) {
      requireRole(r![1], user.id, 'member');
      if (isE2eeCommunity(r![1])) throw new HttpError(400, 'this rune is end-to-end encrypted: search runs on your device');
      lim(`search:${user.id}`, 30, 60_000);
      const q = str(url.searchParams.get('q'), 2, 100, 'query');
      const cid = r![1];
      const clauses = ['c.community_id = ?', 'm.deleted = 0'];
      const args: (string | number)[] = [cid];
      const cursor = Number(url.searchParams.get('beforeSeq'));
      if (Number.isSafeInteger(cursor) && cursor > 0) { clauses.push('m.seq < ?'); args.push(cursor); }
      for (const term of q.split(/\s+/)) {
        const match = /^(from|in|mentions|has|pinned|before|after):(.+)$/i.exec(term);
        const key = match?.[1].toLowerCase(), value = match?.[2] ?? '';
        if (key === 'from') { clauses.push('u.username = ? COLLATE NOCASE'); args.push(value.replace(/^@/, '')); }
        else if (key === 'in') { clauses.push('c.name = ? COLLATE NOCASE'); args.push(value.replace(/^#/, '')); }
        else if (key === 'pinned' && /^(true|false)$/.test(value)) clauses.push((value === 'true' ? '' : 'NOT ') + 'EXISTS (SELECT 1 FROM pins p WHERE p.message_id=m.id)');
        else if (key === 'has' && ['image','audio','video','file'].includes(value)) {
          clauses.push('EXISTS (SELECT 1 FROM attachments a WHERE a.message_id=m.id AND a.mime LIKE ?)'); args.push(value === 'file' ? '%' : value+'/%');
        }
        else if (key === 'has' && value === 'link') clauses.push("(m.content LIKE '%https://%' OR m.content LIKE '%http://%')");
        else if ((key === 'before' || key === 'after') && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))) {
          clauses.push(key === 'before' ? 'm.created_at < ?' : 'm.created_at >= ?'); args.push(Date.parse(value));
        } else {
          clauses.push("m.content LIKE ? ESCAPE '\\'");
          args.push(`%${esc(key === 'mentions' ? '@' + value.replace(/^@/, '') : term)}%`);
        }
      }
      const rows = all<any>(`SELECT m.*, c.name AS channel_name FROM messages m JOIN channels c ON c.id=m.channel_id
        JOIN users u ON u.id=m.author_id WHERE ${clauses.join(' AND ')} ORDER BY m.seq DESC LIMIT 100`, ...args);
      const visible = rows.filter(x => chanAccess({ id: x.channel_id, community_id: cid }, user.id, 'view'));
      return [200, { results: visible.map(x => ({ ...msgOut(x), channelName: x.channel_name })), next: rows.length === 100 ? rows[99].seq : null }];
    }

    if (method === 'PUT' && path === '/me/birth') { // month and year only; asked once
      lim(`birth:${user.id}`, 10, 3600_000);
      const u = fullUser(), mth = String((await jbody(req)).birth ?? '').match(/^(\d{4})-(0[1-9]|1[0-2])$/);
      if (u.minor_until !== null) throw new HttpError(409, 'Your age is already set. Ask the person who runs this server if it is wrong');
      const y = Number(mth?.[1]), turns = (n: number) => Date.UTC(y + n, Number(mth?.[2]), 1); // counted from the month after, so nobody is taken for older than they are
      if (!mth || y < new Date().getUTCFullYear() - 120 || Date.UTC(y, Number(mth[2]) - 1, 1) > now()) throw new HttpError(400, 'Choose the month and year you were born');
      if (turns(13) > now()) {
        if (u.is_admin) throw new HttpError(403, 'You need to be at least 13 to use Converune');
        if (u.created_at > now() - 86400_000 && !ownedWithOthers(user.id).length) tx(() => { for (const c of all<{ id: string }>("SELECT id FROM communities WHERE owner_id = ? AND kind = 'community'", user.id)) deleteCommunity(c.id); removeUserData(user.id); });
        else { run('UPDATE users SET suspended = 1 WHERE id = ?', user.id); run('DELETE FROM sessions WHERE user_id = ?', user.id); dropUserSockets(user.id); }
        throw new HttpError(403, 'You need to be at least 13 to use Converune, so this account has been closed', { tooYoung: true });
      }
      run('UPDATE users SET minor_until = ? WHERE id = ?', turns(18) > now() ? turns(18) : 0, user.id);
      if (turns(18) <= now()) { // what was kept back while the age was unknown now shows as a request
        if (u.screen_dms !== 2) run("UPDATE members SET request_state = 'pending' WHERE user_id = ? AND request_state = 'hidden'", user.id);
        run('UPDATE friendships SET hidden = 0 WHERE (user_a = ? OR user_b = ?) AND requester != ?', user.id, user.id, user.id);
      }
      return [200, { user: me(fullUser()) }];
    }
    // Screening applies to future invitations. It does not change the encrypted group or reveal a decision to the sender.
    if (method === 'PUT' && path === '/me/dm-settings') {
      const {screenDms, friendsOnly} = await jbody(req);
      if (typeof (friendsOnly ?? screenDms) !== 'boolean') throw new HttpError(400,'expected a boolean');
      const level = friendsOnly ? 2 : screenDms || friendsOnly === false ? 1 : 0;
      run('UPDATE users SET screen_dms=? WHERE id=?',level,user.id);
      return [200,{screenDms:level > 0,friendsOnly:level === 2}];
    }
    if (method === 'PUT' && m(`/dms/${ID}/request`)) {
      const cid = r![1];
      const {action} = await jbody(req);
      if (!['accept','hide','restore'].includes(action)) throw new HttpError(400,'invalid action');
      if (!dmRequest(cid,user.id) || commKind(cid) === 'community') throw new HttpError(404,'request not found');
      run('UPDATE members SET request_state=? WHERE community_id=? AND user_id=?',action === 'accept' ? null : action === 'hide' ? 'hidden' : 'pending',cid,user.id);
      notifyUser(user.id,{type:'dm.request'});
      if (action === 'accept') for (const o of all<any>('SELECT user_id FROM members WHERE community_id = ? AND user_id != ?', cid, user.id)) notifyUser(o.user_id, { type: 'dm.request' });
      return [200,{ok:true}];
    }
    // ---- direct messages ----
    if (method === 'GET' && path === '/dms')
      return [200, { dms: all(`SELECT c.id, c.kind FROM communities c JOIN members m ON m.community_id = c.id WHERE m.user_id = ? AND c.kind != 'community'${young(user.id) ? " AND COALESCE(m.request_state, '') != 'hidden'" : ''} ORDER BY c.created_at`, user.id).map((c) => dmShape(c, user.id)) }];
    if (method === 'POST' && path === '/dms') {
      lim(`dm:${user.id}`, 20, 3600_000);
      const names = (await jbody(req)).usernames;
      if (!Array.isArray(names) || names.length < 1 || names.length > 9 || names.some((n) => typeof n !== 'string')) throw new HttpError(400, 'invalid usernames');
      const others = [...new Set(names.map((n: string) => n.toLowerCase()))].map((n) => one<any>('SELECT id, username FROM users WHERE username = ? AND deleted_at IS NULL', n));
      if (others.some((o) => !o)) throw new HttpError(404, 'user not found');
      const ids: string[] = [...new Set<string>(others.map((o: any) => o.id))].filter((i) => i !== user.id);
      if (!ids.length) throw new HttpError(400, 'need at least one other person');
      if (ids.some((i) => blocked(user.id, i))) throw new HttpError(403, 'cannot message this user');
      const kind = ids.length === 1 ? 'dm' : 'group';
      if (kind === 'dm') {
        const ex = one<any>(`SELECT c.id, c.kind FROM communities c WHERE c.kind = 'dm' AND c.e2ee = 1
          AND EXISTS (SELECT 1 FROM members WHERE community_id = c.id AND user_id = ?) AND EXISTS (SELECT 1 FROM members WHERE community_id = c.id AND user_id = ?)`, user.id, ids[0]);
        if (ex) return [200, dmShape(ex, user.id)];
      }
      mayReachOut(user, ids);
      const cid = randomUUID(), t = now();
      tx(() => {
        run('INSERT INTO communities (id, name, owner_id, created_at, kind, e2ee) VALUES (?,?,?,?,?,1)', cid, kind, user.id, t, kind);
        run('INSERT INTO members (community_id, user_id, role, joined_at) VALUES (?,?,?,?)', cid, user.id, kind === 'group' ? 'owner' : 'member', t);
        for (const i of ids) {
          run("INSERT INTO members (community_id, user_id, role, joined_at, request_state) VALUES (?,?,'member',?,?)", cid, i, t, arrival(user.id, i));
        }
        run("INSERT INTO channels (id, community_id, name, created_at, kind) VALUES (?,?,?,?,'text')", randomUUID(), cid, 'chat', t);
      });
      for (const i of ids) if (dmRequest(cid, i) !== 'hidden') notifyUser(i, { type: 'dm.create', dm: dmShape({ id: cid, kind }, i) });
      return [201, dmShape({ id: cid, kind }, user.id)];
    }

    // ---- encrypted communities: group lifecycle (the server orders commits and enforces who may be added) ----
    if (method === 'POST' && m(`/communities/${ID}/mls/init`)) {
      const c = one<any>("SELECT * FROM communities WHERE id = ? AND kind = 'community' AND e2ee = 1", r![1]);
      if (!c || c.owner_id !== user.id) throw new HttpError(404, 'not found');
      if (c.mls_ready) throw new HttpError(409, 'already initialised');
      run('UPDATE communities SET mls_ready = 1 WHERE id = ?', c.id);
      broadcast(c.id, { type: 'mls.pending', communityId: c.id });
      return [200, { ok: true }];
    }
    if (method === 'GET' && m(`/communities/${ID}/mls`)) {
      requireRole(r![1], user.id, 'member');
      const c = one<any>("SELECT mls_epoch, mls_ready, e2ee FROM communities WHERE id = ? AND kind = 'community'", r![1]);
      if (!c?.e2ee) throw new HttpError(400, 'this rune is not end-to-end encrypted');
      const ids = (t: string) => all<{ user_id: string }>(`SELECT user_id FROM ${t} WHERE community_id = ?`, r![1]).map((x) => x.user_id);
      return [200, {
        rooms: rooms.list(r![1], user.id, url.searchParams.has('todo')),
        epoch: c.mls_epoch, ready: !!c.mls_ready, roster: ids('mls_roster'), removed: ids('mls_removed'),
        members: all<any>('SELECT m.user_id AS id, u.username FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ?', r![1]),
        pending: all<any>('SELECT p.user_id AS id, u.username FROM mls_pending p JOIN users u ON u.id = p.user_id WHERE p.community_id = ?', r![1]),
      }];
    }
    if (method === 'POST' && m(`/communities/${ID}/mls/commit`)) {
      requireRole(r![1], user.id, 'member');
      lim(`commit:${user.id}`, 60, 60_000);
      const c = one<any>("SELECT * FROM communities WHERE id = ? AND kind = 'community' AND e2ee = 1", r![1]);
      if (!c || !c.mls_ready) throw new HttpError(400, 'encryption is not ready');
      const b = await bigBody(req);
      requireRole(c.id,user.id,'member');
      if (one('SELECT mls_epoch FROM communities WHERE id=?',c.id)?.mls_epoch !== c.mls_epoch) throw new HttpError(409,'stale epoch');
      const b64 = (x: unknown, max: number) => typeof x === 'string' && x.length > 0 && x.length <= max && /^[A-Za-z0-9+/]+={0,2}$/.test(x);
      if (b.baseEpoch !== c.mls_epoch) throw new HttpError(409, 'stale epoch', { epoch: c.mls_epoch });
      if (!b64(b.commit, 400_000)) throw new HttpError(400, 'invalid commit');
      const added: string[] = Array.isArray(b.addedUsers) ? [...new Set<string>(b.addedUsers.map(String))] : [];
      const removed: string[] = Array.isArray(b.removedUsers) ? [...new Set<string>(b.removedUsers.map(String))] : [];
      if (!added.length && !removed.length) throw new HttpError(400, 'a commit must add or remove someone');
      for (const u of added) if (!one('SELECT 1 FROM mls_pending WHERE community_id = ? AND user_id = ?', c.id, u) || !one('SELECT 1 FROM members WHERE community_id = ? AND user_id = ?', c.id, u)) throw new HttpError(400, 'can only add members who are waiting to be let in');
      for (const u of removed) if (!one('SELECT 1 FROM mls_removed WHERE community_id = ? AND user_id = ?', c.id, u)) throw new HttpError(400, 'can only remove people who left or were removed');
      let devs: { id: string; user_id: string }[] = [];
      if (added.length) {
        if (!b64(b.welcome, 800_000) || !Array.isArray(b.devices) || b.devices.length > 100) throw new HttpError(400, 'invalid welcome');
        devs = [...new Set<string>(b.devices.map(String))].map((id) => one<any>('SELECT id, user_id FROM devices WHERE id = ?', id));
        if (devs.some((d) => !d || !added.includes(d.user_id))) throw new HttpError(400, 'welcome addresses a device that is not being added');
        for (const u of added) if (!devs.some((d) => d.user_id === u)) throw new HttpError(400, 'every added member needs a device in the welcome');
      }
      tx(() => {
        run('INSERT INTO mls_commits (community_id, epoch, author_id, data, created_at) VALUES (?,?,?,?,?)', c.id, c.mls_epoch, user.id, Buffer.from(b.commit, 'base64'), now());
        run('UPDATE communities SET mls_epoch = mls_epoch + 1 WHERE id = ?', c.id);
        const wb = added.length ? Buffer.from(b.welcome, 'base64') : null;
        for (const d of devs) run('INSERT INTO welcomes (community_id, device_id, data, created_at) VALUES (?,?,?,?)', c.id, d.id, wb, now());
        for (const u of added) run('DELETE FROM mls_pending WHERE community_id = ? AND user_id = ?', c.id, u);
        for (const u of removed) run('DELETE FROM mls_removed WHERE community_id = ? AND user_id = ?', c.id, u);
      });
      broadcast(c.id, { type: 'mls.pending', communityId: c.id });
      for (const u of added) notifyUser(u, { type: 'mls.welcome', communityId: c.id });
      return [200, { epoch: c.mls_epoch + 1 }];
    }
    if (method === 'GET' && m(`/communities/${ID}/mls/log`)) {
      requireRole(r![1], user.id, 'member');
      const c = one<any>("SELECT mls_epoch, e2ee FROM communities WHERE id = ? AND kind = 'community'", r![1]);
      if (!c?.e2ee) throw new HttpError(400, 'this rune is not end-to-end encrypted');
      const epoch = Number(url.searchParams.get('epoch')), after = Number(url.searchParams.get('after') ?? 0) | 0;
      if (!Number.isInteger(epoch) || epoch < 0) throw new HttpError(400, 'epoch required');
      const rows = all<any>(`SELECT m.id, m.seq, m.channel_id, m.author_id, m.ciphertext, m.deleted FROM messages m JOIN channels ch ON ch.id = m.channel_id
        WHERE ch.community_id = ? AND m.room IS NULL AND m.epoch = ? AND m.seq > ? ORDER BY m.seq LIMIT 500`, r![1], epoch, after);
      const access = new Map<string,boolean>();
      const visible = rows.filter(row => {
        if (!access.has(row.channel_id)) access.set(row.channel_id,chanAccess({id:row.channel_id,community_id:r![1]},user.id,'view'));
        return access.get(row.channel_id);
      });
      const commit = rows.length < 500 ? one<any>('SELECT author_id, data,device_change FROM mls_commits WHERE community_id = ? AND epoch = ?', r![1], epoch) : undefined;
      return [200, {
        epoch: c.mls_epoch, more: rows.length >= 500, cursor:rows.at(-1)?.seq ?? after,
        messages: visible.map((x) => ({ id: x.id, seq: x.seq, channelId: x.channel_id, authorId: x.author_id, deleted: !!x.deleted, ciphertext: x.deleted || !x.ciphertext ? undefined : Buffer.from(x.ciphertext).toString('base64') })),
        commit: commit ? { deviceChange:JSON.parse(commit.device_change),authorId: commit.author_id, data: Buffer.from(commit.data).toString('base64') } : null,
      }];
    }

    // ---- end-to-end encryption delivery service (opaque blobs only) ----
    if (method === 'PUT' && m(`/e2ee/devices/${ID}/keypackages`)) {
      lim(`kp:${user.id}`, 30, 3600_000);
      const dev = one<any>('SELECT * FROM devices WHERE id = ?', r![1]);
      if (dev && dev.user_id !== user.id) throw new HttpError(403, 'not your device');
      const b = await bigBody(req), list = b.keyPackages;
      if (!Array.isArray(list) || !list.length || list.length > 50 || list.some((x: unknown) => typeof x !== 'string' || x.length > 30_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(x))) throw new HttpError(400, 'invalid key packages');
      if (!dev) {
        // Browsers that cleared their storage leave dead devices behind; the one unused for longest makes room.
        if (one<{ n: number }>('SELECT COUNT(*) AS n FROM devices WHERE user_id = ?', user.id)!.n >= 10) run('DELETE FROM devices WHERE id = (SELECT id FROM devices WHERE user_id = ? ORDER BY MAX(last_seen, created_at) LIMIT 1)', user.id);
        run('INSERT INTO devices (id, user_id, created_at, last_seen) VALUES (?,?,?,?)', r![1], user.id, now(), now());
      }
      if (!b.replace && one<{ n: number }>('SELECT COUNT(*) AS n FROM key_packages WHERE device_id = ? AND used = 0', r![1])!.n + list.length > 200) throw new HttpError(409, 'enough key packages already stored');
      tx(() => { if (b.replace) run('DELETE FROM key_packages WHERE device_id = ? AND used = 0', r![1]); for (const x of list) run('INSERT INTO key_packages (device_id, user_id, data, created_at) VALUES (?,?,?,?)', r![1], user.id, Buffer.from(x, 'base64'), now()); });
      return [200, { ok: true }];
    }
    if (method === 'GET' && m(`/e2ee/devices/${ID}/keypackages`)) {
      const dev = one<any>('SELECT * FROM devices WHERE id = ?', r![1]);
      if (dev && dev.user_id !== user.id) throw new HttpError(403, 'not your device');
      if (dev) run('UPDATE devices SET last_seen = ? WHERE id = ?', now(), dev.id);
      return [200, { registered: !!dev, unused: dev ? one<{ n: number }>('SELECT COUNT(*) AS n FROM key_packages WHERE device_id = ? AND used = 0', dev.id)!.n : 0, newest: dev ? one<any>('SELECT MAX(created_at) AS t FROM key_packages WHERE device_id = ? AND used = 0', dev.id)?.t ?? 0 : 0 }];
    }
    if (method === 'GET' && m('/e2ee/users/([A-Za-z0-9_]{3,32})/keypackages')) {
      lim(`kpfetch:${user.id}`, 400, 3600_000);
      const tu = one<any>('SELECT id FROM users WHERE username = ? AND deleted_at IS NULL', r![1]);
      if (!tu || blocked(user.id, tu.id)) throw new HttpError(404, 'user not found');
      const packages: { deviceId: string; keyPackage: string }[] = [];
      tx(() => {
        for (const d of all<{ id: string }>('SELECT id FROM devices WHERE user_id = ?', tu.id)) {
          if (url.searchParams.has('device') && url.searchParams.get('device') !== d.id) continue;
          const kp = one<{ id: number; data: Uint8Array }>('SELECT id, data FROM key_packages WHERE device_id = ? AND used = 0 ORDER BY id LIMIT 1', d.id);
          if (!kp) continue;
          run('UPDATE key_packages SET used = 1 WHERE id = ?', kp.id);
          packages.push({ deviceId: d.id, keyPackage: Buffer.from(kp.data).toString('base64') });
        }
      });
      return [200, { userId: tu.id, packages, devices: one<{ n: number }>('SELECT COUNT(*) AS n FROM devices WHERE user_id = ?', tu.id)!.n }];
    }
    if (m(`/e2ee/${ID}/recovery`) && ['POST','DELETE','GET'].includes(method)) {
      const cid = r![1], body = method === 'POST' ? await bigBody(req) : {};
      requireRole(cid,user.id,'member');
      if (!one('SELECT 1 FROM communities WHERE id=? AND e2ee=1 AND mls_ready=1',cid) || dmRequest(cid,user.id))
        throw new HttpError(403,'Unavailable conversation');
      if (method === 'GET') {
        return [200,{requests:all(`SELECT d.user_id AS id,u.username,d.device_id AS device,d.expires FROM device_requests d
          JOIN members m ON m.community_id=d.community_id AND m.user_id=d.user_id JOIN users u ON u.id=d.user_id
          WHERE d.community_id=? AND d.expires>? AND (d.user_id=? OR d.reviewer=? OR (d.reviewer IS NULL AND ?=1))`,cid,now(),user.id,user.id,
          Number(commKind(cid)==='dm' || role(cid,user.id)!=='member'))}];
      }
      if (method === 'DELETE') run('DELETE FROM device_requests WHERE community_id=? AND user_id=?',cid,user.id);
      else {
        lim('device-recover:'+user.id,10,3600000);
        if (!one('SELECT 1 FROM devices WHERE id=? AND user_id=?',String(body.device),user.id)) throw new HttpError(400,'Unknown device');
        let reviewer = null;
        if (body.reviewer) {
          const peer = one(`SELECT u.id FROM users u JOIN members m ON m.user_id=u.id
            WHERE m.community_id=? AND u.username=? AND u.is_bot=0 AND u.suspended=0 AND u.deleted_at IS NULL AND m.request_state IS NULL`,cid,String(body.reviewer));
          if (role(cid,user.id) !== 'owner' || !peer || peer.id === user.id || blocked(peer.id,user.id))
            throw new HttpError(400,'Choose a trusted member of this conversation');
          reviewer = peer.id;
          notifyUser(reviewer,{type:'device.request',communityId:cid});
        }
        run('INSERT OR REPLACE INTO device_requests (community_id,user_id,device_id,expires,reviewer) VALUES(?,?,?,?,?)',cid,user.id,body.device,now()+600000,reviewer);
      }
      for (const reviewer of all("SELECT user_id FROM members WHERE community_id=? AND (role!='member' OR user_id=? OR ?=1)",cid,user.id,Number(commKind(cid)==='dm')))
        notifyUser(reviewer.user_id,{type:'device.request',communityId:cid});
      return [200,{ok:true}];
    }
    if (method === 'POST' && m(`/e2ee/${ID}/devices`)) {
      const cid = r![1], b = await bigBody(req);
      lim('devices:'+user.id,30,3600000);
      requireRole(cid,user.id,'member');
      const c = one('SELECT * FROM communities WHERE id=? AND e2ee=1 AND mls_ready=1',cid);
      if (!c || dmRequest(cid,user.id)) throw new HttpError(403,'Unavailable conversation');
      const epoch = c.kind === 'community' ? c.mls_epoch : c.mls_epoch || 1;
      if (epoch !== b.epoch) throw new HttpError(409,'Conversation changed. Refresh and retry.');
      const device = String(b.device), target = one('SELECT user_id AS id FROM devices WHERE id=?',device);
      if (!target || !role(cid,target.id) || !['link','remove','recover'].includes(b.action)) throw new HttpError(400,'Unknown device');
      if (b.action === 'recover') {
        const request = one('SELECT reviewer FROM device_requests WHERE community_id=? AND user_id=? AND device_id=? AND expires>?',cid,target.id,device,now());
        const eligible = request?.reviewer ? request.reviewer === user.id && role(cid,target.id)==='owner'
          : c.kind === 'dm' || role(cid,user.id)!=='member';
        if (target.id === user.id || blocked(target.id,user.id) || !eligible || !request)
          throw new HttpError(403,'An active request and an eligible reviewer are required');
      } else if (target.id !== user.id) throw new HttpError(403,'Only manage your own devices');
      const valid = (x:unknown) => typeof x === 'string' && /^[a-zA-Z0-9+/]+={0,2}$/.test(x);
      if (!valid(b.commit) || (b.action !== 'remove' && !valid(b.welcome))) throw new HttpError(400,'Invalid device change');
      const detail = JSON.stringify({action:b.action,account:target.id,device});
      tx(() => {
        run('INSERT INTO mls_commits (community_id,epoch,author_id,data,created_at,device_change) VALUES (?,?,?,?,?,?)',cid,epoch,user.id,Buffer.from(b.commit,'base64'),now(),detail);
        run('UPDATE communities SET mls_epoch=? WHERE id=?',epoch+1,cid);
        if (b.action === 'recover') run('DELETE FROM welcomes WHERE community_id=? AND device_id IN (SELECT id FROM devices WHERE user_id=?)',cid,target.id);
        else run('DELETE FROM welcomes WHERE community_id=? AND device_id=?',cid,device);
        run('DELETE FROM device_requests WHERE community_id=? AND user_id=?',cid,target.id);
        if (b.action !== 'link') rooms.renew(cid,target.id);
        if (b.action !== 'remove') run('INSERT INTO welcomes (community_id,device_id,data,created_at,dm_epoch) VALUES (?,?,?,?,?)',cid,device,Buffer.from(b.welcome,'base64'),now(),epoch+1);
      });
      broadcast(cid,{type:'device.changed',communityId:cid});
      return [200,{epoch:epoch+1}];
    }
    // A signed-in device of a member adds itself (MLS external commit). The stored group info holds public keys only.
    if (m(`/e2ee/${ID}/(info|join|restart)`) && ['GET','PUT','POST'].includes(method)) {
      const cid = r![1], join = r![2] !== 'info', restart = r![2] === 'restart';
      if (!role(cid,user.id)) throw new HttpError(404,'not found');
      const c = one<any>('SELECT id,kind,mls_epoch FROM communities WHERE id=? AND e2ee=1 AND mls_ready=1',cid);
      if (!c || dmRequest(cid,user.id)) throw new HttpError(403,'Unavailable conversation');
      const epoch = c.kind === 'community' ? c.mls_epoch : c.mls_epoch || 1;
      const blob = (x:unknown,max:number) => { if (typeof x !== 'string' || !x || x.length > max || !/^[A-Za-z0-9+/]+={0,2}$/.test(x)) throw new HttpError(400,'invalid data'); return Buffer.from(x,'base64'); };
      if (method === 'GET' && !join) {
        if (one('SELECT 1 FROM mls_removed WHERE community_id=? AND user_id=?',cid,user.id)) throw new HttpError(409,'waiting for old keys to be removed');
        const i = one<any>('SELECT data FROM mls_info WHERE community_id=? AND epoch=?',cid,epoch), tried = url.searchParams.get('epoch');
        const commit = tried === null ? null : one<any>('SELECT data FROM mls_commits WHERE community_id=? AND epoch=?',cid,Number(tried) | 0);
        const allowed = all<{id:string}>('SELECT user_id AS id FROM members WHERE community_id=?1 UNION SELECT user_id FROM mls_roster WHERE community_id=?1 UNION SELECT user_id FROM mls_removed WHERE community_id=?1',cid).map(x => x.id);
        return [200,{epoch,info:i ? Buffer.from(i.data).toString('base64') : null,members:allowed,people:i ? undefined : all('SELECT u.id,u.username FROM members m JOIN users u ON u.id=m.user_id WHERE m.community_id=? AND m.request_state IS NULL AND u.is_bot=0 AND u.deleted_at IS NULL',cid),commit:commit ? Buffer.from(commit.data).toString('base64') : null}];
      }
      const b = await bigBody(req);
      if (method === 'PUT' && !join) {
        lim(`info:${user.id}`,200,600_000);
        const data = blob(b.info,900_000);
        if (b.epoch !== epoch) throw new HttpError(409,'Conversation changed');
        run('INSERT INTO mls_info (community_id,epoch,data) VALUES (?,?,?) ON CONFLICT(community_id) DO UPDATE SET epoch=excluded.epoch,data=excluded.data',cid,epoch,data);
        return [200,{ok:true}];
      }
      if (method !== 'POST' || !join) throw new HttpError(404,'not found');
      lim(`selfjoin:${user.id}`,120,3600_000);
      const commit = restart ? Buffer.alloc(0) : blob(b.commit,400_000), info = blob(b.info,900_000), device = String(b.device);
      if (!one('SELECT 1 FROM devices WHERE id=? AND user_id=?',device,user.id)) throw new HttpError(400,'Unknown device');
      if (b.epoch !== epoch || one('SELECT 1 FROM mls_removed WHERE community_id=? AND user_id=?',cid,user.id)) throw new HttpError(409,'Conversation changed');
      // Conversations from before devices could let themselves in have no stored group info. If no device that holds the keys has been back,
      // any member starts the keys afresh, for every device everybody has. Older messages stay with whoever could read them.
      const welcome = restart && b.welcome != null ? blob(b.welcome,900_000) : null;
      const devices = restart && Array.isArray(b.devices) ? [...new Set<string>(b.devices.map(String))].slice(0,1000).filter(x => one('SELECT 1 FROM devices d JOIN members m ON m.user_id=d.user_id AND m.community_id=? WHERE d.id=?',cid,x)) : [];
      if (restart && one('SELECT 1 FROM mls_info WHERE community_id=? AND epoch=?',cid,epoch)) throw new HttpError(409,'Conversation changed');
      tx(() => {
        run('INSERT INTO mls_commits (community_id,epoch,author_id,data,created_at,device_change) VALUES (?,?,?,?,?,?)',cid,epoch,user.id,commit,now(),JSON.stringify({action:restart ? 'restart' : 'join',account:user.id,device}));
        run('UPDATE communities SET mls_epoch=? WHERE id=?',epoch+1,cid);
        run('INSERT INTO mls_info (community_id,epoch,data) VALUES (?,?,?) ON CONFLICT(community_id) DO UPDATE SET epoch=excluded.epoch,data=excluded.data',cid,epoch+1,info);
        if (restart) { run('DELETE FROM welcomes WHERE community_id=?',cid); run('DELETE FROM mls_pending WHERE community_id=?',cid); run('DELETE FROM mls_removed WHERE community_id=?',cid); if (welcome) for (const x of devices) run('INSERT INTO welcomes (community_id,device_id,data,created_at,dm_epoch) VALUES (?,?,?,?,?)',cid,x,welcome,now(),epoch+1); }
        run('DELETE FROM welcomes WHERE community_id=? AND device_id=?',cid,device);
        run('DELETE FROM mls_pending WHERE community_id=? AND user_id=?',cid,user.id);
        run('DELETE FROM device_requests WHERE community_id=? AND user_id=?',cid,user.id);
      });
      broadcast(cid,{type:'device.changed',communityId:cid});
      return [200,{epoch:epoch+1}];
    }
    if (method === 'GET' && m(`/dms/${ID}/changes`)) {
      const cid = r![1];
      requireRole(cid,user.id,'member');
      const c = one("SELECT kind,owner_id,mls_epoch FROM communities WHERE id=? AND kind!='community' AND e2ee=1",cid);
      if (!c) throw new HttpError(404,'No encrypted DM');
      const epoch = Number(url.searchParams.get('epoch'));
      if (!Number.isSafeInteger(epoch) || epoch < 1) throw new HttpError(400,'Invalid epoch');
      const change = one('SELECT author_id,data,device_change FROM mls_commits WHERE community_id=? AND epoch=?',cid,epoch);
      const rows = change ? all(`SELECT m.id,m.seq,m.author_id,m.ciphertext FROM messages m JOIN channels ch ON ch.id=m.channel_id
        WHERE ch.community_id=? AND COALESCE(m.epoch,1)=? AND m.seq>? AND m.deleted=0 ORDER BY m.seq LIMIT 200`,cid,epoch,Number(url.searchParams.get('after') || 0)) : [];
      return [200,{epoch:c.mls_epoch || 1,owner:c.owner_id,kind:c.kind,
        members:all('SELECT user_id AS id FROM members WHERE community_id=?1 UNION SELECT user_id FROM mls_removed WHERE community_id=?1',cid), // whoever made an earlier change may have left since
        messages:rows.map(row => ({id:row.id,seq:row.seq,authorId:row.author_id,ciphertext:Buffer.from(row.ciphertext).toString('base64')})),
        change:change && {deviceChange:JSON.parse(change.device_change),author:change.author_id,data:Buffer.from(change.data).toString('base64')}}];
    }
    if (method === 'PUT' && m(`/dms/${ID}/expiry`)) {
      requireRole(r![1], user.id, 'member'); if (commKind(r![1]) === 'community' || dmRequest(r![1], user.id)) throw new HttpError(404, 'not found');
      lim(`expiry:${user.id}`, 20, 600_000);
      const ch = one<any>("SELECT id FROM channels WHERE community_id = ? AND kind = 'text'", r![1]), hours = (await bigBody(req)).hours; setExpiry(ch.id, hours);
      broadcast(r![1], { type: 'channel.update', communityId: r![1], channel: { id: ch.id, expireHours: hours }, by: user.id });
      return [200, { expireHours: hours }];
    }
    if (method === 'POST' && m(`/dms/${ID}/changes`)) {
      const cid = r![1], b = await bigBody(req);
      lim('dm-changes:'+user.id,20,3600000);
      requireRole(cid,user.id,'member');
      const c = one("SELECT * FROM communities WHERE id=? AND kind!='community' AND e2ee=1 AND mls_ready=1",cid);
      if (!c || dmRequest(cid,user.id)) throw new HttpError(403,'Unavailable DM');
      if ((c.mls_epoch || 1) !== b.epoch) throw new HttpError(409,'Refresh membership and retry');
      const target = one('SELECT user_id AS id FROM devices WHERE id=?',String(b.device));
      if (!target || ![b.commit,b.welcome].every(x => typeof x === 'string' && x.length && /^[a-zA-Z0-9+/]+={0,2}$/.test(x))) throw new HttpError(400,'Invalid change');
      const members = all('SELECT user_id AS id FROM members WHERE community_id=?',cid);
      const adding = target.id !== user.id;
      if (adding && one('SELECT 1 FROM mls_removed WHERE community_id=? AND user_id=?',cid,target.id)) throw new HttpError(409,'They left this group. Start a new one to talk with them again.');
      if (adding && (c.kind !== 'group' || c.owner_id !== user.id || members.length >= 10 ||
          members.some(u => u.id === target.id || blocked(u.id,target.id)) ||
          !one("SELECT 1 FROM friendships WHERE user_a=? AND user_b=? AND status='accepted'",...pair(user.id,target.id))))
        throw new HttpError(403,'Only the group creator can add an unblocked friend');
      tx(() => {
        if (adding) run("INSERT INTO members (community_id,user_id,role,joined_at,dm_join_epoch) VALUES (?,?,'member',?,?)",cid,target.id,now(),b.epoch+1);
        run('INSERT INTO mls_commits (community_id,epoch,author_id,data,created_at) VALUES (?,?,?,?,?)',cid,b.epoch,user.id,Buffer.from(b.commit,'base64'),now());
        run('INSERT INTO welcomes (community_id,device_id,data,created_at,dm_epoch) VALUES (?,?,?,?,?)',cid,b.device,Buffer.from(b.welcome,'base64'),now(),b.epoch+1);
        run('UPDATE communities SET mls_epoch=? WHERE id=?',b.epoch+1,cid);
      });
      for (const id of new Set([...members.map(m => m.id),target.id])) notifyUser(id,{type:'dm.changed',dmId:cid});
      return [200,{ok:true}];
    }
    if (method === 'POST' && m(`/dms/${ID}/mls`)) {
      const c = one<any>("SELECT * FROM communities WHERE id = ? AND kind != 'community'", r![1]);
      if (!c || !one('SELECT 1 FROM members WHERE community_id = ? AND user_id = ?', c.id, user.id)) throw new HttpError(404, 'not found');
      if (!c.e2ee || c.owner_id !== user.id) throw new HttpError(403, 'only the creator can set up encryption');
      if (c.mls_ready) throw new HttpError(409, 'encryption is already set up');
      const b = await bigBody(req);
      // Somebody whose waiting keys have run out is left out of the welcome. With `info` their device lets itself in when it is next opened.
      if (!Array.isArray(b.devices) || b.devices.length > 100 || (!b.devices.length && !b.info) || (b.devices.length ? typeof b.welcome !== 'string' || b.welcome.length > 400_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.welcome) : b.welcome !== undefined)) throw new HttpError(400, 'invalid welcome');
      const covered = new Set<string>();
      const devs = [...new Set<string>(b.devices.map(String))].map((id) => {
        const d = one<any>('SELECT * FROM devices WHERE id = ?', id);
        if (!d || d.user_id === user.id || !one('SELECT 1 FROM members WHERE community_id = ? AND user_id = ?', c.id, d.user_id)) throw new HttpError(400, 'welcome addresses a device that is not a member');
        covered.add(d.user_id); return d.id as string;
      });
      for (const mm of all<{ user_id: string }>('SELECT user_id FROM members WHERE community_id = ? AND user_id != ?', c.id, user.id)) if (!covered.has(mm.user_id) && !(b.info && one('SELECT 1 FROM devices WHERE user_id = ?', mm.user_id))) throw new HttpError(400, 'every member needs at least one device in the group');
      if (b.info !== undefined && (typeof b.info !== 'string' || b.info.length > 900_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.info))) throw new HttpError(400, 'invalid data');
      const data = Buffer.from(b.welcome ?? '', 'base64');
      tx(() => { if (b.info) run('INSERT OR REPLACE INTO mls_info (community_id, epoch, data) VALUES (?,1,?)', c.id, Buffer.from(b.info, 'base64')); for (const d of devs) run('INSERT INTO welcomes (community_id, device_id, data, created_at) VALUES (?,?,?,?)', c.id, d, data, now()); run('UPDATE communities SET mls_ready = 1 WHERE id = ?', c.id); });
      for (const mm of all<{ user_id: string }>('SELECT user_id FROM members WHERE community_id = ? AND user_id != ?', c.id, user.id)) notifyUser(mm.user_id, { type: 'dm.create', dm: dmShape(c, mm.user_id) });
      return [200, { ok: true }];
    }
    if (method === 'GET' && path === '/e2ee/welcomes') {
      const did = url.searchParams.get('deviceId') ?? '';
      const dev = one<any>('SELECT * FROM devices WHERE id = ?', did);
      if (!dev || dev.user_id !== user.id) throw new HttpError(404, 'unknown device');
      return [200, { welcomes: all<any>('SELECT id, community_id, data, dm_epoch FROM welcomes WHERE device_id = ? ORDER BY id LIMIT 50', did).map((w) => ({
        id: w.id, communityId: w.community_id, welcome: Buffer.from(w.data).toString('base64'),
        kind: commKind(w.community_id), roster: all<any>(`SELECT user_id FROM ${commKind(w.community_id) === 'community' ? 'mls_roster' : 'mls_removed'} WHERE community_id = ?`, w.community_id).map((x) => x.user_id),
        members: all('SELECT u.id, u.username FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? AND m.dm_join_epoch <= ?', w.community_id,w.dm_epoch) })) }];
    }
    if (method === 'DELETE' && m('/e2ee/welcomes/(\\d+)')) {
      const w = one<any>('SELECT w.id, d.user_id FROM welcomes w JOIN devices d ON d.id = w.device_id WHERE w.id = ?', Number(r![1]));
      if (!w || w.user_id !== user.id) throw new HttpError(404, 'not found');
      run('DELETE FROM welcomes WHERE id = ?', w.id);
      return [200, { ok: true }];
    }

    // ---- messages ----
    if (method === 'POST' && m(`/messages/${ID}/reminder`)) {
      const msg = one<any>('SELECT id, channel_id FROM messages WHERE id = ? AND deleted = 0', r![1]); if (!msg) throw new HttpError(404, 'not found');
      channelFor(msg.channel_id, user.id); lim(`remind:${user.id}`, 60, 3600_000);
      const minutes = (await jbody(req)).minutes; if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60 * 24 * 366) throw new HttpError(400, 'pick a time within a year');
      if (one<any>('SELECT COUNT(*) AS n FROM reminders WHERE user_id = ?', user.id).n >= 100) throw new HttpError(400, 'you have 100 reminders waiting; clear some first');
      run('DELETE FROM reminders WHERE user_id = ? AND message_id = ?', user.id, msg.id);
      const id = randomUUID(), at = now() + minutes * 60_000; run('INSERT INTO reminders (id, user_id, message_id, at) VALUES (?,?,?,?)', id, user.id, msg.id, at);
      return [201, { id, at }];
    }
    if (method === 'GET' && path === '/reminders') {
      const rows = all<any>('SELECT r.id, r.at, r.message_id, m.channel_id, ch.community_id FROM reminders r JOIN messages m ON m.id = r.message_id JOIN channels ch ON ch.id = m.channel_id WHERE r.user_id = ? ORDER BY r.at', user.id);
      return [200, { reminders: rows.filter((x) => role(x.community_id, user.id) && chanAccess({ id: x.channel_id, community_id: x.community_id }, user.id, 'view')).map((x) => ({ id: x.id, at: x.at, due: x.at <= now(), messageId: x.message_id, channelId: x.channel_id })) }];
    }
    if (method === 'DELETE' && m(`/reminders/${ID}`)) { run('DELETE FROM reminders WHERE id = ? AND user_id = ?', r![1], user.id); return [200, { ok: true }]; }
    if (method === 'GET' && m(`/channels/${ID}/revision`)) {
      const ch = channelFor(r![1],user.id);
      return [200,{revision:one<any>('SELECT COALESCE(MAX(rev),0) AS rev FROM messages WHERE channel_id=?',ch.id).rev}];
    }
    if (method === 'GET' && m(`/channels/${ID}/messages`)) {
      channelFor(r![1], user.id);
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) | 0, 1), 200);
      const since = url.searchParams.get('since'), before = url.searchParams.get('before');
      let rows: any[];
      const around = url.searchParams.get('around');
      if (around) {
        const target = one<{seq: number}>('SELECT seq FROM messages WHERE channel_id=? AND id=?', r![1], around);
        if (!target) throw new HttpError(404, 'message unavailable');
        const prev = all<any>('SELECT * FROM messages WHERE channel_id=? AND seq<? ORDER BY seq DESC LIMIT 30', r![1], target.seq);
        const next = all<any>('SELECT * FROM messages WHERE channel_id=? AND seq>=? ORDER BY seq LIMIT 31', r![1], target.seq);
        return [200, { messages: [...prev.reverse(), ...next].map(msgOut), older: prev.length === 30, newer: next.length === 31 }];
      }
      if (since !== null) rows = all('SELECT * FROM messages WHERE channel_id = ? AND rev > ? ORDER BY rev LIMIT 500', r![1], Number(since) | 0);
      else if (before !== null) rows = all('SELECT * FROM (SELECT * FROM messages WHERE channel_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?) ORDER BY seq', r![1], Number(before) | 0, limit);
      else rows = all('SELECT * FROM (SELECT * FROM messages WHERE channel_id = ? ORDER BY seq DESC LIMIT ?) ORDER BY seq', r![1], limit);
      return [200, { messages: rows.map(msgOut) }];
    }
    if (method === 'POST' && m(`/channels/${ID}/messages`)) {
      const ch = channelFor(r![1], user.id);
      lim(`msg:${user.id}`, 30, 10_000);
      return postMessage(user, ch, await jbody(req));
    }
    // ---- private notes about people: only the author can ever read them ----
    if ((method === 'GET' || method === 'PUT') && m(`/users/${ID}/note`)) {
      if (method === 'GET') return [200, { note: one<{ note: string }>('SELECT note FROM user_notes WHERE owner_id = ? AND target_id = ?', user.id, r![1])?.note ?? '' }];
      lim(`note:${user.id}`, 60, 60_000);
      const raw = (await jbody(req)).note, note = raw === '' ? '' : str(raw, 1, 500, 'note');
      if (!one('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', r![1])) throw new HttpError(404, 'not found');
      if (note) run('INSERT INTO user_notes (owner_id, target_id, note, updated_at) VALUES (?,?,?,?) ON CONFLICT (owner_id, target_id) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at', user.id, r![1], note, now());
      else run('DELETE FROM user_notes WHERE owner_id = ? AND target_id = ?', user.id, r![1]);
      return [200, { note }];
    }

    // ---- ban appeals: a banned person asks the community's admins to lift the ban ----
    if (method === 'POST' && m(`/communities/${ID}/appeals`)) {
      assertCommunity(r![1]);
      lim(`appeal:${user.id}`, 5, 3600_000);
      if (!one('SELECT 1 FROM bans WHERE community_id = ? AND user_id = ?', r![1], user.id)) throw new HttpError(400, 'you are not banned from this rune');
      const message = str((await jbody(req)).message, 10, 1000, 'message');
      if (one("SELECT 1 FROM appeals WHERE community_id = ? AND user_id = ? AND status = 'pending'", r![1], user.id)) throw new HttpError(409, 'you already have an appeal waiting for review');
      if (one("SELECT 1 FROM appeals WHERE community_id = ? AND user_id = ? AND status = 'denied' AND resolved_at > ?", r![1], user.id, now() - 7 * 86400_000)) throw new HttpError(429, 'a previous appeal was declined; you can appeal again after 7 days');
      const id = randomUUID();
      run('INSERT INTO appeals (id, community_id, user_id, message, created_at) VALUES (?,?,?,?,?)', id, r![1], user.id, message, now());
      audit(r![1], user.id, 'appeal.submit', id);
      return [201, { id }];
    }
    if (method === 'GET' && path === '/appeals') {
      return [200, { appeals: all<any>('SELECT a.id, a.community_id, c.name AS community, a.message, a.status, a.note, a.created_at FROM appeals a JOIN communities c ON c.id = a.community_id WHERE a.user_id = ? ORDER BY a.created_at DESC LIMIT 20', user.id)
        .map((a) => ({ id: a.id, communityId: a.community_id, community: a.community, message: a.message, status: a.status, note: a.note, createdAt: a.created_at })) }];
    }
    if (method === 'GET' && m(`/communities/${ID}/appeals`)) {
      assertCommunity(r![1]); requirePerm(r![1], user.id, 'ban');
      return [200, { appeals: all<any>("SELECT a.id, u.username, a.message, a.created_at, b.reason AS banReason FROM appeals a JOIN users u ON u.id = a.user_id LEFT JOIN bans b ON b.community_id = a.community_id AND b.user_id = a.user_id WHERE a.community_id = ? AND a.status = 'pending' ORDER BY a.created_at", r![1])
        .map((a) => ({ id: a.id, username: a.username, message: a.message, banReason: a.banReason ?? null, createdAt: a.created_at })) }];
    }
    if (method === 'POST' && m(`/appeals/${ID}/resolve`)) {
      const ap = one<any>("SELECT * FROM appeals WHERE id = ? AND status = 'pending'", r![1]);
      if (!ap) throw new HttpError(404, 'not found');
      requirePerm(ap.community_id, user.id, 'ban');
      const b = await jbody(req);
      const accept = b.action === 'accept';
      if (b.action !== 'accept' && b.action !== 'deny') throw new HttpError(400, 'action must be accept or deny');
      const note = b.note == null || b.note === '' ? null : str(b.note, 1, 500, 'note');
      tx(() => {
        run('UPDATE appeals SET status = ?, note = ?, resolved_by = ?, resolved_at = ? WHERE id = ?', accept ? 'accepted' : 'denied', note, user.id, now(), ap.id);
        if (accept) run('DELETE FROM bans WHERE community_id = ? AND user_id = ?', ap.community_id, ap.user_id);
      });
      audit(ap.community_id, user.id, accept ? 'appeal.accept' : 'appeal.deny', ap.user_id);
      return [200, { ok: true }];
    }

    // ---- scheduled messages: plaintext communities only (the server cannot encrypt for a user) ----
    if (method === 'GET' && path === '/scheduled') {
      return [200, { scheduled: all<any>("SELECT id, channel_id, content, send_at, status, error FROM scheduled_messages WHERE author_id = ? AND (status = 'pending' OR created_at > ?) ORDER BY send_at LIMIT 100", user.id, now() - 86400_000)
        .map((x) => ({ id: x.id, channelId: x.channel_id, content: x.content, sendAt: x.send_at, status: x.status, error: x.error })) }];
    }
    if (method === 'POST' && m(`/channels/${ID}/scheduled`)) {
      const ch = channelFor(r![1], user.id);
      const cm = one<{ kind: string; e2ee: number }>('SELECT kind, e2ee FROM communities WHERE id = ?', ch.community_id);
      if (!cm || cm.kind !== 'community' || cm.e2ee) throw new HttpError(400, 'scheduling needs a rune that is not end-to-end encrypted, because the server cannot encrypt for you');
      if (ch.kind === 'forum') throw new HttpError(400, 'start a post instead of writing directly in a forum');
      const b = await jbody(req);
      const content = typeof b.content === 'string' ? b.content.trim() : '';
      if (!content || content.length > 4000) throw new HttpError(400, 'invalid content');
      const sendAt = Number(b.sendAt);
      if (!Number.isFinite(sendAt)) throw new HttpError(400, 'sendAt must be a time in milliseconds');
      if (sendAt < now() + 30_000) throw new HttpError(400, 'pick a time at least 30 seconds from now');
      if (sendAt > now() + 30 * 86400_000) throw new HttpError(400, 'at most 30 days ahead');
      if (!chanAccess(ch, user.id, 'send') && role(ch.community_id, user.id) !== 'owner') throw new HttpError(403, 'you cannot send messages in this channel');
      if (one<{ n: number }>("SELECT COUNT(*) AS n FROM scheduled_messages WHERE author_id = ? AND status = 'pending'", user.id)!.n >= 25) throw new HttpError(429, 'you have 25 scheduled messages already');
      const id = randomUUID();
      run('INSERT INTO scheduled_messages (id, author_id, channel_id, content, send_at, created_at) VALUES (?,?,?,?,?,?)', id, user.id, ch.id, content, Math.floor(sendAt), now());
      return [201, { id, sendAt: Math.floor(sendAt) }];
    }
    if (method === 'DELETE' && m(`/scheduled/${ID}`)) {
      const x = run("DELETE FROM scheduled_messages WHERE id = ? AND author_id = ? AND status = 'pending'", r![1], user.id);
      if (!x.changes) throw new HttpError(404, 'not found');
      return [200, { ok: true }];
    }
    if (method === 'POST' && m(`/channels/${ID}/read`)) {
      const ch = channelFor(r![1], user.id);
      const seq = Number((await jbody(req)).seq) || maxSeq(ch.id);
      if (!Number.isSafeInteger(seq) || seq < 0 || seq > maxSeq(ch.id)) throw new HttpError(400, 'invalid read position');
      run('INSERT INTO channel_reads (user_id, channel_id, last_seq) VALUES (?,?,?) ON CONFLICT (user_id, channel_id) DO UPDATE SET last_seq = MAX(last_seq, excluded.last_seq)', user.id, ch.id, seq);
      return [200, { ok: true }];
    }
    if (method === 'POST' && m(`/channels/${ID}/attachments`)) {
      const ch = channelFor(r![1], user.id);
      if (waitingFor(ch.community_id, user.id)) throw new HttpError(403, 'You can send photos and files once they accept your message request');
      const encrypted = commKind(ch.community_id) !== 'community' || isE2eeCommunity(ch.community_id);
      lim(`up:${user.id}`, 20, 60_000);
      // Encrypted conversations: the client encrypts the image before upload, so the server stores an opaque blob and cannot inspect it.
      const most = isGuest(user.id) ? MAX_UPLOAD : BIG_UPLOAD, quota = isGuest(user.id) ? USER_QUOTA : BIG_QUOTA;
      const buf = await readBody(req, encrypted ? most + 1024 : most);
      if (buf.length > MAX_UPLOAD && opts.dataDir) { const d = statfsSync(opts.dataDir); if (d.bavail * d.bsize < DISK_SPARE) throw new HttpError(507, 'The server is low on space, so only files up to 25 MB are accepted for now'); }
      const audio = encrypted ? null : sniffAudio(buf);
      const mp4 = !encrypted && isMp4(buf);
      const mime = encrypted ? 'application/octet-stream' : sniffImage(buf) ?? (mp4 ? (String(req.headers['content-type']).startsWith('audio/') || isM4a(buf) ? 'audio/mp4' : 'video/mp4') :
        audio === 'audio/webm' && req.headers['content-type'] === 'video/webm' ? 'video/webm' : audio ?? sniffDoc(buf, url.searchParams.get('name') ?? ''));
      if (!mime) throw new HttpError(415, 'You can send photos, videos, audio, PDFs, text and Office documents');
      if (encrypted && buf.length < 29) throw new HttpError(400, 'invalid encrypted upload');
      const used = one<{ n: number }>('SELECT COALESCE(SUM(size), 0) AS n FROM attachments WHERE uploader_id = ?', user.id)!.n;
      if (used + buf.length > quota) throw new HttpError(413, 'Your space for files is full. Delete some of your files to make room', { full: true });
      if (!blobs) { const d = await statfs(uploadDir).catch(() => null); if (d && d.bavail * d.bsize < Math.min(KEEP_FREE, d.blocks * d.bsize * .05)) throw new HttpError(507, 'the server is running out of space for files'); }
      const id = randomUUID();
      const asked = (url.searchParams.get('name') ?? 'image').replace(/[^\p{L}\p{M}\p{N}_. ()-]+/gu, '_'), end = isMedia(mime) ? '' : asked.slice(asked.lastIndexOf('.'));
      const name = encrypted ? 'encrypted' : (end ? asked.slice(0, -end.length).slice(0, 80 - end.length) + end : asked.slice(0, 80)) || 'image';
      const commit = () => tx(() => {
        if (authUser(auth)?.id !== user.id) throw new HttpError(401,'Session expired');
        channelFor(ch.id,user.id);
        if (one('SELECT COALESCE(SUM(size),0) AS n FROM attachments WHERE uploader_id=?',user.id).n+buf.length > quota)
          throw new HttpError(413,'Your 500 MB for files are full. Delete some of your files to make room',{full:true});
        const side = (k: string) => { const n = Number(url.searchParams.get(k)); return !encrypted && Number.isInteger(n) && n > 0 && n <= 30_000 ? n : null; }, w = side('w'), h = side('h');
        run('INSERT INTO attachments (id,uploader_id,channel_id,name,mime,size,created_at,backend,w,h) VALUES (?,?,?,?,?,?,?,?,?,?)',
          id,user.id,ch.id,name,mime,buf.length,now(),blobs?'postgres':'disk',w && h ? w : null,w && h ? h : null);
        if (blobs) run('DELETE FROM attachment_cleanup WHERE id=?',id);
      });
      if (blobs) await blobs.put(id,buf,commit);
      else {
        await writeFile(join(uploadDir,id),buf);
        try { commit(); } catch (e) { rmFile(id); throw e; }
      }
      return [201, { id, name, mime, size: buf.length }];
    }
    if (method === 'GET' && m(`/files/${ID}`)) {
      const a = one<any>('SELECT * FROM attachments WHERE id = ?', r![1]);
      if (!a) throw new HttpError(404, 'not found');
      channelFor(a.channel_id, user.id); // membership checked on every download
      const body = a.backend === 'postgres' ? await blobs?.get(a.id) : await readFile(join(uploadDir, a.id)).catch(() => null);
      channelFor(a.channel_id,user.id);
      if (authUser(auth)?.id !== user.id || !one('SELECT 1 FROM attachments WHERE id=?',a.id) || !body) throw new HttpError(404, 'not found');
      const doc = !isMedia(a.mime); // documents are saved, never shown here
      return { raw: true, status: 200, headers: { 'content-type': doc ? 'application/octet-stream' : a.mime, 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, max-age=3600', 'content-disposition': doc ? 'attachment' : 'inline', 'x-content-type-options': 'nosniff' }, body };
    }
    if ((method === 'PATCH' || method === 'DELETE') && m(`/messages/${ID}`)) {
      const msg = one<any>('SELECT * FROM messages WHERE id = ?', r![1]);
      if (!msg) throw new HttpError(404, 'not found');
      const ch = channelFor(msg.channel_id, user.id);
      if (msg.deleted) throw new HttpError(404, 'not found');
      if (method === 'PATCH') {
        if (msg.poll) throw new HttpError(409,'poll options cannot be edited');
        if (msg.forward) throw new HttpError(409, 'forwarded messages cannot be edited');
        if (msg.ciphertext != null) throw new HttpError(400, 'edit encrypted messages by sending an encrypted edit');
        if (msg.author_id !== user.id) throw new HttpError(403, 'only the author can edit');
        const content = str((await jbody(req)).content, 1, 4000, 'content');
        if (one('SELECT 1 FROM members WHERE community_id = ? AND user_id = ? AND timeout_until > ?', ch.community_id, user.id, now())) throw new HttpError(403, 'you are timed out in this rune');
        automod(ch, user.id, content, false);
        run('UPDATE messages SET content = ?, edited_at = ?, rev = ? WHERE id = ?', content, now(), nextRev(), msg.id);
      } else {
        if (msg.author_id !== user.id) {
          if (commKind(ch.community_id) !== 'community') throw new HttpError(403, 'only the author can delete');
          requirePerm(ch.community_id, user.id, 'delete_messages');
          audit(ch.community_id, user.id, 'message.delete', msg.id);
        }
        for (const a of all<{ id: string }>('SELECT id FROM attachments WHERE message_id = ?', msg.id)) rmFile(a.id);
        run('DELETE FROM attachments WHERE message_id = ?', msg.id);
        run('DELETE FROM reactions WHERE message_id = ?', msg.id);
        run("UPDATE messages SET deleted = 1, content = '', ciphertext = CASE WHEN ciphertext IS NULL THEN NULL ELSE X'' END, rev = ? WHERE id = ?", nextRev(), msg.id);
      }
      const out = msgById(msg.id);
      broadcast(ch.community_id, { type: method === 'PATCH' ? 'message.update' : 'message.delete', message: out });
      return [200, out];
    }
    if (method === 'POST' && m(`/messages/${ID}/close-poll`)) {
      const msg = one<any>('SELECT * FROM messages WHERE id=? AND deleted=0 AND poll IS NOT NULL',r![1]);
      if (!msg) throw new HttpError(404,'poll unavailable');
      const ch = channelFor(msg.channel_id,user.id);
      if (msg.author_id !== user.id) requirePerm(ch.community_id,user.id,'delete_messages');
      const poll = JSON.parse(msg.poll);
      poll.endsAt = Math.min(now(),poll.endsAt);
      run('UPDATE messages SET poll=?, rev=? WHERE id=?',JSON.stringify(poll),nextRev(),msg.id);
      const out = msgById(msg.id);
      broadcast(ch.community_id,{type:'message.update',message:out});
      return [200,out];
    }
    if ((method === 'PUT' || method === 'DELETE') && m(`/messages/${ID}/reactions/([^/]+)`)) {
      const msg = one<any>('SELECT * FROM messages WHERE id = ?', r![1]);
      if (!msg || msg.deleted) throw new HttpError(404, 'not found');
      const ch = channelFor(msg.channel_id, user.id);
      if (msg.ciphertext != null) throw new HttpError(400, 'react to encrypted messages with an encrypted reaction');
      lim(`react:${user.id}`, 60, 60_000);
      let emoji: string; try { emoji = decodeURIComponent(r![2]); } catch { throw new HttpError(400, 'invalid emoji'); }
      const poll = msg.poll && JSON.parse(msg.poll);
      if (poll?.choices.includes(emoji)) {
        if (poll.endsAt <= now()) throw new HttpError(409,'voting has ended');
        if (!chanAccess(ch,user.id,'send') || one('SELECT 1 FROM members WHERE community_id=? AND user_id=? AND timeout_until>?',ch.community_id,user.id,now())) throw new HttpError(403,'cannot vote here');
      }
      const custom = /^:([A-Za-z0-9_]{2,32}):$/.exec(emoji), far = /^<:([A-Za-z0-9_]{2,32}):([0-9a-f-]{36})>$/.exec(emoji);
      if (far) { if (method === 'PUT' && !one('SELECT 1 FROM emojis e JOIN borrowed b ON b.item_id = e.id AND b.community_id = ? WHERE e.id = ? AND e.name = ?', ch.community_id, far[2], far[1])) throw new HttpError(400, 'unknown custom emoji'); }
      else if (custom) { if (!one('SELECT 1 FROM emojis WHERE community_id = ? AND name = ?', ch.community_id, custom[1])) throw new HttpError(400, 'unknown custom emoji'); }
      else if (!/^[^\s\p{C}]{1,16}$/u.test(emoji) || !/\p{Extended_Pictographic}|\p{Regional_Indicator}|^[0-9#*]\uFE0F?\u20E3$/u.test(emoji)) throw new HttpError(400, 'invalid emoji'); // keycaps (1️⃣) are valid; polls use them
      if (method === 'PUT') {
        if (one<{ n: number }>('SELECT COUNT(DISTINCT emoji) AS n FROM reactions WHERE message_id = ?', msg.id)!.n >= 20 && !one('SELECT 1 FROM reactions WHERE message_id = ? AND emoji = ?', msg.id, emoji)) throw new HttpError(400, 'too many reactions');
        if (poll?.choices.includes(emoji) && !poll.multiple) {
          for (const choice of poll.choices) run('DELETE FROM reactions WHERE message_id=? AND user_id=? AND emoji=?',msg.id,user.id,choice);
        }
        run('INSERT OR IGNORE INTO reactions (message_id, user_id, emoji, super) VALUES (?,?,?,?)', msg.id, user.id, emoji, url.searchParams.get('super') === '1' ? 1 : 0);
      } else run('DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?', msg.id, user.id, emoji);
      run('UPDATE messages SET rev = ? WHERE id = ?', nextRev(), msg.id);
      const out = msgById(msg.id);
      broadcast(ch.community_id, { type: 'message.update', message: out });
      return [200, out];
    }
    // ---- pins: community pins need an admin; in direct conversations any participant may pin ----
    if ((method === 'PUT' || method === 'DELETE') && m(`/messages/${ID}/pin`)) {
      const msg = one<any>('SELECT * FROM messages WHERE id = ?', r![1]);
      if (!msg || msg.deleted) throw new HttpError(404, 'not found');
      const ch = channelFor(msg.channel_id, user.id);

      if (commKind(ch.community_id) === 'community') requirePerm(ch.community_id, user.id, 'pin');
      lim(`pin:${user.id}`, 30, 60_000);
      if (method === 'PUT') {
        if (one<{ n: number }>('SELECT COUNT(*) AS n FROM pins WHERE channel_id = ?', ch.id)!.n >= 50 && !one('SELECT 1 FROM pins WHERE message_id = ?', msg.id)) throw new HttpError(400, 'a channel can have at most 50 pinned messages');
        run('INSERT OR IGNORE INTO pins (message_id, channel_id, pinned_by, created_at) VALUES (?,?,?,?)', msg.id, ch.id, user.id, now());
      } else run('DELETE FROM pins WHERE message_id = ?', msg.id);
      run('UPDATE messages SET rev = ? WHERE id = ?', nextRev(), msg.id);
      const out = msgById(msg.id);
      broadcast(ch.community_id, { type: 'message.update', message: out });
      return [200, out];
    }
    if (method === 'GET' && m(`/channels/${ID}/pins`)) {
      const ch = channelFor(r![1], user.id);
      return [200, { messages: all<any>('SELECT m.* FROM pins p JOIN messages m ON m.id = p.message_id WHERE p.channel_id = ? AND m.deleted = 0 ORDER BY p.created_at DESC', ch.id).map(msgOut) }];
    }
    // ---- custom emoji (community assets: stored by the server, type-checked by content, served sandboxed) ----
    if (method === 'GET' && m(`/communities/${ID}/emojis`)) {
      requireRole(r![1], user.id, 'member'); assertCommunity(r![1]);
      return [200, { emojis: all<any>('SELECT id, name, sticker FROM emojis WHERE community_id = ? ORDER BY name', r![1]).map((e) => ({ ...e, sticker: !!e.sticker })) }];
    }
    if (method === 'POST' && m(`/communities/${ID}/emojis`)) {
      requirePerm(r![1], user.id, 'manage_emoji'); assertCommunity(r![1]);
      lim(`emoji:${user.id}`, 20, 60_000);
      const name = url.searchParams.get('name') ?? '';
      if (!/^[A-Za-z0-9_]{2,32}$/.test(name)) throw new HttpError(400, 'emoji names are 2 to 32 letters, numbers or underscores');
      const sticker = url.searchParams.get('sticker') === '1';
      const buf = await readBody(req, sticker ? 512 * 1024 : 256 * 1024);
      const mime = sniffImage(buf);
      if (!mime || mime === 'image/jpeg') throw new HttpError(415, sticker ? 'stickers must be PNG, GIF or WebP, up to 512 KB' : 'emoji must be PNG, GIF or WebP, up to 256 KB');
      if (one<{ n: number }>('SELECT COUNT(*) AS n FROM emojis WHERE community_id = ? AND sticker = ?', r![1], sticker ? 1 : 0)!.n >= (sticker ? 60 : 200)) throw new HttpError(400, sticker ? 'a rune can have at most 60 stickers' : 'a rune can have at most 200 custom emoji');
      if (one('SELECT 1 FROM emojis WHERE community_id = ? AND name = ?', r![1], name)) throw new HttpError(409, 'an emoji with that name already exists');
      const id = randomUUID();
      run('INSERT INTO emojis (id, community_id, name, mime, data, created_by, created_at, sticker) VALUES (?,?,?,?,?,?,?,?)', id, r![1], name, mime, buf, user.id, now(), sticker ? 1 : 0);
      audit(r![1], user.id, 'emoji.add', id, name);
      broadcast(r![1], { type: 'emoji', communityId: r![1] });
      return [201, { id, name }];
    }
    if (method === 'DELETE' && m(`/emojis/${ID}`)) {
      const e = one<any>('SELECT id, community_id, name FROM emojis WHERE id = ?', r![1]);
      if (!e) throw new HttpError(404, 'not found');
      requirePerm(e.community_id, user.id, 'manage_emoji');
      run('DELETE FROM emojis WHERE id = ?', e.id); audit(e.community_id, user.id, 'emoji.remove', e.id, e.name);
      broadcast(e.community_id, { type: 'emoji', communityId: e.community_id });
      return [200, { ok: true }];
    }
    if (method === 'GET' && m(`/emojis/${ID}`)) {
      const e = one<any>('SELECT community_id, mime, data FROM emojis WHERE id = ?', r![1]);
      if (!e || !maySee(r![1], e.community_id, user.id)) throw new HttpError(404, 'not found'); // checked on every download
      return { raw: true, status: 200, headers: { 'content-type': e.mime, 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' }, body: Buffer.from(e.data) };
    }
    if (method === 'POST' && m(`/messages/${ID}/report`)) {
      const msg = one<any>('SELECT * FROM messages WHERE id = ?', r![1]);
      if (!msg || msg.deleted) throw new HttpError(404, 'not found');
      const ch = channelFor(msg.channel_id, user.id);
      lim(`report:${user.id}`, 20, 3600_000);
      if (msg.author_id === user.id) throw new HttpError(400, 'you cannot report your own message');
      const rb = await jbody(req);
      const child = rb.child === true, reason = child && !String(rb.reason ?? '').trim() ? 'Child safety' : str(rb.reason, 3, 500, 'reason');
      const id = randomUUID();
      // Encrypted messages cannot be read by the server: the snapshot is whatever the reporter's client chose to disclose.
      const snapshot = msg.ciphertext != null ? '[unverified, supplied by the reporter] ' + str(rb.snapshot, 1, 4000, 'snapshot') : msg.content;
      try { run('INSERT INTO reports (id, reporter_id, message_id, community_id, author_id, snapshot, reason, created_at, kind, author_name) VALUES (?,?,?,?,?,?,?,?,?,?)', id, user.id, msg.id, ch.community_id, msg.author_id, snapshot, reason, now(), child ? 'child' : 'other', nameOf(msg.author_id)); }
      catch { throw new HttpError(409, 'you already reported this message'); }
      if (child) childReport(user.id, msg.author_id);
      return [201, { id }];
    }
    if (method === 'POST' && m(`/users/${ID}/report`)) { // about a person, not one message
      const who = one<any>('SELECT id FROM users WHERE id = ? AND deleted_at IS NULL', r![1]); if (!who || who.id === user.id) throw new HttpError(404, 'not found');
      lim(`report:${user.id}`, 20, 3600_000); const b = await jbody(req), child = b.child === true, reason = child && !String(b.reason ?? '').trim() ? 'Child safety' : str(b.reason, 3, 500, 'reason'), id = randomUUID();
      if (one("SELECT 1 FROM reports WHERE reporter_id = ? AND author_id = ? AND kind = ? AND status = 'open' AND message_id LIKE 'user:%'", user.id, who.id, child ? 'child' : 'other')) throw new HttpError(409, 'you already reported this person');
      run('INSERT INTO reports (id, reporter_id, message_id, community_id, author_id, snapshot, reason, created_at, kind, author_name) VALUES (?,?,?,?,?,?,?,?,?,?)', id, user.id, 'user:' + id, '', who.id, '', reason, now(), child ? 'child' : 'other', nameOf(who.id));
      if (child) childReport(user.id, who.id);
      return [201, { id }];
    }
    if (method === 'POST' && m(`/reports/${ID}/resolve`)) {
      const rep = one<any>("SELECT * FROM reports WHERE id = ? AND status = 'open'", r![1]);
      if (!rep || ((rep.kind === 'child' || !rep.community_id) && !user.is_admin)) throw new HttpError(404, 'not found');
      const isComm = !!rep.community_id && commKind(rep.community_id) === 'community';
      if (!user.is_admin) { if (!isComm) throw new HttpError(404, 'not found'); requirePerm(rep.community_id, user.id, 'handle_reports'); if (!mayJudge(user.id, rep.community_id, rep.author_id, one<any>('SELECT channel_id FROM messages WHERE id = ?', rep.message_id)?.channel_id)) throw new HttpError(404, 'not found'); }
      const action = (await jbody(req)).action === 'delete' ? 'delete' : 'dismiss';
      if (action === 'delete') {
        const msg = one<any>('SELECT * FROM messages WHERE id = ?', rep.message_id);
        if (msg && !msg.deleted) {
          run('DELETE FROM attachments WHERE message_id = ?', msg.id);
          run("UPDATE messages SET deleted = 1, content = '', ciphertext = CASE WHEN ciphertext IS NULL THEN NULL ELSE X'' END, rev = ? WHERE id = ?", nextRev(), msg.id);
          broadcast(rep.community_id, { type: 'message.delete', message: msgById(msg.id) });
        }
      }
      run("UPDATE reports SET status = 'resolved', resolved_by = ?, resolution = ? WHERE id = ?", user.id, action, rep.id);
      if (rep.kind === 'child' && !one("SELECT 1 FROM reports WHERE author_id = ? AND kind = 'child' AND status = 'open'", rep.author_id)) run('UPDATE users SET held = 0 WHERE id = ?', rep.author_id);
      audit(rep.community_id || null, user.id, 'report.' + action, rep.message_id);
      return [200, { ok: true }];
    }

    // ---- platform admin (is_admin is set only through the server CLI) ----
    if (path.startsWith('/admin/')) {
      if (!user.is_admin) throw new HttpError(404, 'not found');
      if (method === 'GET' && path === '/admin/reports') return [200, { reports: all("SELECT r.id, r.community_id, r.message_id, r.author_id, r.snapshot, r.reason, r.created_at, r.kind, COALESCE(r.author_name, u.username) AS author, u.suspended, u.held FROM reports r LEFT JOIN users u ON u.id = r.author_id WHERE r.status = 'open' ORDER BY r.kind = 'child' DESC, r.created_at") }];
      if (method === 'GET' && path === '/admin/stats') return [200, {
        users: one<any>('SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL AND is_bot = 0')!.n,
        communities: one<any>("SELECT COUNT(*) AS n FROM communities WHERE kind = 'community'")!.n,
        messages: one<any>('SELECT COUNT(*) AS n FROM messages')!.n, online: online.size, sockets: sockets.size }];
      if (method === 'GET' && path === '/admin/capabilities') return [200, await capabilities()];
      if (path.startsWith('/admin/signin')) { const out = await signin.admin(req, method, path, user); if (out) return out; }
      if (path === '/admin/gif-key') { // write-only: the key can be replaced or removed here, never read back
        if (method === 'GET') return [200, { set: !!gifKey, fixed: !!opts.gifKey }];
        if (opts.gifKey) throw new HttpError(409, 'the key is set in the server settings, so change it there');
        lim(`gifkey:${user.id}`, 10, 600_000);
        if (method === 'DELETE') { rmSync(gifKeyFile, { force: true }); gifKey = undefined; audit(null, user.id, 'gif-key.remove'); return [200, { set: false }]; }
        if (method === 'PUT') {
          const key = String((await jbody(req)).key ?? '').trim(); if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) throw new HttpError(400, 'that does not look like a GIPHY key');
          const t = await giphy(key, ''); if (!t.data) throw new HttpError(422, [401, 403].includes(t.status) ? 'GIPHY did not accept that key' : 'could not reach GIPHY to check the key, try again');
          const tmp = gifKeyFile + '.new'; rmSync(tmp, { force: true }); writeFileSync(tmp, key, { mode: 0o600 }); renameSync(tmp, gifKeyFile);
          gifKey = key; audit(null, user.id, 'gif-key.set'); return [200, { set: true }];
        }
      }
      if (path === '/admin/phase') {
        if (method === 'GET') return [200, { phase: phase(), og: ogOpen() }];
        const next = String((await jbody(req)).phase); if (!(PHASES as readonly string[]).includes(next)) throw new HttpError(400, 'unknown phase');
        const first = !phase(); run("INSERT OR REPLACE INTO kv (k, v) VALUES ('phase', ?)", next);
        if (first) for (const x of all<any>('SELECT id FROM users WHERE deleted_at IS NULL AND is_bot = 0 AND ephemeral = 0 ORDER BY created_at, rowid LIMIT ?', OG_PEOPLE)) newcomerBadges(x.id); // everybody who came before badges did
        audit(null, user.id, 'phase', undefined, next); return [200, { phase: next, og: ogOpen() }];
      }
      if (method === 'GET' && path === '/admin/verification') return [200, { requests: all<any>("SELECT v.id, v.kind, v.about, v.links, v.created_at, u.username, u.display_name, u.created_at AS since, u.minor_until, u.badges, (SELECT COUNT(*) FROM reports r WHERE r.author_id = u.id) AS reports, (SELECT group_concat(provider || ': ' || name, ', ') FROM identities i WHERE i.user_id = u.id) AS linked FROM verify_requests v JOIN users u ON u.id = v.user_id WHERE v.status = 'open' AND u.deleted_at IS NULL ORDER BY v.created_at")
        .map((x) => ({ id: x.id, kind: x.kind, about: x.about, links: JSON.parse(x.links), at: x.created_at, username: x.username, displayName: x.display_name, since: x.since, teen: (x.minor_until ?? 0) > now(), reports: x.reports, linked: x.linked })) }];
      if (method === 'POST' && m(`/admin/verification/${ID}`)) {
        const v = one<any>("SELECT v.*, u.username, u.email FROM verify_requests v JOIN users u ON u.id = v.user_id WHERE v.id = ? AND v.status = 'open'", r![1]); if (!v) throw new HttpError(404, 'not found');
        const b = await jbody(req), ok = b.approve === true, note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 300) : null;
        run('UPDATE verify_requests SET status = ?, note = ?, decided_at = ?, decided_by = ? WHERE id = ?', ok ? 'approved' : 'declined', note, now(), user.id, v.id); if (ok) setBadge(v.user_id, 'verified');
        audit(null, user.id, ok ? 'verify.approve' : 'verify.decline', v.username); notifyUser(v.user_id, { type: 'verification', approved: ok });
        if (v.email) signin.notice(v.email, ok ? 'You are verified on Converune' : 'About your verification on Converune', [`Hi ${v.username},`, ok ? 'Your application was approved. The blue badge is next to your name now.' : 'Your application was not approved this time. You can apply again in two weeks.', ...(note ? ['What the team wrote: ' + note] : [])], '/app', 'Open Converune');
        return [200, { ok: true }];
      }
      if (method === 'GET' && path === '/admin/community-badges') return [200, {
        requests: all<any>("SELECT q.id, q.kind, q.about, q.links, q.created_at, c.name, c.description, c.e2ee, c.created_at AS since, u.username, u.badges, u.minor_until, (SELECT COUNT(*) FROM members m WHERE m.community_id = c.id) AS members, (SELECT COUNT(*) FROM reports p WHERE p.community_id = c.id) AS reports FROM community_requests q JOIN communities c ON c.id = q.community_id JOIN users u ON u.id = q.user_id WHERE q.status = 'open' ORDER BY q.created_at")
          .map((x) => ({ id: x.id, kind: x.kind, about: x.about, links: JSON.parse(x.links), at: x.created_at, name: x.name, description: x.description, encrypted: !!x.e2ee, since: x.since, owner: x.username, ownerVerified: badgeList(x.badges).includes('verified'), teen: (x.minor_until ?? 0) > now(), members: x.members, reports: x.reports })),
        badged: all('SELECT c.id, c.name, c.badge, u.username AS owner, (SELECT COUNT(*) FROM members m WHERE m.community_id = c.id) AS members FROM communities c JOIN members o ON o.community_id = c.id AND o.role = \'owner\' JOIN users u ON u.id = o.user_id WHERE c.badge IS NOT NULL ORDER BY c.name') }];
      const giveBadge = (cid: string, badge: string | null) => { run('UPDATE communities SET badge = ? WHERE id = ?', badge, cid); broadcast(cid, { type: 'layout', communityId: cid }); };
      if (method === 'POST' && m(`/admin/community-badges/requests/${ID}`)) {
        const q = one<any>("SELECT q.*, c.name, u.username, u.email FROM community_requests q JOIN communities c ON c.id = q.community_id JOIN users u ON u.id = q.user_id WHERE q.id = ? AND q.status = 'open'", r![1]); if (!q) throw new HttpError(404, 'not found');
        const b = await jbody(req), ok = b.approve === true, note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 300) : null, what = q.kind === 'partner' ? 'a partner' : 'verified';
        run('UPDATE community_requests SET status = ?, note = ?, decided_at = ?, decided_by = ? WHERE id = ?', ok ? 'approved' : 'declined', note, now(), user.id, q.id); if (ok) giveBadge(q.community_id, q.kind);
        audit(null, user.id, ok ? 'community.badge.approve' : 'community.badge.decline', q.community_id, q.kind); notifyUser(q.user_id, { type: 'community.badge', communityId: q.community_id, name: q.name, kind: q.kind, approved: ok });
        if (q.email) signin.notice(q.email, ok ? 'Your rune has a badge on Converune' : 'About your application on Converune', [`Hi ${q.username},`, ok ? `${q.name} is ${what} now. The badge is next to its name.` : `${q.name} did not become ${what} this time. You can apply again in two weeks.`, ...(note ? ['What the team wrote: ' + note] : [])], '/app', 'Open Converune');
        return [200, { ok: true }];
      }
      if (method === 'POST' && path === '/admin/community-badges') { // by any invite to it, so nobody has to browse other people's communities
        const b = await jbody(req), badge = b.badge === null ? null : String(b.badge); if (badge !== null && !(COMMUNITY_BADGES as readonly string[]).includes(badge)) throw new HttpError(400, 'Choose verified or partner');
        const cid = b.communityId ? String(b.communityId) : findInvite(String(b.invite ?? '').trim().replace(/[?#]?$/, '').split(/[/=]/).pop()!)?.community_id, c = cid ? one<any>("SELECT id, name FROM communities WHERE id = ? AND kind = 'community'", cid) : null; if (!c) throw new HttpError(404, 'No rune behind that invite');
        giveBadge(c.id, badge); if (badge) run("UPDATE community_requests SET status = 'approved', decided_at = ?, decided_by = ? WHERE community_id = ? AND status = 'open'", now(), user.id, c.id); audit(null, user.id, badge ? 'community.badge.give' : 'community.badge.take', c.id, badge ?? undefined); return [200, { name: c.name, badge }];
      }
      if (method === 'POST' && m('/admin/users/([A-Za-z0-9_]{3,32})/badges')) {
        const b = await jbody(req), t = one<any>('SELECT id, badges FROM users WHERE username = ? AND is_bot = 0 AND deleted_at IS NULL', r![1]); if (!t) throw new HttpError(404, 'not found');
        if (!(GRANTABLE as readonly string[]).includes(b.badge)) throw new HttpError(400, 'that badge cannot be given by hand');
        if (setBadge(t.id, b.badge, b.on !== false)) { numberOgs(); audit(null, user.id, b.on !== false ? 'badge.give' : 'badge.take', r![1], b.badge); if (b.on !== false) notifyUser(t.id, { type: 'badges' }); }
        return [200, { badges: badgeList(one<any>('SELECT badges FROM users WHERE id = ?', t.id).badges) }];
      }
      if (path === '/admin/turn') { // write-only as well
        if (method === 'GET') return [200, { set: !!turn, usedGb: Math.round(turnUsed() / 1e8) / 10, capGb: TURN_CAP / 1e9 }];
        lim(`turnkey:${user.id}`, 10, 600_000);
        if (method === 'DELETE') { rmSync(turnFile, { force: true }); turn = undefined; audit(null, user.id, 'turn-key.remove'); return [200, { set: false }]; }
        if (method === 'PUT') {
          const b = await jbody(req), k = { id: String(b.id ?? '').trim(), token: String(b.token ?? '').trim() };
          if (!/^[\w-]{16,64}$/.test(k.id) || !/^[\x21-\x7e]{20,300}$/.test(k.token)) throw new HttpError(400, 'that does not look like a TURN key ID and its API token');
          const t = await turnServers(k).catch(() => null); if (!t?.servers) throw new HttpError(422, t && [401, 403, 404].includes(t.status) ? 'Cloudflare did not accept that key ID and token' : 'could not reach Cloudflare to check the key, try again');
          const tmp = turnFile + '.new'; rmSync(tmp, { force: true }); writeFileSync(tmp, JSON.stringify(k), { mode: 0o600 }); renameSync(tmp, turnFile);
          turn = k; audit(null, user.id, 'turn-key.set'); return [200, { set: true }];
        }
      }
      if (path === '/admin/backup-password') { // write-only, like the GIF key. A separate job picks the file up; see offsite.ts
        const file = passwordFile(dataDir);
        if (method === 'GET') return [200, { set: existsSync(file), status: readStatus(dataDir) }];
        if (method === 'PUT') {
          lim(`bkpass:${user.id}`, 10, 600_000);
          const pw = (await jbody(req)).password; if (typeof pw !== 'string' || pw.length < 16 || pw.length > 200 || pw !== pw.trim() || /[\r\n]/.test(pw)) throw new HttpError(400, 'use 16 to 200 characters, without spaces at either end');
          const tmp = file + '.new'; rmSync(tmp, { force: true }); writeFileSync(tmp, pw, { mode: 0o600 }); renameSync(tmp, file);
          audit(null, user.id, 'backup-password.set'); return [200, { set: true }];
        }
      }
      if (method === 'GET' && path === '/admin/users') {
        const q = (url.searchParams.get('q') ?? '').slice(0, 32);
        return [200, { users: all("SELECT username, is_admin, suspended, badges, created_at FROM users WHERE is_bot = 0 AND deleted_at IS NULL AND username LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT 50", `%${esc(q)}%`).map((u: any) => ({ username: u.username, isAdmin: !!u.is_admin, suspended: !!u.suspended, badges: badgeList(u.badges), createdAt: u.created_at })) }];
      }
      if (method === 'POST' && m('/admin/users/([A-Za-z0-9_]{3,32})/ask-age')) { // someone chose the wrong month
        if (!run('UPDATE users SET minor_until = NULL WHERE username = ? AND is_bot = 0 AND deleted_at IS NULL', r![1]).changes) throw new HttpError(404, 'not found');
        audit(null, user.id, 'user.ask-age', r![1]); return [200, { ok: true }];
      }
      if (method === 'POST' && m('/admin/users/([A-Za-z0-9_]{3,32})/suspend')) {
        const tu = one<any>('SELECT id, is_admin FROM users WHERE username = ?', r![1]);
        if (!tu || tu.is_admin) throw new HttpError(404, 'not found');
        const sus = (await jbody(req)).suspended !== false;
        run('UPDATE users SET suspended = ? WHERE id = ?', sus ? 1 : 0, tu.id);
        if (sus) { run('DELETE FROM sessions WHERE user_id = ?', tu.id); dropUserSockets(tu.id); }
        audit(null, user.id, sus ? 'user.suspend' : 'user.unsuspend', tu.id);
        return [200, { ok: true }];
      }
    }
    throw new HttpError(404, 'not found');
  }

  const nameOf = (uid: string) => one<any>('SELECT username FROM users WHERE id = ?', uid)?.username ?? null;
  /** Blocks straight away, tells the people who run this server, and stops someone reported by several people from finding new ones. */
  function childReport(from: string, about: string) {
    run('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?,?,?)', from, about, now());
    const n = one<any>("SELECT COUNT(DISTINCT r.reporter_id) AS n FROM reports r JOIN users u ON u.id = r.reporter_id WHERE r.author_id = ? AND r.kind = 'child' AND r.status = 'open' AND u.created_at < ? AND u.pw_unset = 0", about, now() - 86400_000).n;
    if (n >= 2) run('UPDATE users SET held = 1 WHERE id = ? AND is_admin = 0', about);
    for (const a of all<any>("SELECT username, email FROM users WHERE is_admin = 1 AND email IS NOT NULL AND deleted_at IS NULL")) try { lim(`childmail:${a.email}`, 20, 3600_000); signin.notice(a.email, 'Child safety report on Converune', [`Hi ${a.username},`, 'Someone has sent a child safety report. Please look at it as soon as you can.', 'If a child may be in danger right now, call the police (999 in the UK) first. Do not save, forward or share any pictures.'], '/admin'); } catch { /* enough emails for one hour; the report is on the admin page */ }
  }

  // ---------- static ----------
  const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.webmanifest': 'application/manifest+json' };
  const SEC: Record<string, string> = {
    'content-security-policy': "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" + (movedFrom ? `; frame-src ${new URL(movedFrom).origin}` : ''),
    'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'microphone=(self), camera=(self), display-capture=(self), geolocation=()',
  };
  const versions = new Map<string, { mtime: number; v: string; uses: string[] }>(), OURS = /(?:\bfrom\s*|\bimport\s*\(\s*)(['"])(\.\/[\w./-]+\.js)\1/g;
  /** Changes whenever the file or anything it loads changes, so a new address always means the whole set is new and an old one can be kept for good. */
  // Which version of the app this server hands out, so that a page left open knows when it is an old one.
  let build = opts.build ?? null; if (!build) Promise.all(['assets/app.js', 'assets/app.css', 'app.html'].map((f) => assetVersion(f))).then((v) => { build = sha(v.join()).slice(0, 10); }, () => {});
  async function assetVersion(rel: string, above: string[] = []): Promise<string | null> {
    const file = resolve(publicDir, normalize(rel).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(resolve(publicDir) + sep)) return null;
    const st = await stat(file).catch(() => null); if (!st) return null;
    let hit = versions.get(file);
    if (!hit || hit.mtime !== st.mtimeMs) { const text = (await readFile(file)).toString('latin1'), dir = rel.slice(0, rel.lastIndexOf('/') + 1); hit = { mtime: st.mtimeMs, v: sha(text).slice(0, 10), uses: rel.endsWith('.js') && text.length < 2_000_000 ? [...new Set([...text.matchAll(OURS)].map((x) => dir + x[2]!.slice(2)))].sort() : [] }; versions.set(file, hit); }
    if (!hit.uses.length) return hit.v;
    const parts = [hit.v]; for (const u of hit.uses) parts.push(above.includes(u) ? '-' : (await assetVersion(u, [...above, rel])) ?? '-'); return sha(parts.join()).slice(0, 10);
  }
  const siteUrl = (req: IncomingMessage) => publicUrl ?? `https://${String(req.headers.host ?? '').replace(/[^\w.:[\]-]/g, '')}${base}`;
  // Our own pages, scripts and styles only, never anything somebody wrote. A file that never changes again is worth packing as small as it gets, once.
  const packs = new Map<string, Promise<Buffer>>();
  function pack(key: string, data: Buffer, way: 'br' | 'gzip', best: boolean) {
    let p = packs.get(key + best); if (p) return p;
    p = new Promise<Buffer>((ok, no) => { const done = (e: Error | null, b: Buffer) => (e ? no(e) : ok(b)); if (way === 'br') brotliCompress(data, { params: { [zlib.BROTLI_PARAM_QUALITY]: best ? 11 : 5 } }, done); else gzip(data, done); });
    packs.set(key + best, p); p.catch(() => packs.delete(key + best)); if (packs.size > 300) packs.delete(packs.keys().next().value!); return p;
  }
  async function serveStatic(req: IncomingMessage, res: ServerResponse, p: string) {
    let rel: string;
    const lost = p === ' lost'; // not an address anyone can ask for
    if (lost) rel = 'lost.html';
    else if (p === '' || p === '/') rel = 'index.html';
    else if (p === '/app' || p === '/app/') rel = 'app.html';
    else if (p === '/admin' || p === '/admin/') rel = 'admin.html';
    else if (p === '/authorize') rel = 'authorize.html';
    else if (/^\/legal\/[a-z-]+$/.test(p)) rel = `legal/${p.slice(7)}.html`;
    else if (/^\/[a-z-]+$/.test(p) && !p.startsWith('/_') && existsSync(join(publicDir, 'site', `${p.slice(1)}.html`))) rel = `site/${p.slice(1)}.html`;
    else if (p === '/sw.js') rel = 'sw.js';
    else if (p === '/favicon.ico') rel = 'assets/brand/icon-48.png';
    else if (p === '/robots.txt' || p === '/sitemap.xml' || p === '/manifest.webmanifest') rel = `site/${p.slice(1)}`;
    else if (p.startsWith('/assets/')) rel = normalize(p.slice(1)).replace(/^(\.\.[/\\])+/, '');
    else if (/^\/i\/[\w-]{1,64}$/.test(p)) { lim(`invite:${clientIp(req, trustProxy)}`, 60, 60_000); // an invite link: a preview for chat apps, and people go straight on to the app
      const code = p.slice(3), card = inviteCard(code);
      const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), to = `${base}/app#/invite/${code}`, origin = publicUrl ?? 'https://' + esc(String(req.headers.host ?? '').replace(/[^\w.:[\]-]/g, ''));
      const title = esc(card ? `Join ${card.name} on Converune` : 'Converune invite'), about = esc(card ? `${card.members} ${card.members === 1 ? 'member' : 'members'}. Pick a name and you are in: no email, phone number or password needed to start.` : 'This invite has expired or does not exist.');
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...SEC });
      return void res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta property="og:site_name" content="Converune"><meta property="og:title" content="${title}"><meta property="og:description" content="${about}"><meta property="og:type" content="website"><meta property="og:image" content="${origin}${base}/assets/brand/share.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#5CF2B8"><meta http-equiv="refresh" content="0;url=${to}"></head><body><p><a href="${to}">${title}</a></p></body></html>`);
    }
    else if (p === '/readyz') { const bad = await notReady(); res.writeHead(bad.length ? 503 : 200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return void res.end(JSON.stringify({ ready: !bad.length, failing: bad })); }
    else if (p === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return void res.end('ok'); }
    else throw new HttpError(404, 'not found');
    const file = resolve(publicDir, rel);
    if (!file.startsWith(resolve(publicDir) + sep)) throw new HttpError(404, 'not found');
    let data: Buffer | null = await readFile(file).catch(() => null);
    if (!data) throw new HttpError(404, 'not found');
    if (rel.endsWith('.html') || rel.endsWith('.xml') || rel.endsWith('.txt') || rel.endsWith('.webmanifest')) {
      let html = data.toString('utf8');
      for (const [tag, f] of [['%NAV%', '_nav.html'], ['%FOOT%', '_foot.html']] as const) if (html.includes(tag)) html = html.replaceAll(tag, await readFile(join(publicDir, 'site', f), 'utf8').catch(() => ''));
      html = html.replaceAll('%URL%', siteUrl(req)).replaceAll('%BASE%', base);
      if (movedFrom) html = html.replace('<meta name="base" content="">', `<meta name="base" content=""><meta name="moved-from" content="${movedFrom}">`);
      // Cache-busting: stamp each local stylesheet and script with a hash of its contents. Proxies such as Cloudflare
      // may hold CSS and JS in browsers for hours regardless of our no-cache header; a new hash forces a fresh fetch.
      const refs = [...html.matchAll(/(?:href|src|srcset)="([^"?#]+\.(?:css|js|png|webp|svg))"/g)].map((m) => m[1]).filter((u) => u.startsWith(base + '/assets/'));
      for (const u of new Set(refs)) { const v = await assetVersion(u.slice(base.length + 1)); if (v) html = html.replaceAll(`"${u}"`, `"${u}?v=${v}"`); }
      data = Buffer.from(html);
    }
    if (rel.startsWith('assets/') && rel.endsWith('.js') && data.length < 2_000_000) {
      // Module imports between our own scripts get the same content-hash stamp as page references, so a cached copy of
      // an imported module can never outlive the script that imports it.
      let js = data.toString('utf8'); const dir = rel.slice(0, rel.lastIndexOf('/') + 1); let changed = false;
      for (const m of new Set([...js.matchAll(OURS)].map((x) => x[2]))) {
        const v = await assetVersion(dir + m.slice(2)); if (!v) continue;
        js = js.replaceAll(`'${m}'`, `'${m}?v=${v}'`).replaceAll(`"${m}"`, `"${m}?v=${v}"`); changed = true;
      }
      if (changed) data = Buffer.from(js);
    }
    const etag = '"' + sha(data.toString('latin1')).slice(0, 16) + '"';
    // Asked for by its exact current version, a file never changes, so browsers may keep it. Fonts have no version but practically never change.
    const asked = new URL(req.url ?? '/', 'http://x').searchParams.get('v'), keep = rel.startsWith('assets/') && !!asked && asked === await assetVersion(rel);
    const headers = { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': keep ? 'public, max-age=31536000, immutable' : rel.endsWith('.woff2') ? 'public, max-age=604800' : 'no-cache', etag, ...SEC };
    if (!lost && String(req.headers['if-none-match'] ?? '').replace(/^W\//, '') === etag) { res.writeHead(304, headers); return void res.end(); }
    const way = data.length > 1000 && /^(text\/|application\/(json|manifest|xml|javascript)|image\/svg)/.test(headers['content-type']) ? /\bbr\b/.test(String(req.headers['accept-encoding'])) ? 'br' : /\bgzip\b/.test(String(req.headers['accept-encoding'])) ? 'gzip' : null : null;
    const packed = way ? await pack(etag + way, data, way, keep) : null, more = { ...headers, ...(way ? { 'content-encoding': way } : {}), vary: 'accept-encoding' };
    res.writeHead(lost ? 404 : 200, lost ? { ...more, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } : more); res.end(packed ?? data);
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const ip = clientIp(req, trustProxy);
    try {
      let p = url.pathname;
      const was = movedFrom ? [oldBase, legacy].find((x) => x && (p === x || p.startsWith(x + '/'))) : undefined;
      if (was !== undefined) {
        const rest = p.slice(was.length) || '/';
        if (rest === '/carry') { // the hidden frame that hands this browser's sign-in to the new address, and to nothing else
          res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store', ...SEC, 'content-security-policy': `default-src 'none'; script-src 'self'; frame-ancestors ${new URL(publicUrl!).origin}; base-uri 'none'; form-action 'none'` });
          return void res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="moved-to" content="${new URL(publicUrl!).origin}"><title>Converune has moved</title></head><body><script type="module" src="${oldBase}/assets/carry-old.js?v=${await assetVersion('assets/carry-old.js')}"></script></body></html>`);
        }
        const served = rest === '/api' || rest.startsWith('/api/') || rest.startsWith('/assets/') || rest === '/healthz' || rest === '/readyz' || rest === '/sw.js';
        // 302, so that no browser remembers it for ever. What follows the # (an invite, a message) is kept by the browser.
        if (!served) { res.writeHead(302, { location: publicUrl + (rest === '/' ? '/' : rest) + url.search, 'cache-control': 'no-store' }); return void res.end(); }
        // A tab still open at the old address must stop: two copies of one device would break its encryption. Bots and webhooks carry on.
        if (rest.startsWith('/api/') && req.headers['sec-fetch-site'] === 'same-origin') throw new HttpError(410, 'Converune has a new address. Reload this page to go there.');
        p = rest;
      } else if (legacy && (p === legacy || p.startsWith(legacy + '/'))) {
        const rest = p.slice(legacy.length), target = base + rest + url.search;
        // people opening the old address in a browser get an explanation; APIs, assets and non-GET requests are redirected
        if (req.method === 'GET' && !rest.startsWith('/api/') && !rest.startsWith('/assets/') && rest !== '/ws' && (req.headers.accept ?? '').includes('text/html')) {
          const page = (await readFile(join(publicDir, 'site', 'moved.html'), 'utf8').catch(() => '')).replaceAll('%TARGET%', target.replace(/[&<>"']/g, '')).replaceAll('%URL%', siteUrl(req)).replaceAll('%BASE%', base);
          if (page) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...SEC }); return void res.end(page); }
        }
        res.writeHead(req.method === 'GET' || req.method === 'HEAD' ? 301 : 308, { location: base + p.slice(legacy.length) + url.search, 'cache-control': 'no-store' });
        return void res.end();
      }
      if (base) { if (p !== base && !p.startsWith(base + '/')) throw new HttpError(404, 'not found'); p = p.slice(base.length); }
      if (p === '/api' || p.startsWith('/api/')) {
        url.pathname = p.slice(4);
        const out = await api(req, url, ip);
        if ('raw' in out) { res.writeHead(out.status, out.headers); return void res.end(out.body); }
        return json(res, out[0], out[1]);
      }
      await serveStatic(req, res, p);
    } catch (e) {
      // Somebody looking for a page gets a page; apps and scripts get the short answer.
      if (e instanceof HttpError && e.status === 404 && ['GET', 'HEAD'].includes(req.method ?? '') && (req.headers.accept ?? '').includes('text/html') && !/(^|\/)api\//.test(url.pathname)) return void await serveStatic(req, res, ' lost').catch(() => json(res, 404, { error: 'not found' }));
      if (e instanceof HttpError) return json(res, e.status, { error: e.message, ...e.extra });
      if ((e as NodeJS.ErrnoException)?.code === 'ECONNRESET' && req.destroyed) return; // they hung up; there is nobody to answer
      console.error(e);
      json(res, 500, { error: 'internal error' });
    }
  });

  const pictureCap = (opts.pictureCapGb ?? 100) * 1e9, pictureMonth = () => 'pictures:' + new Date(now()).toISOString().slice(0, 7), pictureUsed = () => Number(one<any>('SELECT v FROM kv WHERE k = ?', pictureMonth())?.v ?? 0);
  const pictureLine = pictureRelay({
    capBytes: pictureCap, used: pictureUsed, now,
    add: (bytes) => { const total = String(pictureUsed() + bytes); run('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = ?', pictureMonth(), total, total); },
    inCall: (channel, user, session, sending) => { const e = voice.get(channel)?.get(user); return !!e && e.tokenHash === session && (!sending || !stage.has(channel) || stage.get(channel)!.speakers.has(user)); },
    // Video is far more than a voice, so an under-18, or somebody who has not said, trades it with friends only.
    may: (from, to) => {
      const young = (id: string) => { const u = one<{ minor_until: number | null }>('SELECT minor_until FROM users WHERE id = ?', id); return !u || (u.minor_until ?? 0) > now() || (safety && u.minor_until === null); };
      return (!young(from) && !young(to)) || !!one("SELECT 1 FROM friendships WHERE user_a = ? AND user_b = ? AND status = 'accepted'", ...pair(from, to));
    },
  });
  const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });
  const wsPaths = [base + '/ws', ...(movedFrom ? [oldBase + '/ws'] : [])], wsPath = (req: IncomingMessage) => (req.url ?? '').split('?')[0];
  wss.shouldHandle = (req) => wsPaths.includes(wsPath(req));
  wss.on('connection', (ws, req) => {
    if (movedFrom && wsPath(req) === oldBase + '/ws' && req.headers.origin === new URL(movedFrom).origin) return void ws.close(4410, 'moved');
    const ip = clientIp(req, trustProxy);
    const c: Entry = { ws, userId: null, tokenHash: null, ip, alive: true, voiceChannel: null, voiceCommunity: null, msgCount: 0, media: { camera: false, screen: false, muted: false, deaf: false } };
    let perIp = 0; for (const s of sockets) if (s.ip === ip) perIp++;
    if (limited && perIp >= 200) return void ws.close(4429, 'too many connections');
    sockets.add(c);
    const timer = setTimeout(() => { if (!c.userId) ws.close(4408, 'too slow'); }, 20_000); // not 4401: that means signed out, and a bad connection is no reason for that
    const rate = setInterval(() => { c.msgCount = 0; c.frames = 0; }, 10_000);
    ws.on('pong', () => { c.alive = true; });
    ws.on('message', (raw: Buffer, binary) => {
      if (c.pictured) return; // everything on that socket is for pictures.ts
      if (binary) { // a piece of encrypted speech for one person in the same call, when the two cannot reach each other directly. Passed on, never kept
        if (!c.userId || !c.voiceChannel || media || raw.length < 40 || raw.length > 1500 || (c.frames = (c.frames ?? 0) + 1) > 3000) return;
        const st = stage.get(c.voiceChannel); if (st && !st.speakers.has(c.userId)) return;
        const h = raw.toString('hex', 0, 16), to = voice.get(c.voiceChannel)?.get(`${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`);
        if (!to || to === c || to.ws.readyState !== 1 || to.ws.bufferedAmount > 48_000) return; // late speech is worse than missing speech
        raw.write(c.userId.replaceAll('-', ''), 0, 16, 'hex'); to.ws.send(raw, { binary: true }); return;
      }
      try {
        if (++c.msgCount > 200) return void ws.close(4429, 'rate limited');
        const m = JSON.parse(raw.toString());
        if (m.type === 'pictures' && !c.userId) { // a second socket from somebody already in the call, for camera and screen only
          const u = authUser(typeof m.token === 'string' ? m.token : undefined);
          if (!u) return void ws.close(4401, 'unauthorized');
          const channel = String(m.channelId), seat = voice.get(channel)?.get(u.id), session = sha(m.token);
          if (media || !pictureCap || seat?.tokenHash !== session) return void ws.close(4403, 'not in that call');
          clearTimeout(timer); clearInterval(rate); sockets.delete(c); c.pictured = true;
          return void pictureLine.join(ws, u.id, channel, session);
        }
        if (m.type === 'auth' && !c.userId) {
          const u = authUser(typeof m.token === 'string' ? m.token : undefined);
          if (!u) return void ws.close(4401, 'unauthorized');
          c.userId = u.id; c.tokenHash = sha(m.token);
          const n = (online.get(u.id) ?? 0) + 1; online.set(u.id, n);
          if (!u.is_bot) keepSession(u.token_hash, u.id);
          send(ws, { type: 'ready', user: { id: u.id, username: u.username }, build });
          if (n === 1) presence(u.id, true);
          return;
        }
        if (!c.userId) return;
        if (m.type === 'ping') return void send(ws, { type: 'pong' });
        if (m.type === 'away') return void (c.hidden = m.on === true);
        const sfu = media?.current;
        if (m.type === 'voice.join' && media && !sfu) throw new HttpError(503,'Media server restarting. Try again shortly.');
        if (m.type === 'sfu.request' && sfu && c.voiceChannel) {
          channelFor(c.voiceChannel,c.userId);
          sfu.request(c,m);
          return;
        }
        if (m.type === 'voice.join') {
          const ch = channelFor(String(m.channelId), c.userId);
          if (!isVoice(ch.kind)) throw new HttpError(400, 'not a voice channel');
          const mem = one<{ timeout_until: number | null }>('SELECT timeout_until FROM members WHERE community_id = ? AND user_id = ?', ch.community_id, c.userId);
          if (mem?.timeout_until && mem.timeout_until > now()) throw new HttpError(403, 'you are timed out');
          const room = voice.get(ch.id) ?? new Map<string, Entry>();
          if (!room.has(c.userId) && room.size >= (ch.kind === 'stage' ? stageCap : VOICE_CAP)) throw new HttpError(409, 'voice channel is full');
          // Coming back after a dropped connection: the same device takes its place again and nobody else notices.
          const held = m.resume === true && !sfu ? [...sockets].find((o) => o !== c && o.userId === c.userId && o.tokenHash === c.tokenHash && o.voiceChannel === ch.id) : undefined;
          if (held) { c.media = held.media; held.voiceChannel = held.voiceCommunity = null; if (held.away) { clearTimeout(held.away); held.away = undefined; sockets.delete(held); } else held.ws.terminate(); }
          for (const o of sockets) if (o.userId === c.userId && o.voiceChannel) voiceLeave(o, o !== c);
          const peers = [...room.keys()].filter((id) => id !== c.userId);
          room.set(c.userId, c); voice.set(ch.id, room);
          c.voiceChannel = ch.id; c.voiceCommunity = ch.community_id;
          if (sfu) sfu.join(c,ch.id,c.userId,event => send(ws,event),() =>
            !!c.userId && c.voiceChannel === ch.id && chanAccess(ch,c.userId,'view') &&
            !one('SELECT 1 FROM members WHERE community_id=? AND user_id=? AND timeout_until>?',ch.community_id,c.userId,now()) &&
            (ch.kind !== 'stage' || !!stage.get(ch.id)?.speakers.has(c.userId)));
          send(ws, { type: 'voice.peers', channelId: ch.id, peers, sfu:!!sfu });
          if (ch.kind === 'stage') {
            const st = stage.get(ch.id) ?? { speakers: new Set<string>(), hands: new Set<string>() }; stage.set(ch.id, st);
            if (role(ch.community_id, c.userId) !== 'member' || can(ch.community_id, c.userId, 'manage_channels')) st.speakers.add(c.userId);
            for (const e of room.values()) send(e.ws, { type: 'stage.state', channelId: ch.id, speakers: [...st.speakers], hands: [...st.hands] });
          }
          broadcast(ch.community_id, { type: 'voice.state', channelId: ch.id, users: voiceUsers(ch.id), media: voiceMedia(ch.id) });
          const hello = m.resume !== true && ch.kind !== 'stage' ? one<{ id: string; community_id: string }>('SELECT s.id, s.community_id FROM users u JOIN sounds s ON s.id = u.join_sound WHERE u.id = ?', c.userId) : undefined;
          if (hello && role(hello.community_id, c.userId)) { borrow(hello.id, ch.community_id, c.userId); for (const e of room.values()) send(e.ws, { type: 'voice.sound', channelId: ch.id, soundId: hello.id, userId: c.userId }); }
        } else if (m.type === 'voice.leave') voiceLeave(c);
        else if (m.type === 'stage.hand' || m.type === 'stage.speaker') {
          const chId = c.voiceChannel, st = chId ? stage.get(chId) : undefined, room = chId ? voice.get(chId) : undefined;
          if (!chId || !c.voiceCommunity || !st || !room) throw new HttpError(400, 'join a stage channel first');
          if (m.type === 'stage.hand') { if (m.up === true) st.hands.add(c.userId); else st.hands.delete(c.userId); }
          else {
            if (role(c.voiceCommunity, c.userId) === 'member' && !can(c.voiceCommunity, c.userId, 'manage_channels')) throw new HttpError(403, 'only moderators manage the stage');
            const target = String(m.userId); if (!room.has(target)) throw new HttpError(404, 'that person is not on the stage channel');
            if (m.on === true) { st.speakers.add(target); st.hands.delete(target); } else { st.speakers.delete(target); sfu?.silence(room.get(target)!); }
          }
          for (const e of room.values()) send(e.ws, { type: 'stage.state', channelId: chId, speakers: [...st.speakers], hands: [...st.hands] });
        }
        else if (m.type === 'voice.sound') {
          if (!c.voiceChannel || !c.voiceCommunity) throw new HttpError(400, 'join a voice channel first');
          if (sfu && stage.has(c.voiceChannel) && !stage.get(c.voiceChannel)!.speakers.has(c.userId)) throw new HttpError(403,'only speakers can use the soundboard');
          lim(`sb:${c.userId}`, 1, 2000);
          const snd = one<any>('SELECT id, community_id FROM sounds WHERE id = ?', String(m.soundId));
          if (!snd || (snd.community_id !== c.voiceCommunity && !role(snd.community_id, c.userId))) throw new HttpError(404, 'no such sound');
          borrow(snd.id, c.voiceCommunity, c.userId);
          for (const e of voice.get(c.voiceChannel)?.values() ?? []) send(e.ws, { type: 'voice.sound', channelId: c.voiceChannel, soundId: snd.id, userId: c.userId });
        }
        else if (m.type === 'typing') {
          const ch = channelFor(String(m.channelId), c.userId);
          broadcast(ch.community_id, { type: 'typing', channelId: ch.id, userId: c.userId });
        }
        else if (m.type === 'voice.media') {
          if (!c.voiceChannel || !c.voiceCommunity) throw new HttpError(400, 'join a voice channel first');
          c.media = { camera: m.camera === true, screen: m.screen === true, muted: m.muted === true, deaf: m.deaf === true };
          broadcast(c.voiceCommunity, { type: 'voice.state', channelId: c.voiceChannel, users: voiceUsers(c.voiceChannel), media: voiceMedia(c.voiceChannel) });
        }
        else if (m.type === 'voice.signal' && !sfu) {
          const target = c.voiceChannel ? voice.get(c.voiceChannel)?.get(String(m.to)) : undefined;
          if (target && m.data && typeof m.data === 'object') send(target.ws, { type: 'voice.signal', from: c.userId, data: m.data });
        }
      } catch (e) {
        if (e instanceof HttpError) send(ws, { type: 'error', error: e.message });
        else ws.close(4400, 'bad frame');
      }
    });
    ws.on('close', (code) => {
      clearTimeout(timer); clearInterval(rate);
      // A phone that changes network is back in seconds, so its place in the call is kept. Leaving on purpose says so first.
      if (c.voiceChannel && !media && !closing && ![1000, 1001, 4400, 4401, 4429].includes(code)) c.away = setTimeout(() => hangUp(c), opts.voiceGrace ?? 20_000).unref();
      else { voiceLeave(c); sockets.delete(c); }
      if (c.userId) { const n = (online.get(c.userId) ?? 1) - 1; if (n <= 0) { online.delete(c.userId); presence(c.userId, false); } else online.set(c.userId, n); }
    });
  });
  const hb = setInterval(() => {
    for (const c of sockets) {
      if (c.away) continue;
      if (c.tokenHash && !one('SELECT 1 FROM sessions WHERE token_hash = ? AND (expires_at IS NULL OR expires_at > ?)', c.tokenHash, now())) c.ws.close(4401, 'session expired');
      else if (!c.alive) c.ws.terminate(); else { c.alive = false; c.ws.ping(); }
    }
  }, 30_000);

  // ---------- backups ----------
  /** Can this server do its work right now? Names of what is failing, without details: anybody may ask. */
  async function notReady(): Promise<string[]> {
    const bad: string[] = []; if (closing) bad.push('stopping');
    try { one('SELECT 1 FROM users LIMIT 1'); db.exec('BEGIN IMMEDIATE'); db.exec('ROLLBACK'); /* may write, and wrote nothing */ } catch { bad.push('database'); }
    if (!blobs) try { await access(uploadDir, constants.W_OK); } catch { bad.push('uploads'); }
    return bad;
  }
  /** What is switched on, for the people who run this. States and counts only: no key, address or password is in here. */
  async function capabilities() {
    const days = (t: number) => Math.round((now() - t) / 86400_000 * 10) / 10, newest = opts.backupDir && existsSync(opts.backupDir) ? readdirSync(opts.backupDir).filter((f) => /^converune-.*\.db$/.test(f)).sort().at(-1) : undefined, age = newest ? days(statSync(join(opts.backupDir!, newest)).mtimeMs) : null, off = readStatus(dataDir), ways = signin.config();
    const d = await statfs(uploadDir).catch(() => null), files = one<any>('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS b FROM attachments')!, on = (name: string, state: 'on' | 'off' | 'warn', about: string) => ({ name, state, about });
    return { ready: await notReady(), node: process.version, storage: { files: files.n, bytes: files.b, free: d ? d.bavail * d.bsize : null }, items: [
      on('Address', publicUrl ? 'on' : 'warn', publicUrl ? 'Links and emails use the address in PUBLIC_URL.' : 'PUBLIC_URL is not set, so links in emails and invites follow whatever address a visitor used.'),
      on('New accounts', registration === 'open' ? 'on' : 'off', registration === 'open' ? 'Anybody can make an account.' : 'Closed.'),
      on('Real visitor addresses', trustProxy ? 'on' : 'warn', trustProxy ? 'Taken from the proxy in front. Only that proxy may be able to reach this server.' : 'TRUST_PROXY is off. Behind a proxy, all visitors then share one set of limits.'),
      on('Passkeys', keys ? 'on' : 'off', keys ? 'People can sign in without a password.' : 'Set PASSKEY_ORIGIN to turn them on.'),
      on('Email', ways.email ? 'on' : 'off', ways.email ? 'Sign-in links and password resets are sent.' : 'Nobody can reset a forgotten password by email.'),
      on('Other sign-ins', ways.providers.length ? 'on' : 'off', ways.providers.length ? ways.providers.join(', ') : 'None.'),
      on('Calls', media ? 'warn' : 'on', media ? 'Forwarded by this server, which could listen in. Members are told.' : 'Voice goes through this server without showing anybody\'s IP address.'),
      on('Camera and screen in calls', media || turn || pictureCap ? 'on' : 'off', media ? 'Forwarded by this server.' : turn ? 'Through the relay, so IP addresses stay hidden.' : pictureCap ? `Passed on encrypted by this server: ${Math.round(pictureUsed() / 1e8) / 10} of ${pictureCap / 1e9} GB used this month.` : 'Turned off (PICTURE_CAP_GB is 0).'),
      on('GIFs', gifKey ? 'on' : 'off', gifKey ? 'Searched through this server.' : 'Needs a key, see below.'),
      on('Uploaded files', 'on', blobs ? 'Kept in PostgreSQL. Back it up together with the main database.' : 'Kept as files in the data folder.'),
      on('Backups on this machine', age === null || age > 1 ? 'warn' : 'on', age === null ? 'There are none.' : `The newest is ${age < .1 ? 'fresh' : age + ' days old'}. They hold the database, not uploaded files; \`ops.ts backup\` copies both.`),
      on('Backups elsewhere', off?.ok && now() - off.at < 2 * 86400_000 ? 'on' : 'warn', off ? (off.ok ? `The last one was ${days(off.at)} days ago.` : 'The last try failed.') : 'None yet. If this machine breaks, everything is lost.')] };
  }
  function backup() {
    if (!opts.backupDir) return;
    try {
      mkdirSync(opts.backupDir, { recursive: true });
      const f = join(opts.backupDir, `converune-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
      db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`);
      for (const old of outdated(readdirSync(opts.backupDir))) rmSync(join(opts.backupDir, old), { force: true });
      if (opts.offsiteDir && opts.offsitePassphrase) offsiteCopy(opts.backupDir, opts.offsiteDir, opts.offsitePassphrase).catch((e) => console.error('off-site backup failed', e));
    } catch (e) { console.error('backup failed', e); }
  }
  backup();
  const backupTimer = opts.backupDir ? setInterval(backup, 6 * 3600_000) : null;
  // throwaway demo accounts (website live demo) never outlive 30 minutes, even if the visitor closes the tab
  const reminderTimer = setInterval(() => { try { tellReminders(); } catch (e) { console.error('reminders failed', e); } }, 10_000);
  const turnTimer = setInterval(() => { try { countTurn((opts.turnTick ?? 60_000) / 1000); } catch (e) { console.error('counting relay use failed', e); } }, opts.turnTick ?? 60_000);
  const expiryTimer = setInterval(() => { try { expireMessages(); } catch (e) { console.error('expiry sweep failed', e); } }, 60_000);
  const sweepDemo = () => {
    run('DELETE FROM device_requests WHERE expires<=?',now());
    try { for (const u of all<{ id: string }>('SELECT id FROM users WHERE ephemeral = 1 AND deleted_at IS NULL AND created_at < ?', now() - 30 * 60_000)) tx(() => removeUserData(u.id)); }
    catch (e) { console.error('demo sweep failed', e); }
  };
  // Deliver due scheduled messages through the normal posting path, so permissions, timeouts, slowmode and auto-moderation still apply at send time.
  const deliverScheduled = () => {
    roles.expire(); events.remind();
    for (const x of all<any>("SELECT * FROM scheduled_messages WHERE status = 'pending' AND send_at <= ? ORDER BY send_at LIMIT 50", now())) {
      let status = 'sent', error: string | null = null;
      try {
        const u = one<any>('SELECT id FROM users WHERE id = ? AND suspended = 0 AND deleted_at IS NULL', x.author_id);
        const ch = one<any>('SELECT * FROM channels WHERE id = ?', x.channel_id);
        if (!u || !ch || !role(ch.community_id, x.author_id)) throw new HttpError(403, 'no longer a member of this channel');
        postMessage(u, ch, { content: x.content });
      } catch (e) { status = 'failed'; error = e instanceof HttpError ? e.message : 'could not send'; if (!(e instanceof HttpError)) console.error('scheduled send failed', e); }
      run('UPDATE scheduled_messages SET status = ?, error = ? WHERE id = ?', status, error, x.id);
    }
  };
  const scheduledTimer = setInterval(() => { try { deliverScheduled(); } catch (e) { console.error('scheduled sweep failed', e); } }, 10_000);
  // Threads with auto-archive on close after that many quiet days (last message, creation or reopening, whichever is latest).
  const archiveQuietThreads = () => {
    for (const t of all<any>(`SELECT id, community_id FROM channels c WHERE kind = 'thread' AND archived = 0 AND auto_archive_days > 0
      AND MAX(c.created_at, COALESCE(c.reopened_at, 0), COALESCE((SELECT MAX(created_at) FROM messages WHERE channel_id = c.id), 0)) < ? - auto_archive_days * 86400000`, now())) {
      run('UPDATE channels SET archived = 1 WHERE id = ?', t.id); broadcast(t.community_id, { type: 'layout', communityId: t.community_id });
    }
  };
  /** Files somebody added but never sent. A month leaves plenty of time for one that hands older messages to a new device. */
  function sweepUnsent() { for (const a of all<{ id: string }>('SELECT id FROM attachments WHERE message_id IS NULL AND created_at < ?', now() - 30 * DAY)) { rmFile(a.id); run('DELETE FROM attachments WHERE id = ? AND message_id IS NULL', a.id); } }
  sweepUnsent(); sweepDemo(); const sweepTimer = setInterval(() => { sweepUnsent(); sweepDemo(); try { archiveQuietThreads(); } catch (e) { console.error('thread archive sweep failed', e); } }, 5 * 60_000);

  server.requestTimeout = 20 * 60_000; // 90 MB at under 1 Mbps; Node's five minutes would cut a phone's upload off
  await new Promise<void>((done) => server.listen(opts.port ?? 0, opts.host ?? '127.0.0.1', done));
  const port = (server.address() as { port: number }).port; let stopped: Promise<void> | undefined;
  return {
    server, port,
    archiveQuietThreads, deliverScheduled, // exposed so tests can trigger a sweep without waiting for the timer
    close: () => stopped ??= new Promise<void>((done) => { // a second signal to stop waits for the first
      closing = true; for (const c of sockets) hangUp(c); media?.close(); pictureLine.close(); clearInterval(hb); clearInterval(sweepTimer); clearInterval(turnTimer); clearInterval(expiryTimer); clearInterval(reminderTimer); clearInterval(scheduledTimer); if (backupTimer) clearInterval(backupTimer);
      for (const c of sockets) c.ws.terminate();
      server.closeIdleConnections(); setTimeout(() => server.closeAllConnections(), 3000).unref(); // somebody's slow upload may finish, but must not keep everybody else waiting; the app sends it again
      wss.close(() => server.close(async () => { await blobs?.close(); db.close(); if (ownTmp) rm(dataDir, { recursive: true, force: true }).catch(() => {}); done(); }));
    }),
  };
}
