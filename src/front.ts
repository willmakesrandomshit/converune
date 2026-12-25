// A rune's front page: what people read before they join, and the first steps for somebody who just did.
// The introduction, topics and language are public to anyone with an invite, also for an encrypted rune, and the editor says so.
// Steps are for members only, and a step that points to a channel or guide somebody cannot open is left out for them.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { HttpError, now } from './lib.ts';
import { crude } from './names.ts';
import { UUID, type Deps, type Reply } from './deps.ts';

export const FRONT_SCHEMA = `
CREATE TABLE IF NOT EXISTS fronts (
  community_id TEXT PRIMARY KEY REFERENCES communities(id) ON DELETE CASCADE, intro TEXT NOT NULL DEFAULT '', topics TEXT NOT NULL DEFAULT '[]', language TEXT,
  steps TEXT NOT NULL DEFAULT '[]', version INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS front_done (
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, step TEXT NOT NULL,
  PRIMARY KEY (community_id, user_id, step)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS front_done_user ON front_done(user_id);
`;
export const LANGUAGES = ['ar', 'cs', 'da', 'de', 'el', 'en', 'es', 'fi', 'fr', 'he', 'hi', 'hu', 'id', 'it', 'ja', 'ko', 'nl', 'no', 'pl', 'pt', 'ro', 'ru', 'sv', 'th', 'tr', 'uk', 'vi', 'zh'];
const KINDS = ['do', 'channel', 'guide', 'roles'] as const, STEPS = 6, MONTH = 30 * 86400_000;
/** Below this many newcomers, numbers would say too much about single people. */
const ENOUGH = 5;
interface Step { id: string; kind: typeof KINDS[number]; text: string; target: string | null }

