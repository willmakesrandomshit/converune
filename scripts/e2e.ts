// Runs the browser tests side by side. Each file has its own server, database and browser, so they do not share anything.
// npm run e2e            every test
// npm run e2e -- calls   only the files with "calls" in their name
// E2E_JOBS=1             one at a time
import { spawn } from 'node:child_process'; import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'; import { availableParallelism } from 'node:os';
const only = process.argv.slice(2), ELSEWHERE = ['postgres']; // needs its own database server, see the storage job
const names = readdirSync('e2e').filter((f) => f.endsWith('.e2e.ts') && !f.startsWith('zz.')).map((f) => f.slice(0, -7)).filter((n) => !ELSEWHERE.includes(n) && (!only.length || only.some((o) => n.includes(o))));
if (!names.length) { console.error('no test has that name'); process.exit(1); }
const jobs = Math.max(1, Number(process.env.E2E_JOBS) || Math.min(9, availableParallelism() > 4 ? availableParallelism() - 2 : 2)), memory = 'node_modules/.cache/e2e-times.json', LIMIT = 6 * 60_000;
let times: Record<string, number> = {}; try { times = JSON.parse(readFileSync(memory, 'utf8')); } catch { /* first run here */ }
const queue = [...names].sort((a, b) => (times[b] ?? 1e9) - (times[a] ?? 1e9)); // longest first, so nothing long is left for the end
const going = new Set<number>(); for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { for (const pid of going) try { process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ } process.exit(130); });
const run = (n: string) => new Promise<{ ok: boolean; out: string; s: number }>((done) => {
  const t = Date.now(), c = spawn(process.execPath, [`e2e/${n}.e2e.ts`], { stdio: ['ignore', 'pipe', 'pipe'], detached: true }); let out = ''; going.add(c.pid!);
  for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; });
  const stop = setTimeout(() => { out += `\nstopped: still running after ${LIMIT / 60_000} minutes\n`; try { process.kill(-c.pid!, 'SIGKILL'); } catch { /* already gone */ } }, LIMIT);
  c.on('close', (code) => { clearTimeout(stop); going.delete(c.pid!); done({ ok: code === 0, out, s: Math.round((Date.now() - t) / 1000) }); });
});
const began = Date.now(), failed: string[] = [], shaky: string[] = []; let finished = 0;
await Promise.all(Array.from({ length: jobs }, async () => {
  for (let n; (n = queue.shift());) {
    const r = await run(n); finished++; if (r.ok) times[n] = r.s; else failed.push(n);
    console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${n} ${r.s}s (${finished}/${names.length})`); if (!r.ok) console.log(r.out);
  }
}));
// A busy computer can make a slow test miss a deadline. Those get one more go with the computer to themselves, and are named either way.
for (const n of failed.splice(0)) { const r = await run(n); console.log(`${r.ok ? 'ok on its own' : 'FAIL again'} ${n} ${r.s}s`); if (r.ok) shaky.push(n); else { failed.push(n); console.log(r.out); } }
mkdirSync('node_modules/.cache', { recursive: true }); writeFileSync(memory, JSON.stringify(times));
if (shaky.length) console.log('needed a second go: ' + shaky.join(', '));
console.log(`${names.length - failed.length} of ${names.length} passed in ${Math.round((Date.now() - began) / 1000)}s, ${jobs} at a time`);
if (failed.length) { console.log('failed: ' + failed.join(', ')); process.exit(1); }
