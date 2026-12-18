import assert from 'node:assert/strict';
import WebSocket from 'ws';

export const PW = 'correct-horse-battery';
export async function call(base: string, method: string, path: string, token?: string | null, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + '/api' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any = {}; try { data = JSON.parse(text); } catch { data = { _raw: text }; }
  return { status: res.status, data, headers: res.headers };
}
export async function reg(base: string, username: string) {
  const r = await call(base, 'POST', '/register', null, { username, password: PW });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return { token: r.data.token as string, id: r.data.user.id as string, recovery: r.data.recoveryCode as string, name: username };
}
export function listen(port: number, token: string, path = '/ws') {
  const ws = new WebSocket(`ws://localhost:${port}${path}`);
  const events: any[] = []; let closeCode = 0;
  ws.on('message', (d) => events.push(JSON.parse(d.toString())));
  ws.on('close', (c) => { closeCode = c; });
  ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token })));
  const waitFor = async (pred: (e: any) => boolean, ms = 2000) => {
    const t = Date.now();
    while (Date.now() - t < ms) { const e = events.find(pred); if (e) return e; await new Promise((r) => setTimeout(r, 10)); }
    throw new Error('timeout; got ' + JSON.stringify(events));
  };
  return { ws, events, waitFor, closed: () => closeCode, send: (o: unknown) => ws.send(JSON.stringify(o)) };
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// 1x1 PNG
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
