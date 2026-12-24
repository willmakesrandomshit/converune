// One change to many people or channels, shown before it happens and undone afterwards. Each target goes through the rules of the single change, so nobody can do
// more here than one by one. Undo puts back only what still is the way the change left it: whatever somebody has altered since stays.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { HttpError, now } from './lib.ts';
import type { Override } from './access.ts';
import { UUID as ID, type Deps, type Place, type Reply } from './deps.ts';

export const BULK_TABLES = `
CREATE TABLE IF NOT EXISTS bulk_changes (id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, actor_id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, was TEXT NOT NULL, created_at INTEGER NOT NULL, undone_at INTEGER);
CREATE INDEX IF NOT EXISTS bulk_recent ON bulk_changes(community_id, created_at);
`;
const KEEP = 7 * 86400_000, MOST = 500, HOUR = 3600_000;
interface More {
  /** Throws when `actor` may not act on this member; `self` allows acting on oneself. */ mayActOn(cid: string, actor: string, target: string, self: boolean): void;
  requireRole(cid: string, uid: string, rank: string): string; remove(cid: string, actor: string, target: string): void; hush(cid: string, uid: string): void;
  viewers(ch: Place, planned?: Map<string, Override[]>): Set<string>; /** Roles or channel rules changed: people leave calls they may no longer hear, and everybody's app looks again. */ settle(cid: string): void;
}
interface Item { id: string; name: string; was: unknown; to: unknown }
interface Kind { on: 'people' | 'channels'; undo: boolean; need(cid: string, uid: string): void; self?: boolean; now(cid: string, id: string, v: any): unknown; next(was: any, v: any): unknown; put(cid: string, actor: string, id: string, to: any, v: any): void; read(cid: string, b: any): { v: any; label: string } }

