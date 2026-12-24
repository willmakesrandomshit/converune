import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { createApp } from '../src/server.ts';
const get = (url: string, headers: Record<string, string> = {}) => new Promise<{ status: number; h: any; body: Buffer }>((ok, no) => request(url, { headers }, (r) => { const parts: Buffer[] = []; r.on('data', (d) => parts.push(d)); r.on('end', () => ok({ status: r.statusCode!, h: r.headers, body: Buffer.concat(parts) })); }).on('error', no).end());
test('pages and scripts are packed small, the same underneath, and not sent again when nothing changed', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`;
  try {
    const html = (await get(base + '/app')).body.toString(), src = /src="([^"]*\/app\.js\?v=\w+)"/.exec(html)![1]!, plain = await get(base + src); assert.equal(plain.h['content-encoding'], undefined);
    const br = await get(base + src, { 'accept-encoding': 'gzip, br' }), gz = await get(base + src, { 'accept-encoding': 'gzip' }); assert.equal(br.h['content-encoding'], 'br'); assert.equal(gz.h['content-encoding'], 'gzip'); assert.match(br.h.vary, /accept-encoding/); assert.ok(br.body.length < plain.body.length * .3, String(br.body.length));
    assert.ok(brotliDecompressSync(br.body).equals(plain.body)); assert.ok(gunzipSync(gz.body).equals(plain.body));
    for (const tag of [br.h.etag, 'W/' + br.h.etag]) assert.equal((await get(base + src, { 'accept-encoding': 'br', 'if-none-match': tag })).status, 304);
    assert.equal((await get(base + '/api/config', { 'accept-encoding': 'br' })).h['content-encoding'], undefined, 'answers about people are never packed'); assert.equal((await get(base + '/assets/img/scene.webp', { 'accept-encoding': 'br' })).h['content-encoding'], undefined);
    // every part of the app is named up front, under exactly the address it is then loaded from, or it would be fetched twice
    const named = [...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]!.split('/').pop()!), wanted = [...plain.body.toString().matchAll(/^import [^;]*? from '\.\/([^']+)';/gm)].map((m) => m[1]!), lazy = /import\('\.\/(e2ee\.js[^']*)'\)/.exec(plain.body.toString())![1]!;
    assert.deepEqual(named.sort(), [...wanted, lazy, src.split('/').pop()!].sort());
  } finally { await app.close(); }
});
