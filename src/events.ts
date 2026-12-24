// Events of a rune: planned in somebody's own time zone, repeated by the clock on the wall, changed or called off without losing who was coming.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { HttpError, now } from './lib.ts';
import { UUID as ID, type Deps, type Reply } from './deps.ts';
import { addDays, calendar, validZone } from './when.ts';

const DAY = 86_400_000, YEAR = 366 * DAY, STATES = ['going', 'maybe', 'no'];
export function createEvents(d: Deps, origin: string) {
  const live = (e: any) => (e.channel_id && !d.one('SELECT 1 FROM channels WHERE id = ?', e.channel_id) ? { ...e, channel_id: null } : e); // its channel was deleted: the event belongs to the whole rune now
  const sees = (e: any, uid: string) => d.member(e.community_id, uid) && (!e.channel_id || d.canSee({ id: e.channel_id, community_id: e.community_id }, uid));
  const find = (id: string, uid: string) => { const row = d.one('SELECT * FROM events WHERE id = ?', id), e = row && live(row); if (!e || !sees(e, uid)) throw new HttpError(404, 'not found'); return e; };
  const count = (id: string, state: string) => d.one('SELECT COUNT(*) AS n FROM event_rsvps WHERE event_id = ? AND state = ?', id, state).n as number;
  const shape = (e: any, uid: string) => { const mine = d.one('SELECT state FROM event_rsvps WHERE event_id = ? AND user_id = ?', e.id, uid)?.state ?? null;
    return { id: e.id, communityId: e.community_id, title: e.title, description: e.description, startsAt: e.starts_at, endsAt: e.ends_at, channelId: e.channel_id, timeZone: e.tz, seriesId: e.series_id, cancelled: !!e.cancelled_at, cancelNote: e.cancel_note, changed: e.changes > 0, mine, going: mine === 'going', count: count(e.id, 'going'), maybe: count(e.id, 'maybe') }; };
  const times = (b: any, old?: any) => {
    const startsAt = b.startsAt === undefined && old ? old.starts_at : Number(b.startsAt), endsAt = b.endsAt === undefined && old ? (old.ends_at === null ? null : startsAt + old.ends_at - old.starts_at) : b.endsAt == null ? null : Number(b.endsAt);
    if (!Number.isFinite(startsAt) || (startsAt !== old?.starts_at && startsAt < now() - 3600_000) || startsAt > now() + YEAR) throw new HttpError(400, 'start time must be within the next year');
    if (endsAt !== null && (!Number.isFinite(endsAt) || endsAt <= startsAt || endsAt - startsAt > 7 * DAY)) throw new HttpError(400, 'end time must be after the start (at most 7 days)');
    return { startsAt, endsAt };
  };
  const place = (v: unknown, cid: string, uid: string) => { if (!v) return null; const id = String(v); if (!d.one('SELECT 1 FROM channels WHERE id = ? AND community_id = ?', id, cid) || !d.canSee({ id, community_id: cid }, uid)) throw new HttpError(400, 'unknown channel'); return id; };
  /** This one, or this one and the later ones it was planned together with. */
  const chosen = (e: any, scope: unknown) => (scope === 'following' && e.series_id ? d.all('SELECT * FROM events WHERE series_id = ? AND starts_at >= ? AND cancelled_at IS NULL ORDER BY starts_at', e.series_id, e.starts_at).map(live) : [e]);
  function tellThoseComing(list: any[], uid: string, what: 'changed' | 'cancelled') {
    const told = new Set([uid]); // once each, however many dates it is about
    for (const e of list) for (const p of d.all("SELECT user_id FROM event_rsvps WHERE event_id = ? AND state != 'no'", e.id)) if (!told.has(p.user_id) && sees(e, p.user_id)) { told.add(p.user_id); d.tell(p.user_id, { type: 'event.' + what, eventId: e.id, communityId: e.community_id, title: list[0].title }, { channel: e.channel_id ?? '', rune: e.community_id }); }
  }
  const rune = (cid: string) => { if (d.one('SELECT kind FROM communities WHERE id = ?', cid)?.kind !== 'community') throw new HttpError(400, 'not supported for direct conversations'); };
  const inCalendar = (e: any) => ({ id: e.id, title: e.title, description: [e.description, e.cancel_note && 'Called off: ' + e.cancel_note].filter(Boolean).join('\n'), startsAt: e.starts_at, endsAt: e.ends_at, cancelled: !!e.cancelled_at, changes: e.changes, updatedAt: e.updated_at || e.created_at,
    where: 'Converune: ' + d.one('SELECT name FROM communities WHERE id = ?', e.community_id).name, url: origin && e.channel_id ? `${origin}/app#/chat/${e.channel_id}` : undefined });
  const file = (events: any[], name: string): Reply => ({ raw: true, status: 200, headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `attachment; filename="${name}.ics"`, 'cache-control': 'no-store' }, body: calendar(events.map(inCalendar)) });

  return {
    /** What is coming up in the next week for one person, called-off ones included so nobody turns up for nothing. */
    upcoming: (uid: string, days = 7) => d.all('SELECT e.* FROM events e JOIN members m ON m.community_id = e.community_id AND m.user_id = ? WHERE COALESCE(e.ends_at, e.starts_at + 10800000) > ? AND e.starts_at < ? ORDER BY e.starts_at LIMIT 60', uid, now(), now() + days * DAY).map(live).filter((e) => sees(e, uid)).map((e) => shape(e, uid)).filter((e) => e.mine !== 'no' && (!e.cancelled || e.mine)),
    async handle(req: IncomingMessage, method: string, path: string, user: { id: string }): Promise<Reply> {
      let r: RegExpMatchArray | null; const m = (re: string) => (r = path.match(new RegExp('^' + re + '$')));
      const upcoming = (cid: string) => d.all('SELECT * FROM events WHERE community_id = ? AND COALESCE(ends_at, starts_at + 10800000) > ? ORDER BY starts_at LIMIT 100', cid, now()).map(live).filter((e) => sees(e, user.id));
      if (method === 'GET' && m(`/communities/${ID}/events`)) { if (!d.member(r![1]!, user.id)) throw new HttpError(404, 'not found'); rune(r![1]!); return [200, { events: upcoming(r![1]!).map((e) => shape(e, user.id)) }]; }
      if (method === 'GET' && m(`/communities/${ID}/events\\.ics`)) { if (!d.member(r![1]!, user.id)) throw new HttpError(404, 'not found'); rune(r![1]!); return file(upcoming(r![1]!), 'events'); }
      if (method === 'GET' && m(`/events/${ID}\\.ics`)) return file([find(r![1]!, user.id)], 'event');
      if (method === 'POST' && m(`/communities/${ID}/events`)) {
        const cid = r![1]!; d.requirePerm(cid, user.id, 'manage_events'); rune(cid);
        const b = await d.jbody(req), title = d.str(b.title, 1, 100, 'title'), description = b.description ? d.str(b.description, 1, 500, 'description') : null, { startsAt, endsAt } = times(b), channelId = place(b.channelId, cid, user.id);
        const tz = b.timeZone === undefined ? 'UTC' : b.timeZone; if (!validZone(tz)) throw new HttpError(400, 'unknown time zone');
        const n = Number(b.count ?? 1), days = Number(b.everyDays ?? 7);
        if (!Number.isInteger(n) || n < 1 || n > 26 || ![1, 7, 14, 28].includes(days) || startsAt + (n - 1) * days * DAY > now() + YEAR) throw new HttpError(400, 'invalid recurrence');
        if (d.one('SELECT COUNT(*) AS n FROM events WHERE community_id = ? AND starts_at > ? AND cancelled_at IS NULL', cid, now()).n + n > 100) throw new HttpError(400, 'too many upcoming events');
        const ids = Array.from({ length: n }, () => randomUUID()), series = n > 1 ? randomUUID() : null;
        d.tx(() => ids.forEach((id, i) => { const at = addDays(startsAt, days * i, tz); d.run('INSERT INTO events (id, community_id, title, description, starts_at, ends_at, channel_id, created_by, created_at, tz, series_id, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', id, cid, title, description, at, endsAt === null ? null : at + endsAt - startsAt, channelId, user.id, now(), tz, series, now()); }));
        d.audit(cid, user.id, 'event.create', ids[0], title); d.announce(cid, { type: 'events', communityId: cid }); return [201, { id: ids[0], ids }];
      }
      if (method === 'PATCH' && m(`/events/${ID}`)) {
        const e = find(r![1]!, user.id); d.requirePerm(e.community_id, user.id, 'manage_events'); if (e.cancelled_at) throw new HttpError(400, 'this event was called off');
        const b = await d.jbody(req), title = b.title === undefined ? e.title : d.str(b.title, 1, 100, 'title'), description = b.description === undefined ? e.description : b.description ? d.str(b.description, 1, 500, 'description') : null;
        const { startsAt, endsAt } = times(b, e), channelId = b.channelId === undefined ? e.channel_id : place(b.channelId, e.community_id, user.id), list = chosen(e, b.scope), tz = b.timeZone === undefined ? e.tz : b.timeZone; if (!validZone(tz)) throw new HttpError(400, 'unknown time zone');
        const apart = (t: number) => Math.round((t - e.starts_at) / DAY); // later dates keep their distance in days, at the new time of day
        const moved = startsAt !== e.starts_at || (endsAt ?? 0) !== (e.ends_at ?? 0), next = list.map((x) => { const at = x.id === e.id ? startsAt : moved ? addDays(startsAt, apart(x.starts_at), tz) : x.starts_at; return { ...x, at, end: !moved ? x.ends_at : endsAt === null ? null : at + endsAt - startsAt }; });
        d.tx(() => { for (const x of next) d.run('UPDATE events SET title = ?, description = ?, starts_at = ?, ends_at = ?, channel_id = ?, tz = ?, changes = changes + 1, updated_at = ? WHERE id = ?', title, description, x.at, x.end, channelId, tz, now(), x.id); });
        d.audit(e.community_id, user.id, 'event.change', e.id, title); d.announce(e.community_id, { type: 'events', communityId: e.community_id });
        if (moved || channelId !== e.channel_id) tellThoseComing(list.map((x) => ({ ...x, title, channel_id: channelId })), user.id, 'changed'); return [200, { changed: next.length, event: shape(find(e.id, user.id), user.id) }];
      }
      if (method === 'POST' && m(`/events/${ID}/cancel`)) {
        const e = find(r![1]!, user.id); d.requirePerm(e.community_id, user.id, 'manage_events'); const b = await d.jbody(req), note = b.note ? d.str(b.note, 1, 200, 'note') : null, list = chosen(e, b.scope).filter((x) => !x.cancelled_at);
        d.tx(() => { for (const x of list) d.run('UPDATE events SET cancelled_at = ?, cancel_note = ?, changes = changes + 1, updated_at = ? WHERE id = ?', now(), note, now(), x.id); });
        if (list.length) { d.audit(e.community_id, user.id, 'event.cancel', e.id, e.title); d.announce(e.community_id, { type: 'events', communityId: e.community_id }); tellThoseComing(list, user.id, 'cancelled'); } return [200, { cancelled: list.length }];
      }
      if (method === 'GET' && path === '/me/reminders') {
        const rows = d.all("SELECT e.*, v.state FROM events e JOIN event_rsvps v ON v.event_id = e.id WHERE v.user_id = ? AND v.state != 'no' AND e.cancelled_at IS NULL AND e.starts_at BETWEEN ? AND ? ORDER BY e.starts_at", user.id, now(), now() + 600_000);
        return [200, { events: rows.map(live).filter((e) => sees(e, user.id)).map((e) => ({ id: e.id, title: e.title, startsAt: e.starts_at })) }];
      }
      if ((method === 'PUT' || method === 'DELETE') && m(`/events/${ID}/rsvp`)) {
        const e = find(r![1]!, user.id); if (method === 'PUT') { const state = (await d.jbody(req)).state ?? 'going'; if (!STATES.includes(state)) throw new HttpError(400, 'choose going, maybe or no'); if (e.cancelled_at) throw new HttpError(400, 'this event was called off');
          d.run('INSERT INTO event_rsvps (event_id, user_id, state) VALUES (?,?,?) ON CONFLICT (event_id, user_id) DO UPDATE SET state = excluded.state', e.id, user.id, state); } else d.run('DELETE FROM event_rsvps WHERE event_id = ? AND user_id = ?', e.id, user.id);
        d.announce(e.community_id, { type: 'events', communityId: e.community_id }); const s = shape(find(e.id, user.id), user.id); return [200, { going: s.going, mine: s.mine, count: s.count, maybe: s.maybe }];
      }
      if (method === 'DELETE' && m(`/events/${ID}`)) { const e = find(r![1]!, user.id); d.requirePerm(e.community_id, user.id, 'manage_events'); d.run('DELETE FROM events WHERE id = ?', e.id); d.audit(e.community_id, user.id, 'event.delete', e.id, e.title); d.announce(e.community_id, { type: 'events', communityId: e.community_id }); return [200, { ok: true }]; }
      return null;
    },
  };
}
