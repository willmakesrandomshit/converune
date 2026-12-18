// Load benchmark: N websocket listeners in one channel, one poster. Measures real delivery latency end to end
// (REST POST -> SQLite write -> WS fan-out -> client receipt). Same machine, loopback network: an upper bound, not a production claim.
import { createApp } from '../src/server.ts';
import WebSocket from 'ws';
import { call, reg } from '../test/helpers.ts';

const N = Number(process.env.LISTENERS ?? 200), MSGS = Number(process.env.MSGS ?? 200);
const app = await createApp({ rateLimit: false, trustProxy: true });
const base = `http://127.0.0.1:${app.port}`;
const owner = await reg(base, 'bench_owner');
const c = (await call(base, 'POST', '/communities', owner.token, { name: 'bench', encrypted: false })).data;
const inv = (await call(base, 'POST', `/communities/${c.id}/invites`, owner.token, {})).data.code;
const chan = c.channels[0].id;

console.log(`registering ${N} users...`);
const t0 = performance.now();
const users: Awaited<ReturnType<typeof reg>>[] = [];
for (let i = 0; i < N; i += 20) {
  const batch = await Promise.all(Array.from({ length: Math.min(20, N - i) }, (_, k) => reg(base, `bench_${i + k}`)));
  await Promise.all(batch.map((u) => call(base, 'POST', `/invites/${inv}/join`, u.token)));
  users.push(...batch);
}
console.log(`  ${((performance.now() - t0) / 1000).toFixed(1)}s (scrypt-bound)`);

const lat: number[] = []; let received = 0;
// each listener claims a distinct client IP via the trusted-proxy header (the per-IP socket cap is a real server limit)
const mk = async (u: (typeof users)[number], i: number) => {
  const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`, { headers: { 'x-forwarded-for': `10.1.${i >> 8}.${i & 255}` } });
  ws.on('message', (d) => { const e = JSON.parse(d.toString()); if (e.type === 'message.create' && e.message.content.startsWith('t=')) { lat.push(performance.now() - Number(e.message.content.slice(2))); received++; } });
  await new Promise<void>((res, rej) => { ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token: u.token }))); ws.on('message', (d) => JSON.parse(d.toString()).type === 'ready' && res()); ws.on('error', rej); });
  return { ws };
};
const socks: { ws: WebSocket }[] = [];
for (let i = 0; i < users.length; i += 25) socks.push(...(await Promise.all(users.slice(i, i + 25).map((u, k) => mk(u, i + k)))));
const t1 = performance.now();
for (let i = 0; i < MSGS; i++) await call(base, 'POST', `/channels/${chan}/messages`, owner.token, { content: `t=${performance.now()}`, nonce: crypto.randomUUID() });
const sendS = (performance.now() - t1) / 1000;
const want = N * MSGS; const deadline = Date.now() + 15000;
while (received < want && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
lat.sort((a, b) => a - b);
const q = (p: number) => lat[Math.min(lat.length - 1, Math.floor(lat.length * p))].toFixed(1);
console.log(JSON.stringify({
  listeners: N, messages: MSGS, deliveriesExpected: want, deliveriesReceived: received,
  sendRatePerSec: Math.round(MSGS / sendS), deliveryLatencyMs: { p50: q(0.5), p95: q(0.95), p99: q(0.99), max: lat[lat.length - 1].toFixed(1) },
  rssMB: Math.round(process.memoryUsage().rss / 1e6), node: process.version, cpu: process.arch,
}, null, 2));
for (const s of socks) s.ws.close();
await app.close(); process.exit(0);
