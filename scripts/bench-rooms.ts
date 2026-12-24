// What hidden channels with their own keys cost the server in a large encrypted rune: 1,000 people, 20 hidden channels. `node scripts/bench-rooms.ts`
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
import { e2eeClient } from '../test/e2ee-helpers.ts';
const dir = mkdtempSync(join(tmpdir(), 'cv-bench-')), db = join(dir, 'c.db'), app = await createApp({ dbPath: db, dataDir: dir, rateLimit: false }), base = `http://localhost:${app.port}`;
const ok = async (u: any, method: string, path: string, body?: unknown) => { const r = await call(base, method, path, u.token, body); if (r.status > 299) throw Error(`${method} ${path} ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
const time = async (name: string, f: () => Promise<unknown>, n = 30) => { const t: number[] = []; for (let i = 0; i < n; i++) { const s = performance.now(); await f(); t.push(performance.now() - s); } t.sort((a, b) => a - b); return { what: name, 'median ms': t[n >> 1]!.toFixed(1), 'slowest ms': t.at(-1)!.toFixed(1) }; };
try {
  const a = await reg(base, 'bench_owner'), A = (await e2eeClient(base, a)).c, c = await ok(a, 'POST', '/communities', { name: 'Large' }); await A.createCommunityGroup(c.id);
  const role = (await ok(a, 'POST', `/communities/${c.id}/roles`, { name: 'Crew', perms: [] })).id, open = c.channels[0].id, hidden: string[] = [];
  { const d = new DatabaseSync(db), u = d.prepare('SELECT * FROM users WHERE id = ?').get(a.id) as any, m = d.prepare('SELECT * FROM members WHERE user_id = ?').get(a.id) as any, put = (t: string, r: any) => d.prepare(`INSERT INTO ${t} (${Object.keys(r).join()}) VALUES (${Object.keys(r).map(() => '?').join()})`).run(...Object.values(r) as any[]);
    d.exec('BEGIN'); for (let i = 0; i < 999; i++) { const id = crypto.randomUUID(); put('users', { ...u, id, username: 'p' + i, email: null }); put('members', { ...m, user_id: id, role: 'member' }); if (i % 10 === 0) put('member_roles', { community_id: c.id, user_id: id, role_id: role }); } d.exec('COMMIT'); d.close(); }
  for (let i = 0; i < 20; i++) { const id = (await ok(a, 'POST', `/communities/${c.id}/channels`, { name: 'h' + i })).id; await ok(a, 'PUT', `/channels/${id}/overrides`, { overrides: [{ roleId: 'everyone', view: -1, send: 0 }, { roleId: role, view: 1, send: 1 }] }); hidden.push(id); await A.sendCommunity(c.id, id, { t: 'm', text: 'x' }); }
  const say = (ch: string) => () => A.sendCommunity(c.id, ch, { t: 'm', text: 'hello' });
  console.table([await time('What has changed? (plain)', () => ok(a, 'GET', `/communities/${c.id}/mls`)), await time('What has changed? (with who to let in)', () => ok(a, 'GET', `/communities/${c.id}/mls?todo`)), await time('Send in an open channel', say(open)), await time('Send in a hidden channel', say(hidden[0]!))]);
} finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
