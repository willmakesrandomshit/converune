// How long the new pages take on a large rune: 200 people, 60 channels, 100,000 messages. One machine, no network in between: `node scripts/bench-home.ts`
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/server.ts';
import { call, reg } from '../test/helpers.ts';
const dir = mkdtempSync(join(tmpdir(), 'cv-bench-')), db = join(dir, 'converune.db'), app = await createApp({ dbPath: db, dataDir: dir, rateLimit: false }), base = `http://127.0.0.1:${app.port}`, ok = async (m: string, p: string, t: string, b?: unknown) => { const r = await call(base, m, p, t, b); if (r.status >= 300) throw new Error(`${m} ${p}: ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
try {
  const a = await reg(base, 'bench_owner'), c = await ok('POST', '/communities', a.token, { name: 'Large', encrypted: false }), code = (await ok('POST', `/communities/${c.id}/invites`, a.token, {})).code, people = [a]; for (let i = 0; i < 199; i++) { const p = await reg(base, 'bench_' + i); await ok('POST', `/invites/${code}/join`, p.token); people.push(p); }
  const role = (await ok('POST', `/communities/${c.id}/roles`, a.token, { name: 'Crew', perms: [] })).id, chans = [c.channels[0].id]; for (let i = 1; i < 60; i++) { const id = (await ok('POST', `/communities/${c.id}/channels`, a.token, { name: 'room-' + i })).id; chans.push(id); if (i % 3 === 0) await ok('PUT', `/channels/${id}/overrides`, a.token, { overrides: [{ roleId: 'everyone', view: -1, send: 0 }, { roleId: role, view: 1, send: 1 }] }); }
  await ok('POST', `/channels/${chans[0]}/messages`, a.token, { content: 'x' });
  { const d = new DatabaseSync(db), like = d.prepare('SELECT * FROM messages LIMIT 1').get() as any, keys = Object.keys(like).filter((k) => k !== 'seq'), put = d.prepare(`INSERT INTO messages (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`); let rev = 100; d.exec('BEGIN'); for (let i = 0; i < 100_000; i++) put.run(...keys.map((k) => (k === 'id' ? crypto.randomUUID() : k === 'channel_id' ? chans[i % 60] : k === 'author_id' ? people[i % 200]!.id : k === 'content' ? (i % 500 ? 'some words about the garden ' + i : 'look @bench_7 ' + i) : k === 'rev' ? ++rev : k === 'nonce' ? null : like[k]))); d.prepare("UPDATE meta SET v = ? WHERE k = 'rev'").run(rev); d.exec('COMMIT'); d.close(); }
  for (let i = 0; i < 200; i++) { const g = await ok('POST', `/channels/${chans[i % 60]}/guides`, a.token, { title: 'Guide ' + i, body: 'words '.repeat(400), tags: ['t' + i % 8], quotes: [] }); await ok('PATCH', `/guides/${g.id}`, a.token, { published: true }); }
  const me = people[8]!, rows: Record<string, string>[] = [];
  for (const [name, path, who] of [['Home', '/home', me], ['Rune list', '/communities', me], ['Guides, searched', `/communities/${c.id}/guides?q=words`, me], ['View as a member', `/communities/${c.id}/access?member=${me.id}`, a], ['Who can open a channel', `/channels/${chans[3]}/access`, a]] as const) { const t: number[] = []; for (let i = 0; i < 40; i++) { const at = performance.now(); await ok('GET', path, who.token); t.push(performance.now() - at); } t.sort((x, y) => x - y); rows.push({ page: name, 'half within': t[20]!.toFixed(1) + ' ms', '95% within': t[38]!.toFixed(1) + ' ms' }); }
  console.table(rows);
} finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
