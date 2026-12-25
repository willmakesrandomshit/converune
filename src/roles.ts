// Roles: what they allow, who may hand them out, and roles that end by themselves. Owners and admins may do everything. Somebody trusted with roles
// works only below their own highest role, and can never give away a permission they do not have.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { HttpError, now } from './lib.ts';
import { UUID as ID, type Deps, type Reply } from './deps.ts';
export const PERMS = ['manage_threads', 'pin', 'delete_messages', 'timeout', 'kick', 'ban', 'handle_reports', 'manage_channels', 'manage_events', 'manage_projects', 'manage_guides', 'manage_invites', 'manage_emoji', 'manage_sounds', 'post_announcements', 'view_audit', 'manage_roles'];
export const SELF_ASSIGN_PERMS = 'roles members pick for themselves cannot grant permissions', MAX_ROLES = 25, YEAR = 366 * 86_400_000;
const colour = (v: unknown) => { if (v === undefined || v === null || v === '') return ''; if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) throw new HttpError(400, 'colour must look like #5B86FF'); return v; };
const icon = (v: unknown) => {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || v.length > 16 || [...new Intl.Segmenter().segment(v)].length !== 1 || !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(v)) throw new HttpError(400, 'A role icon is one emoji');
  return v;
};
const allows = (v: unknown) => { const l = Array.isArray(v) ? v.map(String) : []; if (l.some((x) => !PERMS.includes(x))) throw new HttpError(400, 'unknown permission'); return [...new Set(l)]; };
const split = (s: string) => (s ? s.split(',') : []);
interface Hooks {
  /** Throws when this person may not act on that one. */ mayActOn(cid: string, actor: string, target: string): void;
  /** Access may have changed: ends calls people can no longer hear and tells the rune. */ settle(cid: string): void;
}
export function createRoles(d: Deps, h: Hooks) {
  const list = (cid: string) => d.all('SELECT id, name, color, icon, perms, position, self_assign FROM roles WHERE community_id = ? ORDER BY position, rowid', cid);
  const rune = (cid: string) => { if (d.one('SELECT kind FROM communities WHERE id = ?', cid)?.kind !== 'community') throw new HttpError(400, 'not supported for direct conversations'); };
  /** How far down the list somebody may reach: everything for admins, what is below their own highest role for others. */
  const reach = (cid: string, uid: string) => {
    const all = list(cid), order = all.map((x) => x.id as string); if (d.admin(cid, uid)) return { all, below: () => true, has: () => true };
    d.requirePerm(cid, uid, 'manage_roles'); const mine = d.all('SELECT role_id FROM member_roles WHERE community_id = ? AND user_id = ?', cid, uid).map((x) => order.indexOf(x.role_id)), top = Math.min(...mine.filter((i) => i >= 0));
    return { all, below: (id: string) => order.indexOf(id) > top, has: (p: string) => d.can(cid, uid, p) };
  };
  const low = (ok: boolean) => { if (!ok) throw new HttpError(403, 'you can only change roles below your own highest role'); };
  const grant = (r: { has(p: string): boolean }, perms: string[]) => { if (!perms.every(r.has)) throw new HttpError(403, 'you cannot give a permission you do not have yourself'); };
  const untilOf = (v: unknown) => { if (v === null || v === undefined) return null; const n = Number(v); if (!Number.isSafeInteger(n) || n < now() + 60_000 || n > now() + YEAR) throw new HttpError(400, 'choose a time within the next year'); return n; };
  return {
    /** Takes back roles whose time is over. */
    expire() {
      const gone = d.all('SELECT mr.community_id AS cid, mr.user_id AS uid, mr.role_id AS rid, r.name FROM member_roles mr JOIN roles r ON r.id = mr.role_id WHERE mr.until IS NOT NULL AND mr.until <= ?', now()); if (!gone.length) return 0;
      d.tx(() => { for (const x of gone) d.run('DELETE FROM member_roles WHERE community_id = ? AND user_id = ? AND role_id = ?', x.cid, x.uid, x.rid); });
      for (const x of gone) d.audit(x.cid, x.uid, 'role.ended', x.uid, x.name); for (const cid of new Set(gone.map((x) => x.cid as string))) h.settle(cid); return gone.length;
    },
    async handle(req: IncomingMessage, method: string, path: string, user: { id: string }): Promise<Reply> {
      let r: RegExpMatchArray | null; const m = (re: string) => (r = path.match(new RegExp('^' + re + '$')));
      if (method === 'GET' && m(`/communities/${ID}/roles`)) {
        const cid = r![1]!; if (!d.member(cid, user.id)) throw new HttpError(404, 'not found'); const may = d.can(cid, user.id, 'manage_roles') ? reach(cid, user.id) : null;
        return [200, { roles: list(cid).map(({ self_assign, ...x }) => ({ ...x, selfAssign: !!self_assign, perms: split(x.perms), ...(may ? { mayChange: may.below(x.id), mayGive: may.below(x.id) && split(x.perms).every(may.has) } : {}) })), mine: d.all('SELECT role_id FROM member_roles WHERE community_id = ? AND user_id = ?', cid, user.id).map((x) => x.role_id), perms: PERMS, mayGrant: may ? PERMS.filter(may.has) : [] }];
      }
      if (method === 'POST' && m(`/communities/${ID}/roles`)) {
        const cid = r![1]!; if (!d.member(cid, user.id)) throw new HttpError(404, 'not found'); rune(cid); const may = reach(cid, user.id); if (may.all.length >= MAX_ROLES) throw new HttpError(400, 'role limit reached');
        const b = await d.jbody(req), name = d.str(b.name, 1, 32, 'name'), color = colour(b.color), sign = icon(b.icon), perms = allows(b.perms), id = randomUUID(), self = b.selfAssign === true; if (self && perms.length) throw new HttpError(400, SELF_ASSIGN_PERMS); grant(may, perms);
        d.run('INSERT INTO roles (id, community_id, name, color, icon, perms, position, self_assign) VALUES (?,?,?,?,?,?,?,?)', id, cid, name, color, sign, perms.join(), 1e6, self ? 1 : 0); d.audit(cid, user.id, 'role.create', id, name); d.announce(cid, { type: 'layout', communityId: cid });
        return [201, { id, name, color, icon: sign, perms }];
      }
      if ((method === 'PATCH' || method === 'DELETE') && m(`/roles/${ID}`)) {
        const ro = d.one('SELECT * FROM roles WHERE id = ?', r![1]); if (!ro || !d.member(ro.community_id, user.id)) throw new HttpError(404, 'not found'); const may = reach(ro.community_id, user.id); low(may.below(ro.id));
        if (method === 'DELETE') { d.run('DELETE FROM roles WHERE id = ?', ro.id); d.audit(ro.community_id, user.id, 'role.delete', ro.id, ro.name); }
        else {
          const b = await d.jbody(req), had = split(ro.perms), perms = b.perms === undefined ? had : allows(b.perms), self = b.selfAssign === undefined ? !!ro.self_assign : b.selfAssign === true; if (self && perms.length) throw new HttpError(400, SELF_ASSIGN_PERMS); grant(may, perms.filter((p) => !had.includes(p)));
          d.run('UPDATE roles SET name = ?, color = ?, icon = ?, perms = ?, self_assign = ? WHERE id = ?', b.name === undefined ? ro.name : d.str(b.name, 1, 32, 'name'), b.color === undefined ? ro.color : colour(b.color), b.icon === undefined ? ro.icon : icon(b.icon), perms.join(), self ? 1 : 0, ro.id);
          d.audit(ro.community_id, user.id, 'role.update', ro.id, ro.name);
        }
        h.settle(ro.community_id); return [200, { ok: true }];
      }
      if (method === 'PUT' && m(`/communities/${ID}/role-order`)) {
        const cid = r![1]!; if (!d.member(cid, user.id)) throw new HttpError(404, 'not found'); const may = reach(cid, user.id), ids = (await d.jbody(req)).ids, was = may.all.map((x) => x.id as string);
        if (!Array.isArray(ids) || ids.length !== was.length || was.some((id) => !ids.includes(id))) throw new HttpError(400, 'provide all roles once'); low(was.every((id, i) => ids[i] === id || (may.below(id) && may.below(ids[i]))));
        d.tx(() => ids.forEach((id, i) => d.run('UPDATE roles SET position = ? WHERE community_id = ? AND id = ?', i, cid, id))); d.audit(cid, user.id, 'role.order', cid); d.announce(cid, { type: 'layout', communityId: cid }); return [200, { ok: true }];
      }
      if ((method === 'PUT' || method === 'GET') && m(`/communities/${ID}/members/${ID}/roles`)) {
        const cid = r![1]!, who = r![2]!; if (!d.member(cid, user.id)) throw new HttpError(404, 'not found'); rune(cid); const may = reach(cid, user.id); if (!d.member(cid, who)) throw new HttpError(404, 'not a member');
        const had = new Map(d.all('SELECT role_id, until FROM member_roles WHERE community_id = ? AND user_id = ?', cid, who).map((x) => [x.role_id as string, x.until as number | null]));
        if (method === 'GET') return [200, { roles: [...had].map(([id, until]) => ({ id, until })) }];
        if (who !== user.id) h.mayActOn(cid, user.id, who);
        const b = await d.jbody(req), ends = b.until && typeof b.until === 'object' ? b.until as Record<string, unknown> : {}, want = new Map<string, number | null>(); for (const id of Array.isArray(b.roles) ? b.roles.slice(0, MAX_ROLES).map(String) : []) want.set(id, Object.hasOwn(ends, id) ? untilOf(ends[id]) : had.get(id) ?? null);
        const known = new Map(may.all.map((x) => [x.id as string, x])); if ([...want.keys()].some((id) => !known.has(id))) throw new HttpError(400, 'unknown role');
        const changed = [...known.keys()].filter((id) => had.has(id) !== want.has(id) || (want.has(id) && had.get(id) !== want.get(id))); for (const id of changed) { low(may.below(id)); if (want.has(id)) grant(may, split(known.get(id)!.perms)); }
        d.tx(() => { for (const id of changed) { d.run('DELETE FROM member_roles WHERE community_id = ? AND user_id = ? AND role_id = ?', cid, who, id); if (want.has(id)) d.run('INSERT INTO member_roles (community_id, user_id, role_id, until) VALUES (?,?,?,?)', cid, who, id, want.get(id)); } });
        if (changed.length) { d.audit(cid, user.id, 'member.roles', who, changed.map((id) => (want.has(id) ? '+' : '-') + known.get(id)!.name).join(', ').slice(0, 200)); h.settle(cid); } return [200, { ok: true }];
      }
      return null;
    },
  };
}