export function createBulk(d: Deps & More) {
  const has = (cid: string, uid: string, role: string) => !!d.one('SELECT 1 FROM member_roles WHERE community_id = ? AND user_id = ? AND role_id = ?', cid, uid, role), same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const role = (cid: string, id: unknown) => { const r = d.one('SELECT id, name FROM roles WHERE id = ? AND community_id = ?', String(id), cid); if (!r) throw new HttpError(400, 'unknown role'); return r; };
  const perm = (p: string) => (cid: string, uid: string) => d.requirePerm(cid, uid, p), admin = (cid: string, uid: string) => void d.requireRole(cid, uid, 'admin');
  const setRole = (cid: string, id: string, to: boolean, r: string) => (to ? d.run('INSERT OR IGNORE INTO member_roles (community_id, user_id, role_id) VALUES (?,?,?)', cid, id, r) : d.run('DELETE FROM member_roles WHERE community_id = ? AND user_id = ? AND role_id = ?', cid, id, r));
  const rules = (id: string) => d.all('SELECT role_id, view, send FROM channel_overrides WHERE channel_id = ? ORDER BY role_id', id).map((x) => [x.role_id, x.view, x.send]);
  const asRules = (l: any[]): Override[] => l.map(([role_id, view, send]) => ({ role_id, view, send }));
  const people = { on: 'people' as const, undo: true }, places = { on: 'channels' as const, undo: true, need: perm('manage_channels') };
  const KINDS: Record<string, Kind> = {
    'role.add': { ...people, need: admin, self: true, read: (cid, b) => { const r = role(cid, b.role); return { v: r.id, label: `Give the role ${r.name}` }; }, now: (cid, id, v) => has(cid, id, v), next: () => true, put: (cid, _a, id, to, v) => void setRole(cid, id, to, v) },
    'role.remove': { ...people, need: admin, self: true, read: (cid, b) => { const r = role(cid, b.role); return { v: r.id, label: `Take away the role ${r.name}` }; }, now: (cid, id, v) => has(cid, id, v), next: () => false, put: (cid, _a, id, to, v) => void setRole(cid, id, to, v) },
    timeout: { ...people, need: perm('timeout'), read: (_c, b) => { const m = Number(b.minutes); if (!Number.isInteger(m) || m < 0 || m > 40320) throw new HttpError(400, 'invalid minutes'); return { v: m ? now() + m * 60_000 : null, label: m ? `Time out for ${m < 120 ? m + ' minutes' : m < 2880 ? Math.round(m / 60) + ' hours' : Math.round(m / 1440) + ' days'}` : 'Lift timeouts' }; },
      now: (cid, id) => { const t = d.one('SELECT timeout_until AS t FROM members WHERE community_id = ? AND user_id = ?', cid, id)?.t; return t && t > now() ? t : null; }, next: (_w, v) => v, put: (cid, _a, id, to) => { d.run('UPDATE members SET timeout_until = ? WHERE community_id = ? AND user_id = ?', to, cid, id); if (to) d.hush(cid, id); } },
    kick: { ...people, undo: false, need: perm('kick'), read: () => ({ v: null, label: 'Remove from the rune' }), now: () => true, next: () => false, put: (cid, actor, id) => d.remove(cid, actor, id) },
    category: { ...places, read: (cid, b) => { if (b.category === null) return { v: null, label: 'Take out of their category' }; const c = d.one('SELECT id, name FROM categories WHERE id = ? AND community_id = ?', String(b.category), cid); if (!c) throw new HttpError(400, 'unknown category'); return { v: c.id, label: `Move to ${c.name}` }; },
      now: (_c, id) => d.one('SELECT category_id AS c FROM channels WHERE id = ?', id)?.c ?? null, next: (_w, v) => v, put: (cid, _a, id, to) => void d.run('UPDATE channels SET category_id = ? WHERE id = ? AND community_id = ?', to && d.one('SELECT 1 FROM categories WHERE id = ?', to) ? to : null, id, cid) },
    slowmode: { ...places, read: (_c, b) => { const s = Number(b.seconds); if (!Number.isInteger(s) || s < 0 || s > 21600) throw new HttpError(400, 'invalid slowmode (0 to 21600 seconds)'); return { v: s, label: s ? `Slow mode of ${s} seconds` : 'Slow mode off' }; }, now: (_c, id) => d.one('SELECT slowmode AS s FROM channels WHERE id = ?', id)?.s, next: (_w, v) => v, put: (_c, _a, id, to) => void d.run('UPDATE channels SET slowmode = ? WHERE id = ?', to, id) },
    permissions: { ...places, read: (cid, b) => { const from = d.one("SELECT id, name FROM channels WHERE id = ? AND community_id = ? AND kind != 'thread'", String(b.from), cid); if (!from) throw new HttpError(400, 'unknown channel'); return { v: rules(from.id), label: `Same permissions as #${from.name}` }; },
      now: (_c, id) => rules(id), next: (_w, v) => v, put: (cid, _a, id, to: any[]) => { d.run('DELETE FROM channel_overrides WHERE channel_id = ?', id); for (const [r, view, send] of to) if (r === 'everyone' || (String(r).startsWith('user:') ? d.member(cid, String(r).slice(5)) : d.one('SELECT 1 FROM roles WHERE id = ?', r))) d.run('INSERT INTO channel_overrides (channel_id, role_id, view, send) VALUES (?,?,?,?)', id, r, view, send); } },
  };

  function plan(cid: string, uid: string, b: any) {
    const k = Object.hasOwn(KINDS, String(b.do)) ? KINDS[b.do]! : null; if (!k) throw new HttpError(400, 'unknown change'); k.need(cid, uid); if (b.do === 'permissions') d.channelFor(String(b.from), uid); const { v, label } = k.read(cid, b);
    const ids = Array.isArray(b.ids) ? [...new Set<string>(b.ids.map(String))] : []; if (!ids.length || ids.length > MOST) throw new HttpError(400, `choose between 1 and ${MOST}`);
    const items: Item[] = [], skipped: { name: string; why: string }[] = [];
    for (const id of ids) {
      const x = k.on === 'people' ? d.one('SELECT u.username AS name, u.is_bot FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? AND m.user_id = ?', cid, id) : d.one("SELECT name FROM channels WHERE id = ? AND community_id = ? AND kind != 'thread'", id, cid);
      if (!x || (k.on === 'channels' && !d.canSee({ id, community_id: cid }, uid))) { skipped.push({ name: 'Somebody or something that is gone', why: 'not found' }); continue; }
      if (k.on === 'people') { if (b.do === 'kick' && id === uid) { skipped.push({ name: x.name, why: 'that is you' }); continue; } try { d.mayActOn(cid, uid, id, !!k.self); } catch (e) { if (!(e instanceof HttpError)) throw e; skipped.push({ name: x.name, why: e.message }); continue; } }
      const was = k.now(cid, id, v), to = k.next(was, v); if (same(was, to)) { skipped.push({ name: x.name, why: 'already so' }); continue; } items.push({ id, name: x.name, was, to });
    }
    return { k, v, label, items, skipped };
  }
  /** Who gets into or out of channels, for the changes that decide it. */
  function effect(cid: string, kind: string, v: any, items: Item[]) {
    const name = (id: string) => d.one('SELECT username FROM users WHERE id = ?', id)?.username as string;
    if (kind === 'permissions') return items.slice(0, 50).flatMap((i) => { const ch = { id: i.id, community_id: cid }, a = d.viewers(ch), z = d.viewers(ch, new Map([[i.id, asRules(v)]])), gain = [...z].filter((x) => !a.has(x)), lose = [...a].filter((x) => !z.has(x)); return gain.length || lose.length ? [{ channel: i.name, gain: gain.length, lose: lose.length, names: [...gain, ...lose].slice(0, 5).map(name) }] : []; });
    if (kind.startsWith('role.')) return d.all("SELECT c.id, c.name, o.view FROM channel_overrides o JOIN channels c ON c.id = o.channel_id WHERE o.role_id = ? AND o.view != 0 AND c.community_id = ? LIMIT 50", v, cid).map((c) => ({ channel: c.name, [(c.view === 1) === (kind === 'role.add') ? 'gain' : 'lose']: items.length }));
    return [];
  }

  return {
    async handle(req: IncomingMessage, method: string, path: string, url: URL, user: { id: string }): Promise<Reply> {
      let r: RegExpMatchArray | null; const m = (re: string) => (r = path.match(new RegExp('^' + re + '$')));
      if (!m(`/communities/${ID}/bulk(?:/(people|preview|${ID}/undo))?`)) return null; const cid = r![1]!, what = r![2], change = r![3];
      if (!d.member(cid, user.id)) throw new HttpError(404, 'not found'); if (d.one('SELECT kind FROM communities WHERE id = ?', cid)?.kind !== 'community') throw new HttpError(400, 'not supported for direct conversations');
      if (!['timeout', 'kick', 'manage_channels'].some((p) => d.can(cid, user.id, p))) throw new HttpError(403, 'insufficient permissions');
      if (method === 'GET' && what === 'people') { // for picking: everybody, with what helps to choose
        const wrote = new Set(d.all('SELECT DISTINCT m.author_id AS id FROM messages m JOIN channels c ON c.id = m.channel_id WHERE c.community_id = ?', cid).map((x) => x.id));
        const roles = new Map<string, string[]>(); for (const x of d.all('SELECT user_id, role_id FROM member_roles WHERE community_id = ?', cid)) (roles.get(x.user_id) ?? roles.set(x.user_id, []).get(x.user_id)!).push(x.role_id);
        return [200, { people: d.all('SELECT u.id, u.username, u.created_at, m.role, m.joined_at, m.timeout_until FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? AND u.is_bot = 0 ORDER BY m.joined_at DESC LIMIT 5000', cid).map((x) => ({ id: x.id, username: x.username, rank: x.role, joinedAt: x.joined_at, createdAt: x.created_at, wrote: wrote.has(x.id), roles: roles.get(x.id) ?? [], timedOut: !!x.timeout_until && x.timeout_until > now() })) }];
      }
      if (method === 'GET' && !what) return [200, { changes: d.all('SELECT b.id, b.kind, b.label, b.was, b.created_at, b.undone_at, u.username FROM bulk_changes b LEFT JOIN users u ON u.id = b.actor_id WHERE b.community_id = ? AND b.created_at > ? ORDER BY b.created_at DESC, b.rowid DESC LIMIT 50', cid, now() - KEEP).filter((x) => { try { KINDS[x.kind]!.need(cid, user.id); return true; } catch { return false; } })
        .map((x) => { const l = JSON.parse(x.was).items as Item[]; return { id: x.id, label: x.label, by: x.username ?? 'somebody who left', at: x.created_at, count: l.length, names: l.slice(0, 5).map((i) => i.name), undone: !!x.undone_at, canUndo: !x.undone_at && KINDS[x.kind]!.undo }; }) }];
      if (method !== 'POST' || what === 'people') return null; d.lim(`bulk:${user.id}`, 60, HOUR);
      if (change) {
        const x = d.one('SELECT * FROM bulk_changes WHERE id = ? AND community_id = ? AND created_at > ?', change, cid, now() - KEEP); if (!x) throw new HttpError(404, 'not found'); const k = KINDS[x.kind]!; k.need(cid, user.id);
        if (!k.undo) throw new HttpError(400, 'this cannot be undone'); if (x.undone_at) throw new HttpError(409, 'already undone'); const { v, items } = JSON.parse(x.was) as { v: any; items: Item[] }, left: { name: string; why: string }[] = []; let done = 0;
        d.tx(() => { for (const i of items) {
          const gone = k.on === 'people' ? !d.member(cid, i.id) : !d.one('SELECT 1 FROM channels WHERE id = ?', i.id); if (gone) { left.push({ name: i.name, why: 'no longer here' }); continue; }
          if (k.on === 'people') try { d.mayActOn(cid, user.id, i.id, !!k.self); } catch (e) { if (!(e instanceof HttpError)) throw e; left.push({ name: i.name, why: e.message }); continue; }
          if (!same(k.now(cid, i.id, v), i.to)) { left.push({ name: i.name, why: 'changed since' }); continue; }
          if (x.kind.startsWith('role.') && !d.one('SELECT 1 FROM roles WHERE id = ?', v)) { left.push({ name: i.name, why: 'the role was deleted' }); continue; }
          k.put(cid, user.id, i.id, i.was, v); done++;
        } d.run('UPDATE bulk_changes SET undone_at = ? WHERE id = ?', now(), x.id); d.audit(cid, user.id, 'bulk.undo', x.id, `${x.label}: ${done} put back`); });
        d.settle(cid); return [200, { done, left }];
      }
      const b = await d.jbody(req), p = plan(cid, user.id, b);
      if (what === 'preview') return [200, { label: p.label, count: p.items.length, names: p.items.slice(0, 20).map((x) => x.name), skipped: p.skipped.slice(0, 50), canUndo: p.k.undo, effect: effect(cid, b.do, p.v, p.items) }];
      if (!p.items.length) throw new HttpError(400, 'nothing to change'); const id = randomUUID();
      d.tx(() => { for (const i of p.items) p.k.put(cid, user.id, i.id, i.to, p.v); d.run('DELETE FROM bulk_changes WHERE created_at < ?', now() - KEEP);
        d.run('INSERT INTO bulk_changes (id, community_id, actor_id, kind, label, was, created_at) VALUES (?,?,?,?,?,?,?)', id, cid, user.id, b.do, p.label, JSON.stringify({ v: p.v, items: p.items }), now()); d.audit(cid, user.id, 'bulk.' + b.do, id, `${p.label}: ${p.items.map((x) => x.name).slice(0, 20).join(', ')}${p.items.length > 20 ? ` and ${p.items.length - 20} more` : ''}`); });
      d.settle(cid); return [200, { id, done: p.items.length, skipped: p.skipped.slice(0, 50), canUndo: p.k.undo }];
    },
  };
}
