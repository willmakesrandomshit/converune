// Why somebody can or cannot open a channel. The answers come from the same function that guards every request, so what an admin reads here is what happens.
// Two things are never told: whether a person is under 18 (an age-restricted channel only says that age matters), and channels the asker cannot see themselves.
import type { IncomingMessage } from 'node:http';
import { HttpError } from './lib.ts';
import type { Override } from './access.ts';
import { UUID as ID, type Deps, type Place, type Reply } from './deps.ts';

export interface Who { uid: string | null; rank: string | undefined; roles: () => Set<string>; young: () => boolean }
export interface Access { ok: boolean; why: string; roleId?: string; channelId: string }
interface More { accessTo(ch: Place, who: Who, what: 'view' | 'send', planned?: Map<string, Override[]>): Access; rolesOf(cid: string, uid: string): string[]; rank(cid: string, uid: string): string | undefined; restricted(id: string): boolean; readRules(cid: string, list: unknown): Override[]; perms: string[] }
const PEOPLE = 200, CHECKED = 2000;

export function createInspector(d: Deps & More) {
  const person = (cid: string, uid: string): Who => { const roles = new Set(d.rolesOf(cid, uid)); return { uid, rank: d.rank(cid, uid), roles: () => roles, young: () => false }; };
  const imagined = (roles: string[]): Who => { const set = new Set(roles); return { uid: null, rank: 'member', roles: () => set, young: () => false }; };
  const roleName = (id?: string) => (id ? d.one('SELECT name FROM roles WHERE id = ?', id)?.name : undefined), nameOf = (id: string) => d.one('SELECT name FROM channels WHERE id = ?', id)?.name;
  const say = (a: Access, asked: string) => ({ ok: a.ok, why: a.why, role: roleName(a.roleId), via: a.channelId !== asked ? nameOf(a.channelId) : undefined });
  const grants = (roles: string[]) => new Set(roles.flatMap((id) => String(d.one('SELECT perms FROM roles WHERE id = ?', id)?.perms ?? '').split(',').filter(Boolean)));
  const writes = (ch: any, who: Who, perms: Set<string>, planned?: Map<string, Override[]>): Access => { const a = d.accessTo(ch, who, 'send', planned); return a.ok && ch.kind === 'announce' && who.rank === 'member' && !perms.has('post_announcements') ? { ok: false, why: 'announce', channelId: ch.id } : a; };
  const everyone = (cid: string) => d.all("SELECT u.id, u.username, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.username COLLATE NOCASE LIMIT ?", cid, CHECKED);
  const rune = (cid: string, uid: string) => { d.requirePerm(cid, uid, 'manage_channels'); if (d.one('SELECT kind FROM communities WHERE id = ?', cid)?.kind !== 'community') throw new HttpError(400, 'not supported for direct conversations'); d.lim(`access:${uid}`, 60, 60_000); };
  const channel = (id: string, uid: string) => { const ch = d.channelFor(id, uid); rune(ch.community_id, uid); return ch; };

  return {
    async handle(req: IncomingMessage, method: string, path: string, url: URL, user: { id: string }): Promise<Reply> {
      let r: RegExpMatchArray | null; const m = (re: string) => (r = path.match(new RegExp('^' + re + '$')));
      if (method === 'GET' && m(`/communities/${ID}/access`)) { // the whole rune, as one person or as somebody with these roles
        const cid = r![1]!; rune(cid, user.id); const target = url.searchParams.get('member'), wanted = (url.searchParams.get('roles') ?? '').split(',').filter(Boolean).slice(0, 25);
        if (target && !d.rank(cid, target)) throw new HttpError(404, 'not found'); if (wanted.some((x) => !d.one('SELECT 1 FROM roles WHERE id = ? AND community_id = ?', x, cid))) throw new HttpError(400, 'unknown role');
        const who = target ? person(cid, target) : imagined(wanted), roles = [...who.roles()], admin = who.rank !== 'member', perms = admin ? new Set(d.perms) : grants(roles);
        const list = d.all("SELECT id, community_id, name, kind, category_id, parent_channel_id FROM channels WHERE community_id = ? AND kind != 'thread' ORDER BY position, created_at, rowid", cid).filter((ch) => d.canSee(ch, user.id));
        return [200, { rank: who.rank, roles: roles.map((id) => ({ id, name: roleName(id) })), perms: d.perms.filter((p) => perms.has(p)), encrypted: !!d.one('SELECT e2ee FROM communities WHERE id = ?', cid).e2ee,
          channels: list.map((ch) => ({ id: ch.id, name: ch.name, kind: ch.kind, categoryId: ch.category_id, ageRestricted: d.restricted(ch.id), view: say(d.accessTo(ch, who, 'view'), ch.id), send: say(writes(ch, who, perms), ch.id) })) }];
      }
      if (method === 'GET' && m(`/channels/${ID}/access`)) { // one channel, everybody
        const ch = channel(r![1]!, user.id), all = everyone(ch.community_id), rows = all.map((u) => { const who = person(ch.community_id, u.id); return { id: u.id, username: u.username, view: say(d.accessTo(ch, who, 'view'), ch.id), send: say(writes(ch, who, grants([...who.roles()])), ch.id) }; });
        const can = rows.filter((x) => x.view.ok); return [200, { ageRestricted: d.restricted(ch.id), total: d.one('SELECT COUNT(*) AS n FROM members WHERE community_id = ?', ch.community_id).n, checked: rows.length, canView: can.length, canSend: rows.filter((x) => x.send.ok).length, people: can.slice(0, PEOPLE), encrypted: !!d.one('SELECT e2ee FROM communities WHERE id = ?', ch.community_id).e2ee }];
      }
      if (method === 'POST' && m(`/channels/${ID}/access/preview`)) { // what a change would do, without doing it
        const ch = channel(r![1]!, user.id), planned = new Map([[ch.id, d.readRules(ch.community_id, (await d.jbody(req)).overrides)]]), out = { gainView: [] as string[], loseView: [] as string[], gainSend: [] as string[], loseSend: [] as string[] }; let view = 0;
        for (const u of everyone(ch.community_id)) { const who = person(ch.community_id, u.id), perms = grants([...who.roles()]), v0 = d.accessTo(ch, who, 'view').ok, v1 = d.accessTo(ch, who, 'view', planned).ok, s0 = writes(ch, who, perms).ok, s1 = writes(ch, who, perms, planned).ok;
          if (v1) view++; if (v0 !== v1) out[v1 ? 'gainView' : 'loseView'].push(u.username); else if (s0 !== s1) out[s1 ? 'gainSend' : 'loseSend'].push(u.username); }
        const short = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { count: v.length, names: v.slice(0, 20) }])); return [200, { canView: view, ...short }];
      }
      return null;
    },
  };
}