export function createFront(d: Deps) {
  const row = (cid: string) => d.one('SELECT * FROM fronts WHERE community_id = ?', cid);
  /** The part anyone holding an invite may read. */
  const card = (cid: string) => { const f = row(cid); return { intro: (f?.intro ?? '') as string, topics: JSON.parse(f?.topics ?? '[]') as string[], language: (f?.language ?? null) as string | null }; };
  const guide = (cid: string, id: string | null) => d.one('SELECT id, title, channel_id, published FROM guides WHERE id = ? AND community_id = ?', id, cid);
  const channel = (cid: string, id: string | null) => d.one("SELECT id, name FROM channels WHERE id = ? AND community_id = ? AND kind <> 'thread'", id, cid);
  function open(cid: string, uid: string, s: Step): { name: string | null } | null {
    if (s.kind === 'channel') { const c = channel(cid, s.target); return c && d.canSee({ id: c.id, community_id: cid }, uid) ? { name: c.name } : null; }
    if (s.kind === 'guide') { const g = guide(cid, s.target); return g?.published && d.canSee({ id: g.channel_id, community_id: cid }, uid) ? { name: g.title } : null; }
    if (s.kind === 'roles') return d.one("SELECT 1 FROM roles WHERE community_id = ? AND self_assign = 1 AND perms = ''", cid) ? { name: null } : null;
    return { name: null };
  }
  function view(cid: string, uid: string) {
    const f = row(cid), all = JSON.parse(f?.steps ?? '[]') as Step[], done = new Set(d.all('SELECT step FROM front_done WHERE community_id = ? AND user_id = ?', cid, uid).map((x) => x.step)), edit = d.admin(cid, uid);
    const steps = all.flatMap((s) => { const o = open(cid, uid, s); return o ? [{ ...s, name: o.name, done: done.has(s.id) }] : []; });
    return { ...card(cid), version: f?.version ?? 0, steps, canEdit: edit, ...(edit ? { hidden: all.length - steps.length, progress: progress(cid, all) } : {}) };
  }
  /** How far newcomers get, as totals only. */
  function progress(cid: string, steps: Step[]) {
    const since = now() - MONTH, n = d.one("SELECT COUNT(*) AS n FROM members m JOIN users u ON u.id = m.user_id WHERE m.community_id = ? AND m.joined_at > ? AND m.role = 'member' AND u.is_bot = 0", cid, since).n; if (n < ENOUGH || !steps.length) return null;
    return { joined: n, steps: Object.fromEntries(steps.map((s) => [s.id, d.one("SELECT COUNT(*) AS n FROM front_done f JOIN members m ON m.community_id = f.community_id AND m.user_id = f.user_id WHERE f.community_id = ? AND f.step = ? AND m.joined_at > ? AND m.role = 'member'", cid, s.id, since).n])) };
  }
  function stepsOf(cid: string, uid: string, v: unknown): Step[] {
    if (!Array.isArray(v) || v.length > STEPS) throw new HttpError(400, `up to ${STEPS} first steps`);
    const old = new Map((JSON.parse(row(cid)?.steps ?? '[]') as Step[]).map((s) => [s.id, s])), used = new Set<string>();
    return v.map((x) => {
      const kind = x?.kind as Step['kind']; if (!KINDS.includes(kind)) throw new HttpError(400, 'unknown kind of step');
      const text = d.str(x.text, 1, 120, 'step'), target = kind === 'channel' || kind === 'guide' ? String(x.target ?? '') : null, was = old.get(String(x.id));
      const step: Step = { id: was && was.kind === kind && was.target === target && !used.has(was.id) ? was.id : randomUUID(), kind, text, target }; used.add(step.id); // a step that leads somewhere else has to be done again
      if (target !== null && step.id !== was?.id && !open(cid, uid, step)) throw new HttpError(400, kind === 'guide' ? 'choose a published guide you can open' : 'choose a channel you can open');
      return step;
    });
  }
  async function handle(req: IncomingMessage, method: string, path: string, user: { id: string }): Promise<Reply> {
    const m = new RegExp(`^/communities/${UUID}/front(?:/(done))?$`).exec(path); if (!m) return null; const [, cid, sub] = m;
    if (!d.member(cid, user.id) || !d.one("SELECT 1 FROM communities WHERE id = ? AND kind = 'community'", cid)) throw new HttpError(404, 'not found');
    if (method === 'GET' && !sub) return [200, view(cid, user.id)];
    if (method === 'PUT' && sub) {
      d.lim(`front:${user.id}`, 60, 60_000); const b = await d.jbody(req), s = view(cid, user.id).steps.find((x) => x.id === b.step); if (!s) throw new HttpError(404, 'not found');
      if (b.done === false) d.run('DELETE FROM front_done WHERE community_id = ? AND user_id = ? AND step = ?', cid, user.id, s.id); else d.run('INSERT OR IGNORE INTO front_done (community_id, user_id, step) VALUES (?,?,?)', cid, user.id, s.id);
      return [200, view(cid, user.id)];
    }
    if (method === 'PUT' && !sub) {
      if (!d.admin(cid, user.id)) throw new HttpError(403, 'only admins change the front page'); d.lim(`frontedit:${user.id}`, 30, 60_000); const b = await d.jbody(req), was = row(cid);
      if (b.version !== undefined && b.version !== (was?.version ?? 0)) throw new HttpError(409, 'somebody else changed the front page first', { version: was?.version ?? 0 });
      const intro = b.intro === undefined ? was?.intro ?? '' : b.intro ? d.str(b.intro, 1, 2000, 'introduction') : '';
      if (b.topics !== undefined && (!Array.isArray(b.topics) || b.topics.length > 5)) throw new HttpError(400, 'choose up to five topics');
      const topics = b.topics === undefined ? was?.topics ?? '[]' : JSON.stringify([...new Set(b.topics.map((t: unknown) => d.str(t, 1, 24, 'topic').toLowerCase()))]);
      if (b.topics !== undefined && JSON.parse(topics).some(crude)) throw new HttpError(400, 'please pick a different topic');
      if (b.language && !LANGUAGES.includes(b.language)) throw new HttpError(400, 'unknown language'); const language = b.language === undefined ? was?.language ?? null : b.language || null;
      const steps = b.steps === undefined ? was?.steps ?? '[]' : JSON.stringify(stepsOf(cid, user.id, b.steps));
      d.tx(() => {
        d.run('INSERT INTO fronts (community_id, intro, topics, language, steps, version, updated_at) VALUES (?,?,?,?,?,1,?) ON CONFLICT(community_id) DO UPDATE SET intro = excluded.intro, topics = excluded.topics, language = excluded.language, steps = excluded.steps, version = version + 1, updated_at = excluded.updated_at', cid, intro, topics, language, steps, now());
        d.run('DELETE FROM front_done WHERE community_id = ? AND step NOT IN (SELECT json_extract(value, \'$.id\') FROM json_each(?))', cid, steps); d.audit(cid, user.id, 'front.update', cid);
      });
      return [200, view(cid, user.id)];
    }
    return null;
  }
  /** Somebody who comes back starts again. */
  const forget = (cid: string, uid: string) => d.run('DELETE FROM front_done WHERE community_id = ? AND user_id = ?', cid, uid);
  return { handle, forget, card, hasSteps: (cid: string, uid: string) => view(cid, uid).steps.length > 0 };
}
