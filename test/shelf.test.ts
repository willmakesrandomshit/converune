import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.ts';
import { call, reg } from './helpers.ts';
// @ts-ignore plain JS modules shared with the browser
import { Shelf, merge, tidy, pack, arrange } from '../public/assets/shelf.js';
// @ts-ignore
import { Vault } from '../public/assets/vault.js';
const memory = () => { const m = new Map<string, any>(); return { get: async (k: string) => structuredClone(m.get(k)), set: async (k: string, v: any) => void m.set(k, structuredClone(v)), del: async (k: string) => void m.delete(k), m }; };
test('shelf: the newer entry wins, removed things stay removed, and the size tells little', () => {
  const a = { x: { t: 1, v: 'old' }, y: { t: 5, v: null } }, b = { x: { t: 2, v: 'new' }, y: { t: 3, v: 'back?' }, z: { t: 1, v: 1 } };
  assert.deepEqual(merge(a, b), { x: { t: 2, v: 'new' }, y: { t: 5, v: null }, z: { t: 1, v: 1 } }); assert.deepEqual(merge(a, b), merge(b, a)); const p = { k: { t: 1, v: 'a' } }, q = { k: { t: 1, v: 'b' } }; assert.deepEqual(merge(p, q), merge(q, p));
  const day = 86400_000, now = 100 * day; assert.deepEqual(Object.keys(tidy({ gone: { t: now - 61 * day, v: null }, kept: { t: 0, v: 1 }, 'draft:a': { t: now - 15 * day, v: { text: 'x' } }, 'draft:b': { t: now, v: { text: 'y' } } }, now)), ['kept', 'draft:b']);
  assert.equal(Buffer.byteLength(pack({ a: { t: 1, v: 'é' } })), 4096); assert.equal(Buffer.byteLength(pack({ a: { t: 1, v: 'é'.repeat(3000) } })), 8192);
  assert.deepEqual(arrange({ order: ['saved', 'nonsense', 'saved'], hidden: ['unread'] }).slice(0, 2).map((x: any) => x.id), ['saved', 'pins']); assert.equal(arrange({ hidden: ['unread'] }).find((x: any) => x.id === 'unread').shown, false);
});
test('shelf: two devices, one box the server cannot read, nothing lost when both write', async () => {
  const app = await createApp({ rateLimit: false }), base = `http://localhost:${app.port}`; try {
    const me = await reg(base, 'mara'), api = async (m: string, p: string, b?: any) => { const r = await call(base, m, p, me.token, b); if (r.status >= 400) throw Object.assign(new Error(r.data?.error), { status: r.status, data: r.data }); return r.data; };
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']), device = async () => { const vault = new Vault({ api, store: memory(), userId: me.id }); assert.ok(await vault.open({ password: key })); const s = new Shelf({ api, vault, wait: 1e6 }); await s.load(); return s; };
    const a = await device(), b = await device(); a.set('col:1', { name: 'Secret recipes' }); b.set('note:9', 'buy flour'); await a.flush(); await b.flush(); await a.changed(2); clearTimeout(a.timer); clearTimeout(b.timer);
    for (const s of [a, b]) assert.deepEqual([s.get('col:1')?.name, s.get('note:9')], ['Secret recipes', 'buy flour']);
    const raw = await api('GET', '/me/shelf'); assert.equal(raw.version, 2); assert.ok(!/Secret|flour|col:/.test(Buffer.from(raw.data, 'base64').toString('latin1')));
    a.set('draft:c1', { text: 'half a thought' }); await a.flush(); clearTimeout(a.timer); assert.ok(!JSON.stringify([...a.vault.store.m]).includes('half a thought'), 'not on disk'); await b.changed(3); assert.equal(b.get('draft:c1').text, 'half a thought');
    a.set('col:1'); await a.flush(); clearTimeout(a.timer); const c = await device(); assert.equal(c.get('col:1'), null); assert.equal(c.get('note:9'), 'buy flour'); clearTimeout(c.timer);
    // other people, other vaults and old versions
    const other = await reg(base, 'olga'); assert.equal((await call(base, 'GET', '/me/shelf', other.token)).data.data, null); assert.equal((await call(base, 'PUT', '/me/shelf', other.token, { id: 'x', version: 0, data: raw.data })).status, 409); assert.equal((await call(base, 'PUT', '/me/shelf', me.token, { id: a.vault.id, version: 1, data: raw.data })).data.version, 4);
    assert.equal((await call(base, 'PUT', '/me/shelf', me.token, { id: a.vault.id, version: 4, data: 'A'.repeat(700_004) })).status, 413);
    await a.vault._create({ password: key }, a.vault.id); assert.equal((await api('GET', '/me/shelf')).data, null, 'a new key: the old box is of no use to anybody');
  } finally { await app.close(); }
});
